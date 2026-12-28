import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, type Pinia } from 'pinia';
import { startAppUpdates, type AppUpdates } from '../../../src/app/offline/appUpdates';
import { useAppStatusStore } from '../../../src/app/offline/appStatus';

const minute = 60 * 1000;

class FakeWorker extends EventTarget {
    state = 'installing';
    skipWaitingRequested = false;
    constructor(public buildId?: string) {
        super();
    }
    postMessage(data: string, ports: MessagePort[] = []) {
        if (data === 'build-id' && this.buildId) {
            // Replies as a worker does, but at once, for the fake timers
            const port = ports[0] as unknown as FakePort;
            port.other.onmessage?.({ data: this.buildId });
        } else if (data === 'skip-waiting') {
            this.skipWaitingRequested = true;
        }
    }
    setState(state: string) {
        this.state = state;
        this.dispatchEvent(new Event('statechange'));
    }
}

class FakePort {
    onmessage?: (event: { data: string }) => void;
    other!: FakePort;
    close() {}
}

class FakeMessageChannel {
    port1 = new FakePort();
    port2 = new FakePort();
    constructor() {
        this.port1.other = this.port2;
        this.port2.other = this.port1;
    }
}

class FakeRegistration extends EventTarget {
    scope = new URL('./', window.location.href).href;
    installing: FakeWorker | null = null;
    waiting: FakeWorker | null = null;
    active: FakeWorker | null = null;
}

