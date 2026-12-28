const BUILD = {
    "id": "6f3c3a2926d6f10f",
    "files": [
        "192.png",
        "512.png",
        "apple-touch-icon.png",
        "assets/Google_Sheets_logo-BsZqRLJO.svg",
        "assets/app-thumbnail-Br-aHlOa.png",
        "assets/area-ZS3jOja3.png",
        "assets/audioEnabled-CZjDKgty.png",
        "assets/audioFixed-DA2GAw2R.png",
        "assets/audioMapped-NLFyAdZf.png",
        "assets/axisTypes-BxQdeCSO.png",
        "assets/bg__header-DH5rRInF.svg",
        "assets/commonChartTypes-BHRaQsLd.png",
        "assets/contexts-CaynE66y.png",
        "assets/exporting-Cm7neOpy.png",
        "assets/googleSheet-B8w-3tlF.png",
        "assets/gridAndChartBasic-BFiILJhf.png",
        "assets/gridAndChartNull-CSHTQPGL.png",
        "assets/gridAndChartText-kCRkJXmn.png",
        "assets/gridTools-hXy8LBKZ.png",
        "assets/highcharts-logo-DDTeTEwG.svg",
        "assets/importCSV-DncdfiVF.png",
        "assets/index-3gAFWSjF.js",
        "assets/index-B5hBMNAG.css",
        "assets/legend-DWlOcwwY.png",
        "assets/project-Damy0yVg.png",
        "assets/roboto-cyrillic-ext-wght-normal-Qof_uoqO.woff2",
        "assets/roboto-cyrillic-wght-normal-B1A98v68.woff2",
        "assets/roboto-extra-wght-normal-z6L8g_rz.woff2",
        "assets/roboto-greek-ext-wght-normal-C_-L-EYm.woff2",
        "assets/roboto-greek-wght-normal-C32qFBZN.woff2",
        "assets/roboto-latin-ext-wght-normal-DhBIuxcj.woff2",
        "assets/roboto-latin-wght-normal-DPj_VGTy.woff2",
        "assets/roboto-math-wght-normal-n2SlDPKl.woff2",
        "assets/roboto-symbols-wght-normal-RcRdQa3e.woff2",
        "assets/roboto-vietnamese-wght-normal-Cp9B4_nB.woff2",
        "assets/seriesVisible-DM4PRhsb.png",
        "assets/sidebar-DQXFHzQb.png",
        "assets/sidebarAudio-4Tfhtbej.png",
        "assets/sidebarBasic-P2KgcDN3.png",
        "assets/smoothedArea-C0gbIMj8.png",
        "assets/smoothedLine-UETwvKZP.png",
        "favicon.ico",
        "icon.svg"
    ]
};

/*
    The app's service worker: stores the app in the browser when it is first
    opened, and serves it from there after that, so it opens without internet
    and does not wait for a slow connection.

    Published as sw.js, next to the app's page. scripts/offline-build.mjs
    writes it, with the build's id and files first:

        const BUILD = { id: '...', files: ['assets/index-....js', ...] };

    It is plain JavaScript in one file, as browsers run it as it is.

    A new build does not replace the one in use on its own: its worker
    installs, then waits until every tab of the app is closed, or the user
    chooses to update (see src/app/offline/appUpdates.ts).
*/

/* global BUILD */

// The app's page. The scope is the directory the app is published in, and
// ends with a slash. The page is only ever requested as the directory, as its
// file name depends on the host.
const PAGE = self.registration.scope;
const ASSETS = PAGE + 'assets/';
const FILES = new Set(BUILD.files.map((file) => new URL(file, PAGE).href));

// Other addresses of the page: home.html is its file name in production, and
// index.html on other hosts
const PAGE_ADDRESSES = [PAGE, PAGE + 'index.html', PAGE + 'home.html'];

// Caches are shared by the whole origin: on GitHub Pages, by all published
// versions of the app
const CACHE_PREFIX = `sonification-studio ${PAGE} `;
const CACHE = CACHE_PREFIX + BUILD.id;

const PARALLEL_DOWNLOADS = 4;

// Give up on the downloads when nothing arrives for this long
const STALLED_MS = 30 * 1000;

