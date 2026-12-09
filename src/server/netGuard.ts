/**
 * Outbound request guard for the Jeedom / camera proxies (SSRF protection).
 *
 * Policy
 * ──────
 * - Always blocked: cloud metadata endpoints, link-local, "this network", multicast,
 *   broadcast and reserved ranges — in every notation (IPv4, IPv6, IPv4-mapped IPv6, NAT64…).
 * - Loopback: allowed (a Jeedom can run on the same host), except EasyDash's own port.
 * - Private networks (RFC 1918, ULA, CGNAT): allowed by default so that a self-hosted
 *   EasyDash can reach a local Jeedom over plain HTTP. Set
 *   PROXY_BLOCK_PRIVATE_NETWORKS=true on a public instance: it can never reach its users'
 *   LANs anyway, and it must not expose its own Docker / hosting network.
 *
 * Hostnames are resolved by our own lookup function at connection time, so the IP that
 * is validated is exactly the IP that is used (no DNS-rebinding window).
 */
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

export interface TargetPolicy {
    blockPrivateNetworks: boolean;
    /** Port of the EasyDash server itself (self-loop protection on loopback). */
    selfPort: number;
}

export type IpCategory = 'blocked' | 'loopback' | 'private' | 'public';

const ALWAYS_BLOCKED = new net.BlockList();
// IPv4
ALWAYS_BLOCKED.addSubnet('0.0.0.0', 8, 'ipv4');          // "this network"
ALWAYS_BLOCKED.addSubnet('169.254.0.0', 16, 'ipv4');     // link-local (AWS/GCP/Azure/OpenStack metadata)
ALWAYS_BLOCKED.addAddress('100.100.100.200', 'ipv4');    // Alibaba Cloud metadata
ALWAYS_BLOCKED.addSubnet('192.0.0.0', 24, 'ipv4');       // IETF protocol assignments (incl. Oracle metadata 192.0.0.192)
ALWAYS_BLOCKED.addSubnet('224.0.0.0', 4, 'ipv4');        // multicast
ALWAYS_BLOCKED.addSubnet('240.0.0.0', 4, 'ipv4');        // reserved + broadcast
// IPv6
ALWAYS_BLOCKED.addAddress('::', 'ipv6');                 // unspecified
ALWAYS_BLOCKED.addSubnet('fe80::', 10, 'ipv6');          // link-local
ALWAYS_BLOCKED.addAddress('fd00:ec2::254', 'ipv6');      // AWS IMDS (IPv6)
ALWAYS_BLOCKED.addSubnet('ff00::', 8, 'ipv6');           // multicast

const LOOPBACK = new net.BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

const PRIVATE = new net.BlockList();
PRIVATE.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE.addSubnet('100.64.0.0', 10, 'ipv4');             // CGNAT / Tailscale
PRIVATE.addSubnet('198.18.0.0', 15, 'ipv4');             // benchmarking
PRIVATE.addSubnet('fc00::', 7, 'ipv6');                  // unique local (ULA)

/**
 * Converts IPv4 addresses embedded in IPv6 (IPv4-mapped ::ffff:a.b.c.d / ::ffff:7f00:1,
 * IPv4-compatible ::a.b.c.d, NAT64 64:ff9b::/96) back to plain IPv4.
 */
