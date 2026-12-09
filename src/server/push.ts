/**
 * Web Push subscription store.
 *
 * Devices are grouped by "scope" (one scope = one household, derived client-side from the
 * Jeedom API key). Every read / write / broadcast is restricted to the caller's scope, so a
 * shared EasyDash server never mixes the alerts or devices of different users.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type webpush from 'web-push';
import { resolvesToAllowedAddresses, TargetPolicy } from './netGuard.js';

export interface PushDevice {
    id: string;
    subscription: webpush.PushSubscription;
    deviceName: string;
    createdAt: number;
    lastSeenAt?: number;
    /** Household scope. Undefined for subscriptions created before scopes existed. */
    scope?: string;
}

export const SCOPE_PATTERN = /^[a-f0-9]{64}$/;
export const SEVERITIES = ['info', 'warning', 'critical'] as const;
export type Severity = typeof SEVERITIES[number];

export function isValidScope(scope: unknown): scope is string {
    return typeof scope === 'string' && SCOPE_PATTERN.test(scope);
}

export function normalizeSeverity(value: unknown): Severity {
    return (SEVERITIES as readonly string[]).includes(value as string) ? value as Severity : 'info';
}

/** Stable, collision-free device id: SHA-256 of the full push endpoint. */
export function computeDeviceId(endpoint: string): string {
    return crypto.createHash('sha256').update(endpoint).digest('base64url').slice(0, 32);
}

/** Returns an error message, or null when the subscription object looks valid. */
export function validateSubscriptionShape(sub: any): string | null {
    if (!sub || typeof sub !== 'object') return 'Missing subscription';
    if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return 'Invalid endpoint';
    let url: URL;
    try { url = new URL(sub.endpoint); } catch { return 'Invalid endpoint'; }
    if (url.protocol !== 'https:') return 'Endpoint must use HTTPS';
    const keys = sub.keys;
    if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return 'Missing keys';
    if (keys.p256dh.length > 256 || keys.auth.length > 64) return 'Invalid keys';
    return null;
}

const PUBLIC_ONLY: TargetPolicy = { blockPrivateNetworks: true, selfPort: -1 };

/** Push services always live on the public Internet: refuse anything else (SSRF). */
export async function isAllowedPushEndpoint(endpoint: string): Promise<boolean> {
    try {
        const url = new URL(endpoint);
        const port = url.port ? Number(url.port) : 443;
        return url.protocol === 'https:' && await resolvesToAllowedAddresses(url.hostname, port, PUBLIC_ONLY);
    } catch {
        return false;
    }
}

export class PushStore {
    private devices = new Map<string, PushDevice>();

    constructor(private readonly file: string) {}

    /** Loads the JSON file and migrates old (colliding) ids to the endpoint hash. */
    load(): void {
        try {
            if (!fs.existsSync(this.file)) return;
            const data: PushDevice[] = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
            if (!Array.isArray(data)) return;
            let migrated = false;
            const now = Date.now();
            for (const d of data) {
                if (!d?.subscription?.endpoint) continue;
                const id = computeDeviceId(d.subscription.endpoint);
                const device: PushDevice = { ...d, id };
                if (!device.scope && device.lastSeenAt === undefined) {
                    // Legacy device: start its grace period now so it can re-register with a scope
                    device.lastSeenAt = now;
                    migrated = true;
                }
                if (id !== d.id) migrated = true;
                this.devices.set(id, device);
            }
            if (migrated) this.save();
        } catch (e) {
            console.error('[push] Lecture des abonnements impossible :', e);
        }
    }

    /** Atomic write (tmp file + rename) so that a crash never corrupts the store. */
    save(): void {
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            const tmp = `${this.file}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify([...this.devices.values()], null, 2));
            fs.renameSync(tmp, this.file);
        } catch (e) {
            console.error('[push] Écriture des abonnements impossible :', e);
        }
    }

    get size(): number { return this.devices.size; }

    get(id: string): PushDevice | undefined { return this.devices.get(id); }

    has(id: string): boolean { return this.devices.has(id); }

    byScope(scope: string): PushDevice[] {
        return [...this.devices.values()].filter(d => d.scope === scope);
    }

    /** Devices registered before household scopes existed. */
    byScopeless(): PushDevice[] {
        return [...this.devices.values()].filter(d => !d.scope);
    }

    countByScope(scope: string): number {
        let n = 0;
        for (const d of this.devices.values()) if (d.scope === scope) n++;
        return n;
    }

    upsert(device: PushDevice): void {
        this.devices.set(device.id, device);
        this.save();
    }

    delete(id: string): boolean {
        const existed = this.devices.delete(id);
        if (existed) this.save();
        return existed;
    }

    deleteMany(ids: string[]): void {
        let changed = false;
        for (const id of ids) changed = this.devices.delete(id) || changed;
        if (changed) this.save();
    }
}
