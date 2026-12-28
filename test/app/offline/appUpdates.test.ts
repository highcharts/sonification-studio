import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';
import { createPinia, type Pinia } from 'pinia';
import { startAppUpdates, type AppUpdates } from '../../../src/app/offline/appUpdates';
import { useAppStatusStore } from '../../../src/app/offline/appStatus';

const minute = 60 * 1000;

class FakeWorker extends EventTarget {
    state = 'installing';
    skipWaitingRequested = false;
    messages: string[] = [];
    constructor(public buildId?: string) {
        super();
    }
    postMessage(data: string, ports: MessagePort[] = []) {
        this.messages.push(data);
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
    let reload: Mock<() => void>;
    // Whether the build that is registered can be stored
    let installs: boolean;
    // Requests that start with this never get an answer
    let stalled: string | undefined;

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
        stalled = undefined;
        setPageBuildId('aaa');
        // The browser's own would not follow the fake timers
        vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(), ms);
            return controller.signal;
        });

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
        fetchMock = vi.fn(async (url: string, { signal }: RequestInit) => {
            if (stalled && url.startsWith(stalled)) {
                await new Promise((_, reject) => {
                    signal?.addEventListener('abort', () => reject(signal.reason));
                });
            }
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
            location: { href },
            addEventListener: window.addEventListener.bind(window),
            removeEventListener: window.removeEventListener.bind(window)
        }));
    });

    afterEach(() => {
        updates?.stop();
        updates = undefined;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
        document.head.innerHTML = '';
    });

    test('Stores the app on the first visit', async () => {
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(container.register).toHaveBeenCalledWith(
            expect.stringMatching(/^\.\/sw\.js\?fresh=\d+$/), { updateViaCache: 'none' }
        );
        expect(status().availableOffline).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(status().availableOffline).toBe(true);
        expect(status().updateBuildId).toBeNull();
    });

    test('Does nothing in development, where the page has no build id', async () => {
        setPageBuildId('__BUILD_ID__');
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(container.getRegistration).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    test('Does nothing in browsers without service workers', () => {
        vi.stubGlobal('navigator', {});
        updates = startAppUpdates(pinia, reload);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    test('Leaves the installed build alone when it is the latest', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringMatching(/^\.\/version\.json\?fresh=\d+$/), expect.objectContaining({ cache: 'no-store' })
        );
        expect(container.register).not.toHaveBeenCalled();
        expect(status().availableOffline).toBe(true);
        expect(status().updateBuildId).toBeNull();
    });

    test('Installs a new build, and tells when it is ready', async () => {
        installed('aaa');
        latestBuildId = 'bbb';
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(status().updateBuildId).toBeNull();
        await vi.advanceTimersByTimeAsync(100);
        expect(status().updateBuildId).toBe('bbb');
        expect(reload).not.toHaveBeenCalled();
    });

    test('Finds a new build that is released while the app is open', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia, reload);
        await settle();
        latestBuildId = 'bbb';
        await vi.advanceTimersByTimeAsync(61 * minute);
        expect(status().updateBuildId).toBe('bbb');
        // Not installed again while it waits
        await vi.advanceTimersByTimeAsync(120 * minute);
        expect(container.register).toHaveBeenCalledOnce();
    });

    test('Tells about a build that is already waiting when offline', async () => {
        installed('aaa');
        registration!.waiting = new FakeWorker('bbb');
        latestBuildId = undefined;
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(status().updateBuildId).toBe('bbb');
    });

    test('Tries again after a failed install, less and less often', async () => {
        installs = false;
        updates = startAppUpdates(pinia, reload);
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
        updates = startAppUpdates(pinia, reload);
        await settle();
        latestBuildId = 'bbb';
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(100);
        expect(status().updateBuildId).toBe('bbb');
    });

    test('Does not use the registration of an app in a directory above', async () => {
        installed('zzz');
        registration!.scope = 'https://example.com/';
        latestBuildId = undefined;
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(status().availableOffline).toBe(false);
        expect(status().updateBuildId).toBeNull();
    });

    test('Updating activates the waiting build, then reloads once it has taken over', async () => {
        installed('aaa');
        const waiting = registration!.waiting = new FakeWorker('aab');
        latestBuildId = 'aab';
        updates = startAppUpdates(pinia, reload);
        await settle();
        updates.update();
        expect(waiting.skipWaitingRequested).toBe(true);
        expect(reload).not.toHaveBeenCalled();
        container.dispatchEvent(new Event('controllerchange'));
        expect(reload).toHaveBeenCalledOnce();
    });

    test('Does not reload, but tells, when another tab updated', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia, reload);
        await settle();
        registration!.active = new FakeWorker('bbb');
        container.dispatchEvent(new Event('controllerchange'));
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(status().updateBuildId).toBe('bbb');
        updates.update();
        expect(reload).toHaveBeenCalledOnce();
    });

    test('Reloads after a while if the new worker does not take over', async () => {
        installed('aaa');
        registration!.waiting = new FakeWorker('bbb');
        latestBuildId = 'bbb';
        updates = startAppUpdates(pinia, reload);
        await settle();
        updates.update();
        expect(status().isUpdating).toBe(false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(status().isUpdating).toBe(true);
        // Chrome can take 30 seconds
        await vi.advanceTimersByTimeAsync(38 * 1000);
        expect(reload).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1000);
        expect(reload).toHaveBeenCalledOnce();
    });

    test('Tells about a build that the browser found itself', async () => {
        installed('aaa');
        updates = startAppUpdates(pinia, reload);
        await settle();
        const worker = registration!.installing = new FakeWorker('bbb');
        registration!.dispatchEvent(new Event('updatefound'));
        registration!.installing = null;
        registration!.waiting = worker;
        worker.setState('installed');
        await settle();
        expect(status().updateBuildId).toBe('bbb');
        expect(container.register).not.toHaveBeenCalled();
    });

    test('Waits for an install that is already running', async () => {
        installed('aaa');
        const worker = registration!.installing = new FakeWorker('bbb');
        latestBuildId = 'bbb';
        updates = startAppUpdates(pinia, reload);
        await settle();
        expect(container.register).not.toHaveBeenCalled();
        registration!.installing = null;
        registration!.waiting = worker;
        worker.setState('installed');
        await settle();
        expect(status().updateBuildId).toBe('bbb');
    });

    test('Installs the build again when its files are gone', async () => {
        installed('aaa');
        // It only tells its build id when it has all files
        const active = registration!.active!;
        active.buildId = undefined;
        updates = startAppUpdates(pinia, reload);
        await vi.advanceTimersByTimeAsync(3000);
        expect(status().availableOffline).toBe(false);
        await vi.advanceTimersByTimeAsync(3000);
        expect(container.register).toHaveBeenCalledOnce();
        active.buildId = 'aaa';
        await vi.advanceTimersByTimeAsync(100);
        expect(status().availableOffline).toBe(true);
        expect(status().updateBuildId).toBeNull();
    });

    test('Keeps Firefox from stopping a slow install', async () => {
        const worker = new FakeWorker('aaa');
        container.register = vi.fn(async () => {
            registration = new FakeRegistration();
            registration.installing = worker;
            return registration;
        });
        updates = startAppUpdates(pinia, reload);
        await vi.advanceTimersByTimeAsync(50 * 1000);
        expect(worker.messages.filter((message) => message === 'keep-installing')).toHaveLength(3);
        worker.setState('installed');
        await vi.advanceTimersByTimeAsync(60 * 1000);
        expect(worker.messages.filter((message) => message === 'keep-installing')).toHaveLength(3);
    });

    describe('When the connection stalls', () => {
        test.each(['./version.json', './sw.js'])('Gives up on %s, and tries again later', async (url) => {
            stalled = url;
            updates = startAppUpdates(pinia, reload);
            await vi.advanceTimersByTimeAsync(20 * 1000);
            // The browser would not give up on this one
            expect(container.register).not.toHaveBeenCalled();
            stalled = undefined;
            await vi.advanceTimersByTimeAsync(minute + 200);
            expect(status().availableOffline).toBe(true);
        });

        test('Gives up on the browser getting the worker, too', async () => {
            const { register } = container;
            container.register = vi.fn(() => new Promise(() => undefined));
            updates = startAppUpdates(pinia, reload);
            await vi.advanceTimersByTimeAsync(20 * 1000);
            container.register = register;
            await vi.advanceTimersByTimeAsync(minute + 200);
            expect(status().availableOffline).toBe(true);
        });

        test('Tries again at once if the connection comes back while it waits', async () => {
            stalled = './version.json';
            updates = startAppUpdates(pinia, reload);
            await vi.advanceTimersByTimeAsync(1000);
            stalled = undefined;
            window.dispatchEvent(new Event('online'));
            await vi.advanceTimersByTimeAsync(19 * 1000 + 200);
            expect(status().availableOffline).toBe(true);
            // Only once
            const checks = fetchMock.mock.calls.length;
            await vi.advanceTimersByTimeAsync(30 * minute);
            expect(fetchMock).toHaveBeenCalledTimes(checks);
        });
    });

    test('Never waits more than 5 minutes to retry', async () => {
        latestBuildId = undefined;
        updates = startAppUpdates(pinia, reload);
        // After 0, 1, 3 and 7 minutes, and every 5 from then on
        await vi.advanceTimersByTimeAsync(8 * minute);
        expect(fetchMock).toHaveBeenCalledTimes(4);
        await vi.advanceTimersByTimeAsync(20 * minute);
        expect(fetchMock).toHaveBeenCalledTimes(8);
    });

    test('Retries soon again after a check that worked', async () => {
        installed('aaa');
        latestBuildId = undefined;
        updates = startAppUpdates(pinia, reload);
        // Attempts after 0, 1 and 3 minutes, then one after 7 that works
        await vi.advanceTimersByTimeAsync(4 * minute);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        latestBuildId = 'aaa';
        await vi.advanceTimersByTimeAsync(3 * minute);
        expect(fetchMock).toHaveBeenCalledTimes(4);
        latestBuildId = undefined;
        await vi.advanceTimersByTimeAsync(61 * minute);
        expect(fetchMock).toHaveBeenCalledTimes(6);
    });
});
