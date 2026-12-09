/**
 * Jeedom URL helpers.
 *
 * A Jeedom can be reached through a local URL (plain HTTP, e.g. http://192.168.1.10) or an
 * external one (HTTPS, e.g. https://jeedom.example.com); every helper here works with both.
 */

/** Base URL of the Jeedom installation: "protocol://host[:port][/subpath]" without trailing slash. */
export function jeedomBaseUrl(raw: string | undefined): string {
    const value = (raw || '').trim();
    if (!value) return '';
    const withProtocol = /^https?:\/\//i.test(value) ? value : `http://${value}`;
    try {
        const u = new URL(withProtocol);
        const path = u.pathname
            .replace(/\/core\/api\/jeeApi\.php$/i, '')
            .replace(/\/core\/api\/?$/i, '')
            .replace(/\/(index\.php|index\.html)$/i, '')
            .replace(/\/+$/, '');
        return `${u.protocol}//${u.host.toLowerCase()}${path}`;
    } catch {
        return value.replace(/\/+$/, '');
    }
}

/** Normalized form used to compare two Jeedom URLs ("HTTP://Host/" === "http://host"). */
export function normalizeJeedomUrl(raw: string | undefined): string {
    return jeedomBaseUrl(raw).toLowerCase();
}

function hostOf(raw: string): string {
    try {
        return new URL(raw).hostname.toLowerCase();
    } catch {
        return '';
    }
}

/**
 * Builds the final camera URL.
 * - Relative URLs ("/plugins/camera/...") are resolved against the device's Jeedom URL, so the
 *   same widget works both on the LAN (http) and from outside (https).
 * - The Jeedom API key is only appended for URLs served by Jeedom itself (same host, or a
 *   Jeedom path such as /plugins/ or /core/), never for a third-party camera or service.
 * Returns null when the URL is invalid.
 */
export function resolveCameraUrl(streamUrl: string | undefined, jeedomUrl: string | undefined, apiKey: string): string | null {
    const raw = (streamUrl || '').trim();
    if (!raw) return null;
    const base = jeedomBaseUrl(jeedomUrl);

    let url: URL;
    try {
        if (raw.startsWith('/')) {
            if (!base) return null;
            url = new URL(`${base}${raw}`);
        } else {
            url = new URL(raw);
        }
    } catch {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

    const servedByJeedom =
        (base !== '' && url.hostname.toLowerCase() === hostOf(base)) ||
        /\/(plugins|core)\//i.test(url.pathname);

    if (servedByJeedom && apiKey && !url.searchParams.has('apikey')) {
        url.searchParams.set('apikey', apiKey);
    }
    return url.toString();
}
