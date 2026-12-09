import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeDeviceId, isValidScope, normalizeSeverity, validateSubscriptionShape, PushStore } from './push';

const tmpFiles: string[] = [];
const tmpFile = () => {
    const f = path.join(os.tmpdir(), `easydash-subs-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
    tmpFiles.push(f);
    return f;
};
afterEach(() => { tmpFiles.splice(0).forEach(f => fs.rmSync(f, { force: true })); });

const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'BKey', auth: 'auth' } });

describe('device ids', () => {
    it('are distinct for two devices of the same push service (regression: FCM collision)', () => {
        const a = computeDeviceId('https://fcm.googleapis.com/fcm/send/aaa:APA91bPhone');
        const b = computeDeviceId('https://fcm.googleapis.com/fcm/send/bbb:APA91bDesktop');
        expect(a).not.toBe(b);
        expect(a).toHaveLength(32);
    });
});

describe('validation', () => {
    it('validates scopes and severities', () => {
        expect(isValidScope('a'.repeat(64))).toBe(true);
        expect(isValidScope('A'.repeat(64))).toBe(false);
        expect(isValidScope('abc')).toBe(false);
        expect(normalizeSeverity('critical')).toBe('critical');
        expect(normalizeSeverity({ evil: true })).toBe('info');
    });

    it('validates subscriptions', () => {
        expect(validateSubscriptionShape(sub('https://fcm.googleapis.com/fcm/send/x'))).toBeNull();
        expect(validateSubscriptionShape(sub('http://fcm.googleapis.com/x'))).toMatch(/HTTPS/);
        expect(validateSubscriptionShape({ endpoint: 'https://x/y' })).toMatch(/keys/i);
        expect(validateSubscriptionShape(null)).not.toBeNull();
    });
});

describe('PushStore', () => {
    it('migrates legacy colliding ids and keeps scopes isolated', () => {
        const file = tmpFile();
        const endpoints = ['https://fcm.googleapis.com/fcm/send/aaa', 'https://fcm.googleapis.com/fcm/send/bbb'];
        fs.writeFileSync(file, JSON.stringify(endpoints.map(e => ({
            id: Buffer.from(e).toString('base64').slice(0, 32), // old formula
            subscription: sub(e), deviceName: 'old', createdAt: 1,
        }))));

        const store = new PushStore(file);
        store.load();
        expect(store.size).toBe(2);
        expect(store.byScopeless()).toHaveLength(2);
        // Legacy devices get a grace period start date
        expect(store.byScopeless().every(d => typeof d.lastSeenAt === 'number')).toBe(true);

        const scopeA = 'a'.repeat(64);
        const scopeB = 'b'.repeat(64);
        const idA = computeDeviceId(endpoints[0]);
        store.upsert({ ...store.get(idA)!, scope: scopeA });
        store.upsert({ id: computeDeviceId('https://x.example/1'), subscription: sub('https://x.example/1'), deviceName: 'b', createdAt: 2, scope: scopeB });

        expect(store.byScope(scopeA).map(d => d.id)).toEqual([idA]);
        expect(store.byScope(scopeB)).toHaveLength(1);
        expect(store.countByScope(scopeA)).toBe(1);

        // Persisted atomically and reloadable
        const reloaded = new PushStore(file);
        reloaded.load();
        expect(reloaded.size).toBe(3);
        expect(reloaded.get(idA)?.scope).toBe(scopeA);
        expect(fs.readdirSync(path.dirname(file)).some(f => f.startsWith(path.basename(file)) && f.endsWith('.tmp'))).toBe(false);
    });
});