export function normalizeIp(address: string): { ip: string; family: 'ipv4' | 'ipv6' } | null {
    let ip = address.trim().replace(/^\[|\]$/g, '');
    const zone = ip.indexOf('%');
    if (zone !== -1) ip = ip.slice(0, zone);
    const version = net.isIP(ip);
    if (version === 4) return { ip, family: 'ipv4' };
    if (version !== 6) return null;

    const lower = ip.toLowerCase();
    const embedded = lower.match(/^(?:::ffff:(?:0:)?|::|64:ff9b::)(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (embedded && net.isIPv4(embedded[1])) return { ip: embedded[1], family: 'ipv4' };

    const hexForm = lower.match(/^(?:::ffff:(?:0:)?|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexForm) {
        const hi = parseInt(hexForm[1], 16);
        const lo = parseInt(hexForm[2], 16);
        return { ip: `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`, family: 'ipv4' };
    }
    return { ip: lower, family: 'ipv6' };
}

export function classifyIp(address: string): IpCategory {
    const n = normalizeIp(address);
    if (!n) return 'blocked';
    if (ALWAYS_BLOCKED.check(n.ip, n.family)) return 'blocked';
    if (LOOPBACK.check(n.ip, n.family)) return 'loopback';
    if (PRIVATE.check(n.ip, n.family)) return 'private';
    return 'public';
}

export function isIpAllowed(address: string, port: number, policy: TargetPolicy): boolean {
    switch (classifyIp(address)) {
        case 'blocked':
            return false;
        case 'loopback':
            return !policy.blockPrivateNetworks && port !== policy.selfPort;
        case 'private':
            return !policy.blockPrivateNetworks;
        default:
            return true;
    }
}

export class BlockedTargetError extends Error {
    constructor(message = 'Destination non autorisée') {
        super(message);
        this.name = 'BlockedTargetError';
    }
}

export function defaultPort(url: URL): number {
    return url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
}

/** Synchronous checks: protocol, port, IP literals. Hostnames are checked by the lookup. */
export function validateTargetUrl(raw: string, policy: TargetPolicy): { ok: true; url: URL } | { ok: false; reason: string } {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return { ok: false, reason: 'URL invalide' };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { ok: false, reason: 'Protocole non autorisé' };
    }
    const port = defaultPort(url);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, reason: 'Port invalide' };
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!host) return { ok: false, reason: 'Hôte manquant' };
    if (net.isIP(host) && !isIpAllowed(host, port, policy)) {
        return { ok: false, reason: 'Destination non autorisée' };
    }
    if (policy.blockPrivateNetworks && /(^|\.)(localhost|local|internal|lan|home|intranet)$/i.test(host)) {
        return { ok: false, reason: 'Destination non autorisée' };
    }
    return { ok: true, url };
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/** dns.lookup replacement that refuses to connect to a forbidden address. */
export function createSafeLookup(port: number, policy: TargetPolicy) {
    return (hostname: string, options: dns.LookupOptions, callback: LookupCallback): void => {
        dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
            if (err) return callback(err, '');
            const list = (addresses as dns.LookupAddress[]).filter(a => isIpAllowed(a.address, port, policy));
            if (list.length === 0) {
                return callback(new BlockedTargetError(), '');
            }
            if (options?.all) return callback(null, list);
            return callback(null, list[0].address, list[0].family);
        });
    };
}

/** Resolves a hostname and checks that every resolved address is allowed. */
export async function resolvesToAllowedAddresses(hostname: string, port: number, policy: TargetPolicy): Promise<boolean> {
    const host = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) return isIpAllowed(host, port, policy);
    try {
        const addresses = await dns.promises.lookup(host, { all: true });
        return addresses.length > 0 && addresses.every(a => isIpAllowed(a.address, port, policy));
    } catch {
        return false;
    }
}

export interface UpstreamOptions {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    /** Total deadline: connection + headers + body. */
    timeoutMs: number;
    maxBytes: number;
    policy: TargetPolicy;
    /** Accept self-signed certificates (scoped to this request only). */
    allowInsecureTls?: boolean;
    /** Inspect the response headers before reading the body; throw to abort. */
    onHeaders?: (status: number, headers: http.IncomingHttpHeaders) => void;
}

export interface UpstreamResponse {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: Buffer;
}

const TLS_ERROR_CODES = new Set([
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'CERT_HAS_EXPIRED',
    'ERR_TLS_CERT_ALTNAME_INVALID',
]);

