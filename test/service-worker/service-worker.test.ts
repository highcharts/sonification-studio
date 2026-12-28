import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import workerSource from '../../src/service-worker/service-worker.js?raw';
import removeWorkerSource from '../../src/service-worker/remove-service-worker.js?raw';

const app = 'https://example.com/studio/1.3.0/';
const otherApp = 'https://example.com/studio/1.2.0/';
const pageOf = (id: string) => `<meta name="build-id" content="${id}">`;

type Listener = (event: unknown) => void;

// The part of the Cache API the worker uses. Stores the text of responses.
class FakeCache {
    entries = new Map<string, Response>();
    async match(url: string) {
        return this.entries.get(url)?.clone();
    }
    async put(url: string, response: Response) {
        this.entries.set(url, new Response(await response.text(), { headers: response.headers }));
    }
    async keys() {
        return [...this.entries.keys()].map((url) => ({ url }));
    }
}

class FakeCaches {
    all = new Map<string, FakeCache>();
    async open(name: string) {
        if (!this.all.has(name)) {
            this.all.set(name, new FakeCache());
        }
        return this.all.get(name) as FakeCache;
    }
    async match(url: string) {
        const found = [...this.all.values()].find((cache) => cache.entries.has(url));
        return found?.match(url);
    }
    async keys() {
        return [...this.all.keys()];
    }
    async delete(name: string) {
        return this.all.delete(name);
    }
}

