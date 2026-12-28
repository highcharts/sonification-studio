import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

describe('Cookie consent and analytics', () => {
    const scripts = (host: string) => [...document.querySelectorAll<HTMLScriptElement>('script')]
        .filter((script) => script.src.includes(host));
    const consent = (statistics: boolean, eventName = 'CookiebotOnConsentReady') => {
        window.Cookiebot = { consent: { statistics } };
        window.dispatchEvent(new Event(eventName));
    };
    const setOnline = (online: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    let listeners: [string, EventListenerOrEventListenerObject][];

    // Each test loads a fresh copy of the module, which remembers whether it
    // has loaded Tag Manager
    const start = async () => {
        vi.resetModules();
        (await import('../../../src/app/public/consent')).startConsent();
    };

    beforeEach(() => {
        listeners = [];
        const add = window.addEventListener.bind(window);
        vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
            listeners.push([type, listener]);
            add(type, listener, options);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        listeners.forEach(([type, listener]) => window.removeEventListener(type, listener));
        document.head.innerHTML = '';
        delete window.Cookiebot;
        delete window.dataLayer;
    });

    test('Loads Cookiebot without making the page wait, with automatic blocking', async () => {
        await start();
        const [script] = scripts('cookiebot.com');
        expect(script.async).toBe(true);
        expect(script.id).toBe('Cookiebot');
        expect(script.dataset.cbid).toBe('8be0770c-8b7f-4e2d-aeb5-2cfded81e177');
        expect(script.dataset.blockingmode).toBe('auto');
    });

    test('Does not load Tag Manager without consent to statistics', async () => {
        await start();
        window.dispatchEvent(new Event('CookiebotOnConsentReady'));
        expect(scripts('googletagmanager')).toHaveLength(0);
        consent(false);
        consent(false, 'CookiebotOnAccept');
        expect(scripts('googletagmanager')).toHaveLength(0);
        expect(window.dataLayer).toBeUndefined();
    });

    test('Loads Tag Manager once with consent to statistics', async () => {
        await start();
        consent(true, 'CookiebotOnAccept');
        consent(true);
        expect(scripts('googletagmanager').map((script) => script.src))
            .toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-5BTT3DS']);
        expect(window.dataLayer).toEqual([{ 'gtm.start': expect.any(Number), event: 'gtm.js' }]);
    });

    test('Waits for the connection when offline', async () => {
        const onLine = setOnline(false);
        await start();
        expect(scripts('cookiebot.com')).toHaveLength(0);
        onLine.mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        window.dispatchEvent(new Event('online'));
        expect(scripts('cookiebot.com')).toHaveLength(1);
    });

    test('Tries again when online after Cookiebot failed to load', async () => {
        await start();
        scripts('cookiebot.com')[0].dispatchEvent(new Event('error'));
        expect(scripts('cookiebot.com')).toHaveLength(0);
        window.dispatchEvent(new Event('online'));
        expect(scripts('cookiebot.com')).toHaveLength(1);
    });
});