export class UpstreamError extends Error {
    constructor(message: string, public readonly code: 'timeout' | 'too_large' | 'blocked' | 'rejected' | 'network') {
        super(message);
        this.name = 'UpstreamError';
    }
}

/**
 * Performs one HTTP(S) request with SSRF protection, a hard deadline, a size cap and no
 * redirect following. The body is buffered (bounded by maxBytes).
 */
export function upstreamRequest(rawUrl: string, opts: UpstreamOptions): Promise<UpstreamResponse> {
    const check = validateTargetUrl(rawUrl, opts.policy);
    if ('reason' in check) return Promise.reject(new UpstreamError(check.reason, 'blocked'));
    const url = check.url;
    const port = defaultPort(url);
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;

    return new Promise<UpstreamResponse>((resolve, reject) => {
        let settled = false;
        const finish = (err: Error | null, value?: UpstreamResponse) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (err) reject(err); else resolve(value!);
        };

        const headers: Record<string, string> = { ...(opts.headers || {}) };
        if (opts.body !== undefined) headers['Content-Length'] = String(Buffer.byteLength(opts.body));

        const requestOptions: https.RequestOptions = {
            protocol: url.protocol,
            hostname: url.hostname.replace(/^\[|\]$/g, ''),
            port,
            path: `${url.pathname}${url.search}`,
            method: opts.method,
            headers,
            lookup: createSafeLookup(port, opts.policy) as unknown as https.RequestOptions['lookup'],
            agent: false,
        };
        if (url.username || url.password) {
            requestOptions.auth = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
        }
        if (isHttps) {
            requestOptions.rejectUnauthorized = !opts.allowInsecureTls;
        }

        const req = transport.request(requestOptions, (res) => {
            const status = res.statusCode || 502;
            try {
                opts.onHeaders?.(status, res.headers);
            } catch (e: any) {
                res.destroy();
                return finish(e instanceof UpstreamError ? e : new UpstreamError(e?.message || 'Réponse refusée', 'rejected'));
            }
            const chunks: Buffer[] = [];
            let total = 0;
            res.on('data', (chunk: Buffer) => {
                total += chunk.length;
                if (total > opts.maxBytes) {
                    res.destroy();
                    req.destroy();
                    return finish(new UpstreamError('Réponse trop volumineuse', 'too_large'));
                }
                chunks.push(chunk);
            });
            res.on('end', () => finish(null, { status, headers: res.headers, body: Buffer.concat(chunks) }));
            res.on('error', (e) => finish(new UpstreamError(e.message, 'network')));
            res.on('close', () => {
                if (!res.complete) finish(new UpstreamError('Connexion interrompue', 'network'));
            });
        });

        const timer = setTimeout(() => {
            req.destroy();
            finish(new UpstreamError('Délai dépassé', 'timeout'));
        }, opts.timeoutMs);

        req.on('error', (e: any) => {
            if (e instanceof BlockedTargetError || e?.name === 'BlockedTargetError') {
                return finish(new UpstreamError('Destination non autorisée', 'blocked'));
            }
            if (TLS_ERROR_CODES.has(e?.code)) {
                return finish(new UpstreamError(
                    `Certificat TLS refusé (${e.code}). Si votre Jeedom utilise un certificat auto-signé, démarrez EasyDash avec ALLOW_INSECURE_TLS=true.`,
                    'network',
                ));
            }
            finish(new UpstreamError(e?.message || 'Erreur réseau', 'network'));
        });

        if (opts.body !== undefined) req.write(opts.body);
        req.end();
    });
}

/** Removes secrets (apikey, tokens) from a URL before logging it. */
export function redactUrl(raw: string): string {
    try {
        const u = new URL(raw);
        if (u.username || u.password) { u.username = '***'; u.password = ''; }
        for (const key of [...u.searchParams.keys()]) {
            if (/key|token|pass|secret|auth|hash/i.test(key)) u.searchParams.set(key, '***');
        }
        return u.toString();
    } catch {
        return '[URL invalide]';
    }
}
