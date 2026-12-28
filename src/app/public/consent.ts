/*
    Loads the cookie consent (Cookiebot) and, with the user's consent, the
    analytics (Google Tag Manager).

    They are loaded once the app has started, and nothing in the app waits for
    them: on an unstable connection a request can hang for minutes, and in the
    page's <head> these scripts would keep the app from opening.

    That Tag Manager only loads with consent does not rely on Cookiebot being
    loaded first: this module does not request it before Cookiebot has reported
    consent to statistics, the category Cookiebot puts it in. Cookiebot's
    automatic blocking stays on, for the scripts Tag Manager adds.
*/

const cookiebotGroupId = '8be0770c-8b7f-4e2d-aeb5-2cfded81e177';
const tagManagerId = 'GTM-5BTT3DS';

// Cookiebot's API, as far as it is used here
declare global {
    interface Window {
        Cookiebot?: { consent?: { statistics?: boolean } };
        dataLayer?: unknown[];
    }
}

let tagManagerLoaded = false;

function addScript(src: string, attributes: Record<string, string> = {}): HTMLScriptElement {
    const script = document.createElement('script');
    script.async = true;
    Object.entries(attributes).forEach(([name, value]) => script.setAttribute(name, value));
    script.src = src;
    document.head.appendChild(script);
    return script;
}

function loadTagManagerWithConsent(): void {
    if (tagManagerLoaded || !window.Cookiebot?.consent?.statistics) {
        return;
    }
    tagManagerLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    addScript(`https://www.googletagmanager.com/gtm.js?id=${tagManagerId}`);
}

function loadCookiebot(): void {
    if (!navigator.onLine) {
        window.addEventListener('online', loadCookiebot, { once: true });
        return;
    }
    const script = addScript('https://consent.cookiebot.com/uc.js', {
        id: 'Cookiebot',
        'data-cbid': cookiebotGroupId,
        'data-blockingmode': 'auto'
    });
    script.addEventListener('error', () => {
        script.remove();
        window.addEventListener('online', loadCookiebot, { once: true });
    });
}

/**
 * Ask for cookie consent, and load the analytics if the user gives it, now or
 * on an earlier visit.
 */
export function startConsent(): void {
    // Both are also dispatched for the consent of an earlier visit
    window.addEventListener('CookiebotOnConsentReady', loadTagManagerWithConsent);
    window.addEventListener('CookiebotOnAccept', loadTagManagerWithConsent);
    loadCookiebot();
}
