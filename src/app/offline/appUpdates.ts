/*
    Offline use and updates: installs the service worker that stores the app in
    the browser (src/service-worker/service-worker.js), and finds, installs and
    changes to new versions of the app.

    The app does not leave it to the browser to find new versions. Browsers do
    so by requesting sw.js again, but the CDN in front of the production site
    can serve an old copy of it for days. The CDN caches each query string
    separately, so the app requests version.json with a new one each time, and
    if it has another build than the installed one, registers sw.js with a new
    query string, which installs that build. The browser's own check still
    works as a fallback.
*/

import type { Pinia } from 'pinia';
import { useAppStatusStore } from './appStatus';

const checkIntervalMs = 60 * 60 * 1000;
const firstRetryMs = 60 * 1000;
const maxRetryMs = 5 * 60 * 1000;
const requestTimeoutMs = 20 * 1000;
// Browsers stop an install that takes too long, after 5 minutes in Chrome
const installTimeoutMs = 6 * 60 * 1000;
// Firefox stops an install after 1 minute, unless the worker gets messages
const keepInstallingMs = 15 * 1000;
const workerReplyTimeoutMs = 3000;
// The new worker normally takes over at once. But if the old one is busy at
// that moment, Chrome first waits until it has been idle for 30 seconds.
// Reloading before that gives the old version again.
const activationTimeoutMs = 40 * 1000;
const slowActivationMs = 1000;

export interface AppUpdates {
    /** Change to the new version: reloads the page */
    update(): void;
    /** Stop looking for new versions */
    stop(): void;
}

// The directory the app is published in, also the scope of its worker
function getAppDirectory(): string {
    return new URL('./', window.location.href).href;
}

// The id of the build this page is from. Only builds have one: in development
// the page still has the placeholder (see scripts/offline-build.mjs).
function getPageBuildId(): string | undefined {
    const id = document.querySelector<HTMLMetaElement>('meta[name="build-id"]')?.content;
    return id && /^[0-9a-f]+$/.test(id) ? id : void 0;
}

// Get a file from the server itself, not a copy of the browser's or the CDN's
async function fetchFresh(url: string): Promise<string> {
    const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(requestTimeoutMs)
    });
    if (!response.ok) {
        throw new Error(`Could not get ${url}: ${response.status}`);
    }
    return response.text();
}

async function getLatestBuildId(): Promise<string> {
    const { buildId } = JSON.parse(await fetchFresh(`./version.json?fresh=${Date.now()}`));
    if (typeof buildId !== 'string') {
        throw new Error('No build id in version.json');
    }
    return buildId;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out')), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Ask a worker which build it has. It only answers if it has all of it. The
// worker's URL does not tell: it is the same for all builds, apart from the
// query string.
function getWorkerBuildId(worker: ServiceWorker): Promise<string | undefined> {
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const finish = (id?: string) => {
            clearTimeout(timer);
            port1.close();
            resolve(id);
        };
        const timer = setTimeout(finish, workerReplyTimeoutMs);
        port1.onmessage = (event) => finish(event.data);
        worker.postMessage('build-id', [port2]);
    });
}

// Wait until a worker has stored its build
function waitForInstall(worker: ServiceWorker): Promise<void> {
    return new Promise((resolve, reject) => {
        const keepInstalling = setInterval(
            () => worker.postMessage('keep-installing'), keepInstallingMs
        );
        const onStateChange = () => {
            if (worker.state === 'installing') {
                return;
            }
            clearInterval(keepInstalling);
            if (worker.state === 'redundant') {
                reject(new Error('The new version could not be stored'));
            } else {
                resolve();
            }
        };
        worker.addEventListener('statechange', onStateChange);
        onStateChange();
    });
}

/**
 * Store the app for offline use, and keep looking for new versions. Sets the
 * app status store's availableOffline, updateBuildId and isUpdating. Changing
 * to a new version calls the given function to reload the page.
 */