self.addEventListener('install', (event) => {
    event.waitUntil(storeBuild());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(deleteOldBuilds().then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
    if (event.data === 'build-id') {
        // Only with the whole build: without an answer, the app installs it
        // again, which gets what is missing
        event.waitUntil(getMissing().then((missing) => {
            event.ports[0]?.postMessage(missing.length ? null : BUILD.id);
        }));
    } else if (event.data === 'skip-waiting') {
        event.waitUntil(self.skipWaiting());
    }
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') {
        return;
    }
    const url = new URL(request.url);
    const file = url.origin + url.pathname;

    if (request.mode === 'navigate') {
        // Other pages in the scope, such as the studies, are not the app's
        if (PAGE_ADDRESSES.includes(file)) {
            event.respondWith(getStored(PAGE).then((page) => page || fetch(request)));
        }
    } else if (FILES.has(file)) {
        event.respondWith(getStored(file).then((stored) => stored || fetch(request)));
    } else if (file.startsWith(ASSETS)) {
        // Of another build, which a tab still has open
        event.respondWith(getStoredByAnyBuild(file).then((stored) => stored || fetch(request)));
    }
});

// These find nothing when the browser's storage fails, so that the app still
// opens with a connection
async function getStored(url) {
    try {
        const cache = await caches.open(CACHE);
        return await cache.match(url, { ignoreVary: true });
    } catch {
        return void 0;
    }
}

async function getStoredByAnyBuild(url) {
    try {
        return await caches.match(url, { ignoreVary: true });
    } catch {
        return void 0;
    }
}

// What is not stored of the build, which is all of it when storage fails
async function getMissing() {
    const all = [PAGE, ...FILES];
    try {
        const cache = await caches.open(CACHE);
        const stored = new Set((await cache.keys()).map((request) => request.url));
        return all.filter((url) => !stored.has(url));
    } catch {
        return all;
    }
}

// Store the build's page and files. If one of them fails, so does the
// install, and the browser drops this worker. The files that were stored are
// kept, so the next attempt only downloads the rest.
async function storeBuild() {
    const cache = await caches.open(CACHE);
    const missing = await getMissing();
    let failure;

    const storeNext = async () => {
        while (missing.length && !failure) {
            const url = missing.shift();
            try {
                await cache.put(url, await download(url));
            } catch (e) {
                failure = e;
            }
        }
    };
    // Also after a failure, wait for the downloads that are running: a large
    // file can be almost done
    await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, storeNext));
    if (failure) {
        throw failure;
    }
}

async function download(url) {
    // The names of assets change with their contents, so any copy will do:
    // that of the build before this one, or of the browser or the CDN
    if (url.startsWith(ASSETS)) {
        const response = await getStoredByAnyBuild(url) || await fetchAll(url).catch(() => null);
        if (response && isFile(response)) {
            return response;
        }
    }

    // Other files keep their names, and the CDN in front of the production
    // site can serve old copies of them (and old 404 responses) for days. It
    // caches each query string separately, so a new one gets the current file.
    const response = await fetchAll(`${url}?fresh=${Date.now()}`, { cache: 'no-store' });
    if (url === PAGE) {
        // A page that cannot be used for navigation, or of another build,
        // e.g. while a release is being uploaded
        if (!response.ok || response.redirected || !(await response.clone().text()).includes(BUILD.id)) {
            throw new Error(`The page at ${url} is not that of build ${BUILD.id}`);
        }
    } else if (!isFile(response)) {
        throw new Error(`Could not download ${url}: ${response.status}`);
    }
    return response;
}

// The downloads that are running. A server can send one file after the other,
// so one that gets nothing may be waiting for a large one before it. They have
// only stalled when none of them gets anything.
const running = new Set();
let stallTimer;
function waitForData() {
    clearTimeout(stallTimer);
    if (running.size) {
        stallTimer = setTimeout(() => running.forEach((controller) => controller.abort()), STALLED_MS);
    }
}

// Fetch a file and wait for all of it. A connection that has stalled would
// otherwise hold up the install until the browser stops it, after minutes.
async function fetchAll(url, options) {
    const controller = new AbortController();
    running.add(controller);
    waitForData();
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        const reader = response.clone().body?.getReader();
        while (reader && !(await reader.read()).done) {
            waitForData();
        }
        return response;
    } finally {
        running.delete(controller);
        waitForData();
    }
}

// Some hosts and networks answer with a web page and status 200 instead of
// the file
function isFile(response) {
    return response.ok && !response.headers.get('Content-Type')?.startsWith('text/html');
}

// Keep the last two before this one: other tabs may still have one of them
// open, and load images from it. The last one may never have been used.
async function deleteOldBuilds() {
    const others = (await caches.keys())
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE);
    await Promise.all(others.slice(0, -2).map((name) => caches.delete(name)));
}