describe('The service worker', () => {
    let caches: FakeCaches;
    // The answers of the server by URL without the query string, and all
    // requested URLs
    let server: Record<string, () => Response>;
    let requests: string[];
    let options: Record<string, RequestInit | undefined>;

    const file = (text: string, type = 'text/javascript') =>
        () => new Response(text, { headers: { 'Content-Type': type } });
    const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/html' } });

    const fakeFetch = async (request: string | { url: string }, init?: RequestInit) => {
        const url = typeof request === 'string' ? request : request.url;
        requests.push(url);
        options[url] = init;
        return (server[url] || server[url.split('?')[0]] || notFound)();
    };

    const startWorker = (id: string, files: string[], source = workerSource) => {
        const listeners: Record<string, Listener> = {};
        const self = {
            registration: { scope: app, unregister: vi.fn(async () => true) },
            clients: { claim: vi.fn(async () => undefined) },
            skipWaiting: vi.fn(async () => undefined),
            addEventListener: (type: string, listener: Listener) => {
                listeners[type] = listener;
            }
        };
        new Function('self', 'caches', 'fetch', 'BUILD', source)(self, caches, fakeFetch, { id, files });

        const dispatch = async (type: string, event: object = {}) => {
            let waiting: Promise<unknown> | undefined;
            let response: Promise<Response> | undefined;
            listeners[type]({
                ...event,
                waitUntil: (promise: Promise<unknown>) => {
                    waiting = promise;
                },
                respondWith: (promise: Promise<Response>) => {
                    response = promise;
                }
            });
            await waiting;
            return response && (await response).text();
        };
        return {
            self,
            install: () => dispatch('install'),
            activate: () => dispatch('activate'),
            message: (data: string, ports: object[] = []) => dispatch('message', { data, ports }),
            // Resolves to undefined if the worker leaves the request to the browser
            get: (url: string, mode = 'no-cors', method = 'GET') =>
                dispatch('fetch', { request: { url, mode, method } })
        };
    };

    afterEach(() => {
        vi.useRealTimers();
    });

    const cacheName = (id: string) => `sonification-studio ${app} ${id}`;

    beforeEach(() => {
        caches = new FakeCaches();
        requests = [];
        options = {};
        server = {
            [app]: file(pageOf('aaa'), 'text/html'),
            [app + 'assets/index-1.js']: file('code'),
            [app + 'favicon.ico']: file('icon', 'image/x-icon')
        };
    });

    const installed = async (id = 'aaa', files = ['assets/index-1.js', 'favicon.ico']) => {
        const worker = startWorker(id, files);
        await worker.install();
        await worker.activate();
        return worker;
    };

    describe('Installing', () => {
        test('Stores the page and all files', async () => {
            await installed();
            const cache = await caches.open(cacheName('aaa'));
            expect([...cache.entries.keys()].sort()).toEqual(
                [app, app + 'assets/index-1.js', app + 'favicon.ico']
            );
        });

        test('Requests the page and files that keep their names past the CDN\'s copies', async () => {
            await installed();
            const query = /\?fresh=\d+$/;
            expect(requests.find((url) => url.startsWith(app + '?'))).toMatch(query);
            expect(requests.find((url) => url.includes('favicon'))).toMatch(query);
            requests.filter((url) => query.test(url)).forEach((url) => {
                expect(options[url]?.cache).toBe('no-store');
            });
            // Any copy of this one will do
            expect(requests).toContain(app + 'assets/index-1.js');
        });

        test('Gets an asset past the CDN if it has an old 404 for it', async () => {
            const url = app + 'assets/index-1.js';
            server[url] = () => requests.at(-1) === url ? notFound() : file('code')();
            const worker = await installed();
            expect(await worker.get(url)).toBe('code');
        });

        test('Fails if a file is missing, and only gets the rest the next time', async () => {
            const icon = server[app + 'favicon.ico'];
            delete server[app + 'favicon.ico'];
            const worker = startWorker('aaa', ['assets/index-1.js', 'favicon.ico']);
            await expect(worker.install()).rejects.toThrow('favicon.ico');

            server[app + 'favicon.ico'] = icon;
            requests = [];
            await worker.install();
            expect(requests).toHaveLength(1);
            expect(requests[0]).toContain('favicon.ico');
        });

        test('Fails if a web page is served in place of a file', async () => {
            server[app + 'assets/index-1.js'] = file('<p>Log in', 'text/html; charset=utf-8');
            await expect(startWorker('aaa', ['assets/index-1.js']).install()).rejects.toThrow('index-1.js');
        });

        test('Gets an asset past a request that failed', async () => {
            const url = app + 'assets/index-1.js';
            server[url] = () => {
                if (requests.at(-1) === url) {
                    throw new TypeError('Failed to fetch');
                }
                return file('code')();
            };
            const worker = await installed();
            expect(await worker.get(url)).toBe('code');
        });

        test('Fails with a page that is redirected, which browsers do not open, or an error page', async () => {
            const redirected = file(pageOf('aaa'), 'text/html')();
            Object.defineProperty(redirected, 'redirected', { value: true });
            server[app] = () => redirected;
            await expect(startWorker('aaa', []).install()).rejects.toThrow('build aaa');
            server[app] = () => new Response(pageOf('aaa'), { status: 500 });
            await expect(startWorker('aaa', []).install()).rejects.toThrow('build aaa');
        });

        describe('On a slow connection', () => {
            // A file with the given parts, each this long after the one
            // before it, or that stalls if there are none left to send
            const slowFile = (url: string, partsMs: number[], ends = true) => () => {
                const waits = [...partsMs];
                return new Response(new ReadableStream({
                    async pull(controller) {
                        const { signal } = Object.entries(options)
                            .filter(([requested]) => requested.startsWith(url)).at(-1)![1]!;
                        await new Promise((resolve, reject) => {
                            signal!.addEventListener('abort', () => reject(new Error('Aborted')));
                            if (waits.length) {
                                setTimeout(resolve, waits.shift());
                            }
                        });
                        controller.enqueue(new TextEncoder().encode('x'));
                        if (!waits.length && ends) {
                            controller.close();
                        }
                    }
                }), { headers: { 'Content-Type': 'image/x-icon' } });
            };
            const large = app + 'large.ico', small = app + 'small.ico';
            const install = (files: string[]) => {
                const result = { state: 'installing' };
                startWorker('aaa', files).install().then(
                    () => result.state = 'installed', () => result.state = 'failed'
                );
                return result;
            };
            const stored = async () => [...(await caches.open(cacheName('aaa'))).entries.keys()];

            beforeEach(() => {
                vi.useFakeTimers();
            });

            test('Waits for a file for as long as it keeps arriving', async () => {
                server[large] = slowFile(large, [20000, 20000, 20000, 20000]);
                const result = install(['large.ico']);
                await vi.advanceTimersByTimeAsync(79000);
                expect(result.state).toBe('installing');
                await vi.advanceTimersByTimeAsync(2000);
                expect(result.state).toBe('installed');
            });

            test('Gives up on a file that stalls', async () => {
                server[large] = slowFile(large, [20000, 20000], false);
                const result = install(['large.ico']);
                await vi.advanceTimersByTimeAsync(69000);
                expect(result.state).toBe('installing');
                await vi.advanceTimersByTimeAsync(2000);
                expect(result.state).toBe('failed');
            });

            test('Waits for a file that the server sends after a large one', async () => {
                server[large] = slowFile(large, [20000, 20000, 20000, 20000]);
                server[small] = slowFile(small, [85000]);
                const result = install(['large.ico', 'small.ico']);
                await vi.advanceTimersByTimeAsync(86000);
                expect(result.state).toBe('installed');
            });

            test('Finishes a large file, but starts no other, after one has failed', async () => {
                server[large] = slowFile(large, [20000, 20000]);
                server[small] = slowFile(small, [10000]);
                // The page and three files are downloaded first, and the last
                // file when one of them is done
                server[app] = slowFile(app, [10000]);
                const result = install(['large.ico', 'gone.ico', 'small.ico', 'favicon.ico']);
                // The browser stops the worker when the install fails
                await vi.advanceTimersByTimeAsync(39000);
                expect(result.state).toBe('installing');
                await vi.advanceTimersByTimeAsync(2000);
                expect(result.state).toBe('failed');
                expect(await stored()).toContain(large);
                expect(requests.some((url) => url.includes('favicon.ico'))).toBe(false);
            });
        });

        test('Fails with the page of another build', async () => {
            const worker = startWorker('bbb', []);
            await expect(worker.install()).rejects.toThrow('build bbb');
        });
    });

    describe('Requests', () => {
        test('Gets the page and files from the browser, without requests', async () => {
            const worker = await installed();
            requests = [];
            expect(await worker.get(app, 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + '?utm_source=x#/app', 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + 'index.html', 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + 'home.html', 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + 'assets/index-1.js')).toBe('code');
            expect(requests).toEqual([]);
        });

        test('Leaves other requests to the browser', async () => {
            const worker = await installed();
            expect(await worker.get(app + 'studies/index.html', 'navigate')).toBeUndefined();
            expect(await worker.get(app + 'version.json?fresh=1')).toBeUndefined();
            expect(await worker.get('https://consent.cookiebot.com/uc.js')).toBeUndefined();
            expect(await worker.get(app, 'navigate', 'POST')).toBeUndefined();
        });

        test('Requests what is no longer stored', async () => {
            const worker = await installed();
            caches.all.clear();
            expect(await worker.get(app, 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + 'assets/index-1.js')).toBe('code');
        });
    });

    describe('When the browser\'s storage fails', () => {
        test('The app still opens with a connection, and is not said to be stored', async () => {
            const worker = await installed();
            vi.spyOn(caches, 'open').mockRejectedValue(new Error('Unexpected internal error'));
            vi.spyOn(caches, 'match').mockRejectedValue(new Error('Unexpected internal error'));
            server[app + 'assets/index-0.js'] = file('older code');
            expect(await worker.get(app, 'navigate')).toBe(pageOf('aaa'));
            expect(await worker.get(app + 'assets/index-1.js')).toBe('code');
            expect(await worker.get(app + 'assets/index-0.js')).toBe('older code');
            const postMessage = vi.fn();
            await worker.message('build-id', [{ postMessage }]);
            expect(postMessage).toHaveBeenCalledWith(null);
        });
    });

    describe('A new build', () => {
        const installNext = async (id: string) => {
            server[app] = file(pageOf(id), 'text/html');
            server[app + `assets/index-${id}.js`] = file('code ' + id);
            return installed(id, [`assets/index-${id}.js`]);
        };

        test('Serves its own page, and still has the files of the build before it', async () => {
            await installed();
            const worker = await installNext('bbb');
            delete server[app + 'assets/index-1.js'];
            expect(await worker.get(app, 'navigate')).toBe(pageOf('bbb'));
            expect(await worker.get(app + 'assets/index-1.js')).toBe('code');
        });

        test('Only downloads what the builds before it do not have', async () => {
            await installed();
            server[app] = file(pageOf('bbb'), 'text/html');
            server[app + 'assets/index-2.js'] = file('new code');
            requests = [];
            const worker = await installed('bbb', ['assets/index-1.js', 'assets/index-2.js']);
            expect(requests.map((url) => url.split('?')[0]).sort()).toEqual([app, app + 'assets/index-2.js']);
            expect(await worker.get(app + 'assets/index-1.js')).toBe('code');
        });

        test('Deletes old builds, but nothing of others on the origin', async () => {
            const others = [`sonification-studio ${otherApp} aaa`, 'something else'];
            await Promise.all(others.map((name) => caches.open(name)));
            await installed();
            await installNext('bbb');
            await installNext('ccc');
            // A tab can have aaa open, if bbb was never used
            expect(await caches.keys()).toEqual([...others, cacheName('aaa'), cacheName('bbb'), cacheName('ccc')]);
            await installNext('ddd');
            expect(await caches.keys()).toEqual([...others, cacheName('bbb'), cacheName('ccc'), cacheName('ddd')]);
        });

        test('Takes over only when asked to', async () => {
            const worker = startWorker('aaa', []);
            await worker.install();
            expect(worker.self.skipWaiting).not.toHaveBeenCalled();
            await worker.message('skip-waiting');
            expect(worker.self.skipWaiting).toHaveBeenCalledOnce();
        });

        test('Serves pages that are already open', async () => {
            expect((await installed()).self.clients.claim).toHaveBeenCalledOnce();
        });

        test('Tells its build id, but only while it has all files', async () => {
            const worker = await installed();
            const postMessage = vi.fn();
            await worker.message('build-id', [{ postMessage }]);
            expect(postMessage).toHaveBeenLastCalledWith('aaa');
            (await caches.open(cacheName('aaa'))).entries.delete(app + 'favicon.ico');
            await worker.message('build-id', [{ postMessage }]);
            expect(postMessage).toHaveBeenLastCalledWith(null);
        });
    });

    describe('The worker that removes offline use', () => {
        test('Takes over at once, and deletes what the app has stored, and itself', async () => {
            await installed();
            await caches.open('something else');
            const worker = startWorker('', [], removeWorkerSource);
            await worker.install();
            expect(worker.self.skipWaiting).toHaveBeenCalledOnce();
            await worker.activate();
            expect(await caches.keys()).toEqual(['something else']);
            expect(worker.self.registration.unregister).toHaveBeenCalledOnce();
        });
    });
});
