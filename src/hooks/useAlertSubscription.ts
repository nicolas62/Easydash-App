import { useState, useEffect, useCallback } from 'react';
import {
    isPushSupported,
    fetchPushConfig,
    computePushScope,
    registerSubscription,
    unsubscribeCurrentDevice,
    sendTestNotification,
    fetchDevices as fetchScopedDevices,
    getStoredDeviceId,
    setStoredDeviceId,
    PushDeviceInfo,
} from '../services/pushService';

export type { PushDeviceInfo };

/** Convert a VAPID URL-safe base64 public key to a Uint8Array. */
function urlBase64ToUint8Array(base64: string): Uint8Array {
    const padding = '='.repeat((4 - (base64.length % 4)) % 4);
    const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(b64);
    return Uint8Array.from(raw, c => c.charCodeAt(0));
}

export function useAlertSubscription() {
    const [isSupported, setIsSupported]     = useState(false);
    const [pushAvailable, setPushAvailable] = useState<boolean | null>(null);
    const [isLoading, setIsLoading]         = useState(false);
    const [deviceId, setDeviceId]           = useState<string | null>(() => getStoredDeviceId());
    const [permission, setPermission]       = useState<NotificationPermission>('default');
    const [error, setError]                 = useState<string | null>(null);

    // Optimistic init: a stored deviceId means "probably subscribed"; the SW check below corrects it.
    const [isSubscribed, setIsSubscribed]   = useState<boolean>(() => !!getStoredDeviceId());

    useEffect(() => {
        const supported = isPushSupported();
        setIsSupported(supported);

        if (!supported) {
            setPushAvailable(false);
            setIsSubscribed(false);
            return;
        }

        setPermission(Notification.permission);

        fetchPushConfig()
            .then(cfg => setPushAvailable(cfg !== null))
            .catch(() => setPushAvailable(false));

        // Fix the optimistic state if the browser revoked the subscription (cache cleared…)
        navigator.serviceWorker.getRegistration().then(reg => {
            if (!reg) { setIsSubscribed(false); return; }
            reg.pushManager.getSubscription().then(sub => {
                const storedId = getStoredDeviceId();
                setIsSubscribed(!!sub && !!storedId);
                if (!sub && storedId) {
                    setStoredDeviceId(null);
                    setDeviceId(null);
                }
            }).catch(() => {});
        }).catch(() => {});
    }, []);

    const subscribe = useCallback(async (): Promise<void> => {
        if (!isSupported) return;
        setIsLoading(true);
        setError(null);
        try {
            const perm = await Notification.requestPermission();
            setPermission(perm);
            if (perm !== 'granted') return;

            const scope = await computePushScope();
            if (!scope) throw new Error('Configurez d\'abord votre clé API Jeedom.');

            const config = await fetchPushConfig();
            if (!config) throw new Error('Notifications push non configurées sur le serveur.');

            const reg = await navigator.serviceWorker.ready;
            const subscription = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(config.publicKey) as BufferSource,
            });

            const id = await registerSubscription(subscription, scope);
            setDeviceId(id);
            setIsSubscribed(true);
        } catch (e: any) {
            console.error('[push] subscribe error:', e);
            setError(e?.message || 'Abonnement impossible.');
        } finally {
            setIsLoading(false);
        }
    }, [isSupported]);

    const unsubscribe = useCallback(async (): Promise<void> => {
        if (!isSupported) return;
        setIsLoading(true);
        setError(null);
        try {
            await unsubscribeCurrentDevice();
            setDeviceId(null);
            setIsSubscribed(false);
        } catch (e) {
            console.error('[push] unsubscribe error:', e);
        } finally {
            setIsLoading(false);
        }
    }, [isSupported]);

    const sendTest = useCallback(async (): Promise<void> => {
        if (!deviceId) return;
        await sendTestNotification(deviceId);
    }, [deviceId]);

    const fetchDevices = useCallback((): Promise<PushDeviceInfo[]> => fetchScopedDevices(), []);

    return {
        isSupported,
        pushAvailable,
        isSubscribed,
        isLoading,
        permission,
        deviceId,
        error,
        subscribe,
        unsubscribe,
        sendTest,
        fetchDevices,
    };
}