export function startAppUpdates(pinia: Pinia, reload: () => void): AppUpdates {
    const status = useAppStatusStore(pinia);
    const pageBuildId = getPageBuildId();
    const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    if (!container || !pageBuildId) {
        return { update: reload, stop: () => void 0 };
    }

    let registration: ServiceWorkerRegistration | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = firstRetryMs;
    let isChecking = false;
    let checkAgain = false;
    let isUpdating = false;
    let isStopped = false;
    let statusUpdates = 0;

    // Another build than this page's can be waiting to take over, or have
    // taken over already, when the user updated in another tab
    const updateStatus = async () => {
        const thisUpdate = ++statusUpdates;
        const { active, waiting } = registration || {};
        const [activeId, waitingId] = await Promise.all(
            [active, waiting].map((worker) => worker ? getWorkerBuildId(worker) : void 0)
        );
        const readyId = waitingId || activeId;
        // Unless a later update has started, or the app stopped, while waiting
        if (!isStopped && thisUpdate === statusUpdates) {
            status.setAvailableOffline(!!activeId);
            status.setUpdateBuildId(readyId && readyId !== pageBuildId ? readyId : null);
        }
    };

    // Also for the workers the browser finds in its own checks
    const onUpdateFound = () => {
        const worker = registration?.installing;
        if (worker) {
            worker.addEventListener('statechange', updateStatus);
        }
    };

    const setRegistration = (newRegistration: ServiceWorkerRegistration | undefined) => {
        registration = newRegistration;
        // Does nothing when it is the same registration as before
        registration?.addEventListener('updatefound', onUpdateFound);
    };

    const findRegistration = async () => {
        const found = await container.getRegistration();
        // Not that of an app in a directory above this one
        setRegistration(found?.scope === getAppDirectory() ? found : void 0);
        await updateStatus();
    };

    const installLatestBuild = async () => {
        const latestBuildId = await getLatestBuildId();
        if (!registration?.installing) {
            const newest = registration?.waiting || registration?.active;
            if (newest && await getWorkerBuildId(newest) === latestBuildId) {
                return;
            }
            // The browser has no time limit for getting the script, and does
            // not start on another one in the meantime, not even for another
            // tab. So make sure that the connection works first.
            const script = `./sw.js?fresh=${Date.now()}`;
            await fetchFresh(script);
            setRegistration(await withTimeout(
                container.register(script, { updateViaCache: 'none' }), requestTimeoutMs
            ));
        }
        if (registration?.installing) {
            await withTimeout(waitForInstall(registration.installing), installTimeoutMs);
        }
        await updateStatus();
    };

    const check = async () => {
        if (isChecking || isStopped) {
            checkAgain = true;
            return;
        }
        isChecking = true;
        checkAgain = false;
        clearTimeout(timer);
        let nextCheckMs = checkIntervalMs;
        try {
            await findRegistration();
            await installLatestBuild();
            retryMs = firstRetryMs;
        } catch {
            // Offline, or a connection that did not last: what was stored is
            // kept, and the next attempt continues from there
            nextCheckMs = retryMs;
            retryMs = Math.min(retryMs * 2, maxRetryMs);
        }
        isChecking = false;
        if (!isStopped) {
            // At once if the connection came back in the meantime
            timer = setTimeout(check, checkAgain ? 0 : nextCheckMs);
        }
    };

    const onOnline = () => {
        retryMs = firstRetryMs;
        check();
    };

    const onControllerChange = () => {
        if (isUpdating) {
            reload();
        } else {
            updateStatus();
        }
    };

    window.addEventListener('online', onOnline);
    container.addEventListener('controllerchange', onControllerChange);
    check();

    return {
        update() {
            if (isUpdating) {
                return;
            }
            const waiting = registration?.waiting;
            if (!waiting) {
                reload();
                return;
            }
            // Reloads when the new worker has taken over. If it does not say
            // so, reload anyway.
            isUpdating = true;
            waiting.postMessage('skip-waiting');
            setTimeout(() => status.setUpdating(true), slowActivationMs);
            setTimeout(reload, activationTimeoutMs);
        },
        stop() {
            isStopped = true;
            clearTimeout(timer);
            window.removeEventListener('online', onOnline);
            container.removeEventListener('controllerchange', onControllerChange);
            registration?.removeEventListener('updatefound', onUpdateFound);
        }
    };
}
