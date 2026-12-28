/*
    Takes offline use out of the browsers that have it: deletes what the app's
    service worker has stored, and removes the worker. Not part of the build.
    See "Removing offline use" in the README for how to publish it, as sw.js.

    Deleting sw.js from the server instead would leave the installed workers in
    place, serving the version of the app they have.
*/

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(remove());
});

async function remove() {
    // As CACHE_PREFIX in service-worker.js
    const prefix = `sonification-studio ${self.registration.scope} `;
    const names = (await caches.keys()).filter((name) => name.startsWith(prefix));
    await Promise.all(names.map((name) => caches.delete(name)));
    await self.registration.unregister();
}