describe('startAppUpdates', () => {
    let pinia: Pinia;
    let updates: AppUpdates | undefined;
    let registration: FakeRegistration | undefined;
    let container: EventTarget & { getRegistration: ReturnType<typeof vi.fn>; register: ReturnType<typeof vi.fn> };
    let latestBuildId: string | undefined;
    let fetchMock: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;
    // Whether the build that is registered can be stored
    let installs: boolean;

    const status = () => useAppStatusStore(pinia);
    const settle = () => vi.advanceTimersByTimeAsync(0);

    const setPageBuildId = (id: string) => {
        document.head.innerHTML = `<meta name="build-id" content="${id}">`;
    };

    const installed = (buildId: string) => {
        registration = new FakeRegistration();
        registration.active = new FakeWorker(buildId);
        registration.active.state = 'activated';
    };

    beforeEach(() => {
        vi.useFakeTimers();
        pinia = createPinia();
        registration = undefined;
        latestBuildId = 'aaa';
        installs = true;
        setPageBuildId('aaa');

        container = Object.assign(new EventTarget(), {
            getRegistration: vi.fn(async () => registration),
            // Installs the build the server has, as a browser would
            register: vi.fn(async () => {
                const reg = registration = registration || new FakeRegistration();
                const worker = reg.installing = new FakeWorker(latestBuildId);
                setTimeout(() => {
                    reg.installing = null;
                    if (!installs) {
                        worker.setState('redundant');
                    } else if (reg.active) {
                        reg.waiting = worker;
                        worker.setState('installed');
                    } else {
                        reg.active = worker;
                        worker.setState('activated');
                    }
                }, 100);
                return reg;
            })
        });
        fetchMock = vi.fn(async () => {
            if (!latestBuildId) {
                throw new TypeError('Failed to fetch');
            }
            return Response.json({ version: '1.0.0', buildId: latestBuildId });
        });
        reload = vi.fn();
        vi.stubGlobal('navigator', { serviceWorker: container, onLine: true });
        vi.stubGlobal('MessageChannel', FakeMessageChannel);
        vi.stubGlobal('fetch', fetchMock);
        const { href } = window.location;
        vi.stubGlobal('window', Object.assign(Object.create(window), {
            location: { href, reload },
            addEventListener: window.addEventListener.bind(window),
            removeEventListener: window.removeEventListener.bind(window)
        }));
    });

    afterEach(() => {
        updates?.stop();
        updates = undefined;
        vi.unstubAllGlobals();
        vi.useRealTimers();
        document.head.innerHTML = '';
    });

    test('Stores the app on the first visit', async () => {
        updates = startAppUpdates(pinia);
        await settle();
        expect(container.register).toHaveBeenCalledWith(
            expect.stringMatching(/^\.\/sw\.js\?fresh=\d+$/), { updateViaCache: 'none' }
        );
        expect(status().availableOffline).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(status().availableOffline).toBe(true);
        expect(status().updateReady).toBe(false);
    });

    test('Does nothing in development, where the page has no build id', async () => {
        setPageBuildId('__BUILD_ID__');
        updates = startAppUpdates(pinia);
        await settle();
        expect(container.getRegistration).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    test('Does nothing in browsers without service workers', () => {
        vi.stubGlobal('navigator', {});
        updates = startAppUpdates(pinia);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    test('Leaves the installed build alone when it is the latest', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia);
        await settle();
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/^\.\/version\.json\?fresh=\d+$/), expect.objectContaining({ cache: 'no-store' })
        );
        expect(container.register).not.toHaveBeenCalled();
        expect(status().availableOffline).toBe(true);
        expect(status().updateReady).toBe(false);
    });

    test('Installs a new build, and tells when it is ready', async () => {
        installed('aaa');
        latestBuildId = 'bbb';
        updates = startAppUpdates(pinia);
        await settle();
        expect(status().updateReady).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(status().updateReady).toBe(true);
        expect(reload).not.toHaveBeenCalled();
    });

    test('Finds a new build that is released while the app is open', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia);
        await settle();
        latestBuildId = 'bbb';
        await vi.advanceTimersByTimeAsync(61 * minute);
        expect(status().updateReady).toBe(true);
        // Not installed again while it waits
        await vi.advanceTimersByTimeAsync(120 * minute);
        expect(container.register).toHaveBeenCalledOnce();
    });

    test('Tells about a build that is already waiting when offline', async () => {
        installed('aaa');
        registration!.waiting = new FakeWorker('bbb');
        latestBuildId = undefined;
        updates = startAppUpdates(pinia);
        await settle();
        expect(status().updateReady).toBe(true);
    });

    test('Tries again after a failed install, less and less often', async () => {
        installs = false;
        updates = startAppUpdates(pinia);
        await vi.advanceTimersByTimeAsync(100);
        expect(status().availableOffline).toBe(false);
        expect(container.register).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(minute + 200);
        expect(container.register).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(minute + 200);
        expect(container.register).toHaveBeenCalledTimes(2);
        installs = true;
        await vi.advanceTimersByTimeAsync(minute + 200);
        expect(container.register).toHaveBeenCalledTimes(3);
        expect(status().availableOffline).toBe(true);
    });

    test('Checks at once when the connection is back', async () => {
        installed('aaa');
        latestBuildId = undefined;
        updates = startAppUpdates(pinia);
        await settle();
        latestBuildId = 'bbb';
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(100);
        expect(status().updateReady).toBe(true);
    });

    test('Does not use the registration of an app in a directory above', async () => {
        installed('zzz');
        registration!.scope = 'https://example.com/';
        latestBuildId = undefined;
        updates = startAppUpdates(pinia);
        await settle();
        expect(status().availableOffline).toBe(false);
        expect(status().updateReady).toBe(false);
    });

    test('Updating activates the waiting build, then reloads once it has taken over', async () => {
        installed('aaa');
        const waiting = registration!.waiting = new FakeWorker('aab');
        latestBuildId = 'aab';
        updates = startAppUpdates(pinia);
        await settle();
        updates.update();
        expect(waiting.skipWaitingRequested).toBe(true);
        expect(reload).not.toHaveBeenCalled();
        container.dispatchEvent(new Event('controllerchange'));
        expect(reload).toHaveBeenCalledOnce();
    });

    test('Does not reload, but tells, when another tab updated', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia);
        await settle();
        registration!.active = new FakeWorker('bbb');
        container.dispatchEvent(new Event('controllerchange'));
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(status().updateReady).toBe(true);
        updates.update();
        expect(reload).toHaveBeenCalledOnce();
    });

    test('Treats a worker that does not answer as unknown, not as an update', async () => {
        installed('aaa');
        registration!.active = new FakeWorker(undefined);
        latestBuildId = undefined;
        updates = startAppUpdates(pinia);
        await vi.advanceTimersByTimeAsync(3000);
        expect(status().updateReady).toBe(false);
        expect(status().availableOffline).toBe(true);
    });
});
