import { AppSettings } from '../types';
import { getSecretApiKey } from './cryptoService';

type JeedomEventCallback = (value: string | number) => void;
type CommandUpdateCallback = (updates: Array<{id: string, value: string | number}>) => void;
export type ConnectionStatus = 'CONNECTING' | 'OPEN' | 'CLOSED';
export type StatusCallback = (status: ConnectionStatus) => void;

const HEARTBEAT_INTERVAL_MS = 30_000; // ping envoyé toutes les 30s
const HEARTBEAT_TIMEOUT_MS = 90_000;  // reconnexion si aucun message depuis 90s

class JeedomWebSocketService {
    private static instance: JeedomWebSocketService;
    private ws: WebSocket | null = null;
    private settings: AppSettings | null = null;
    private connectedApiKey: string = '';
    private subscribers: Map<string, Set<JeedomEventCallback>> = new Map();
    private statusSubscribers: Set<StatusCallback> = new Set();
    private currentStatus: ConnectionStatus = 'CLOSED';
    private reconnectTimeout: NodeJS.Timeout | null = null;
    private reconnectAttempts = 0;
    private isConnecting = false;
    private commandUpdateCallback: CommandUpdateCallback | null = null;
    private currentAttempt: 'A' | 'B' = 'A';
    private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    private lastMessageTime = 0;

    private constructor() {
        if (typeof window === 'undefined') return;
        // Reconnect right away when the network or the tab comes back (tablets, phones in
        // standby) instead of waiting for the exponential backoff (up to 60 s).
        window.addEventListener('online', () => this.reconnectNow());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.reconnectNow();
        });
    }

    private reconnectNow() {
        if (!this.settings) return;
        const ws = this.ws;
        if (ws && ws.readyState === WebSocket.OPEN) {
            // Connection survived the standby? If nothing was received for too long it is a zombie.
            if (Date.now() - this.lastMessageTime <= HEARTBEAT_TIMEOUT_MS) return;
            ws.onclose = null;
            ws.onerror = null;
            ws.close();
            this.ws = null;
            this.stopHeartbeat();
            this.setStatus('CLOSED');
        } else if (ws && ws.readyState === WebSocket.CONNECTING) {
            return;
        } else if (!this.reconnectTimeout) {
            // No reconnection pending → the socket was closed on purpose (disconnect())
            return;
        }
        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }
        this.isConnecting = false;
        this.reconnectAttempts = 0;
        this.currentAttempt = 'A';
        this.initConnection();
    }

    public static getInstance(): JeedomWebSocketService {
        if (!JeedomWebSocketService.instance) {
            JeedomWebSocketService.instance = new JeedomWebSocketService();
        }
        return JeedomWebSocketService.instance;
    }

    private setStatus(status: ConnectionStatus) {
        if (this.currentStatus !== status) {
            this.currentStatus = status;
            this.statusSubscribers.forEach(cb => cb(status));
        }
    }

    public isConnected(): boolean {
        return this.currentStatus === 'OPEN';
    }

    public onUpdate(callback: CommandUpdateCallback) {
        this.commandUpdateCallback = callback;
    }

    public onStatusChange(callback: StatusCallback) {
        this.statusSubscribers.add(callback);
        callback(this.currentStatus); // trigger immediately
        return () => {
            this.statusSubscribers.delete(callback);
        };
    }

    public connect(settings: AppSettings) {
        const effectiveKey = settings.apiKey || getSecretApiKey();
        // If settings haven't changed and we are connected or connecting, do nothing
        if (this.settings && 
            this.settings.jeedomUrl === settings.jeedomUrl && 
            this.connectedApiKey === effectiveKey &&
            (this.ws?.readyState === WebSocket.OPEN || this.ws?.readyState === WebSocket.CONNECTING)) {
            return;
        }

        this.disconnect();

        this.settings = settings;
        this.connectedApiKey = effectiveKey;
        this.reconnectAttempts = 0;
        this.currentAttempt = 'A';
        this.initConnection();
    }

    public disconnect() {
        this.stopHeartbeat();

        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }

        if (this.ws) {
            // Prevent auto-reconnect on intentional disconnect
            this.ws.onclose = null;
            this.ws.onerror = null;
            this.ws.close();
            this.ws = null;
        }

        this.isConnecting = false;
        this.setStatus('CLOSED');
    }

    private startHeartbeat() {
        this.stopHeartbeat();
        this.lastMessageTime = Date.now();

        this.heartbeatInterval = setInterval(() => {
            // Zombie detection : aucun message depuis trop longtemps
            if (Date.now() - this.lastMessageTime > HEARTBEAT_TIMEOUT_MS) {
                console.warn('[JeedomWS] ❤️ Connexion zombie détectée (aucun message depuis 90s). Reconnexion forcée.');
                // On ne se fie pas à onclose (peut ne pas se déclencher sur réseau mort).
                // On force la reconnexion directement ici.
                this.stopHeartbeat();
                this.isConnecting = false;
                if (this.ws) {
                    this.ws.onclose = null;
                    this.ws.onerror = null;
                    this.ws.close();
                    this.ws = null;
                }
                this.setStatus('CLOSED');
                this.currentAttempt = 'A';
                this.scheduleReconnect();
                return;
            }
            // Ping applicatif vers Jeedom
            this.send({ type: 'ping' });
        }, HEARTBEAT_INTERVAL_MS);
    }

    private stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    }

    private getWsUrls(jeedomUrl: string): { urlA: string, urlB: string } {
        let url = jeedomUrl.trim();
        
        // Remove trailing slash
        if (url.endsWith('/')) {
            url = url.slice(0, -1);
        }

        // Determine protocol
        let isHttps = url.startsWith('https://');
        if (window.location.protocol === 'https:') {
            isHttps = true; // Force HTTPS/WSS if the app is loaded over HTTPS to avoid Mixed Content errors
        }
        const protocol = isHttps ? 'wss://' : 'ws://';
        
        // Remove protocol from URL for parsing
        const cleanUrl = url.replace(/^https?:\/\//, '');
        
        // Extract hostname
        const hostname = cleanUrl.split('/')[0].split(':')[0]; // Remove path and existing port

        // Determine port
        // Default Jeedom ports: 8011 for HTTP/WS, 8012 for HTTPS/WSS
        // Allow override via localStorage or Env
        const storedPort = localStorage.getItem('jeedom_ws_port');
        const envPort = import.meta.env.VITE_JEEDOM_WS_PORT;
        
        let port = isHttps ? '8012' : '8011';
        if (storedPort) port = storedPort;
        else if (envPort) port = envPort;

        const urlA = `${protocol}${hostname}:${port}`;
        const urlB = `${protocol}${cleanUrl}/ws/`;

        return { urlA, urlB };
    }

    private initConnection() {
        const apiKey = this.settings?.apiKey || getSecretApiKey();
        if (!this.settings?.jeedomUrl || !apiKey) return;
        if (this.isConnecting) return;

        this.isConnecting = true;
        this.setStatus('CONNECTING');
        
        const urls = this.getWsUrls(this.settings.jeedomUrl);
        const wsUrl = this.currentAttempt === 'A' ? urls.urlA : urls.urlB;
        
        if (this.currentAttempt === 'A') {
            console.info('[JeedomWS] Tentative de connexion WebSocket...');
            console.log(`[JeedomWS] Connexion via port direct (URL A) : ${wsUrl}`);
        } else {
            console.warn(`[JeedomWS] Échec URL A. Tentative de repli via Proxy Apache (URL B) : ${wsUrl}`);
        }

        try {
            this.ws = new WebSocket(wsUrl);
            let hasOpened = false;

            this.ws.onopen = () => {
                hasOpened = true;
                console.log(`[JeedomWS] 🟢 Connecté avec succès via : ${wsUrl}`);
                this.isConnecting = false;
                this.reconnectAttempts = 0;
                this.currentAttempt = 'A'; // Reset for future reconnects
                this.setStatus('OPEN');
                this.startHeartbeat();

                // Authenticate — seul usage autorisé de ws.send()
                this.send({
                    apikey: apiKey
                });
            };

            this.ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    this.handleMessage(data);
                } catch (e) {
                    console.error('[JeedomWS] Failed to parse message', event.data);
                }
            };

            this.ws.onclose = (event) => {
                this.isConnecting = false;
                this.stopHeartbeat();
                this.setStatus('CLOSED');
                
                if (!hasOpened && this.currentAttempt === 'A') {
                    // Fallback to B with 1000ms delay
                    this.currentAttempt = 'B';
                    console.log(`[JeedomWS] Attente de 1000ms avant de tenter l'URL B...`);
                    this.reconnectTimeout = setTimeout(() => {
                        this.initConnection();
                    }, 1000);
                } else {
                    // Either it was open and then closed, or B failed too
                    if (hasOpened) {
                        console.log('[JeedomWS] Disconnected', event.code, event.reason);
                    } else {
                        console.warn(`[JeedomWS] Échec URL B (${wsUrl}). Déclenchement de la reconnexion...`);
                    }
                    this.currentAttempt = 'A'; // Reset for next full cycle
                    this.scheduleReconnect();
                }
            };

            this.ws.onerror = (error) => {
                // onError usually precedes onClose, so we let onClose handle reconnect/fallback
                console.error(`[JeedomWS] Error on ${wsUrl}`, error);
            };

        } catch (e) {
            console.error('[JeedomWS] Connection failed', e);
            this.isConnecting = false;
            this.setStatus('CLOSED');
            
            if (this.currentAttempt === 'A') {
                this.currentAttempt = 'B';
                console.log(`[JeedomWS] Attente de 1000ms avant de tenter l'URL B...`);
                this.reconnectTimeout = setTimeout(() => {
                    this.initConnection();
                }, 1000);
            } else {
                this.currentAttempt = 'A';
                this.scheduleReconnect();
            }
        }
    }

    private send(data: any) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(data));
        }
    }

    private handleMessage(data: any) {
        // Tout message reçu réinitialise le timer zombie
        this.lastMessageTime = Date.now();

        // Réponse au ping applicatif
        if (data.type === 'pong') return;

        if (data.id !== undefined) {
            const cmdId = String(data.id);
            const value = data.value;

            // Mise à jour globale (remplace le polling HTTP)
            if (this.commandUpdateCallback) {
                this.commandUpdateCallback([{ id: cmdId, value }]);
            }

            // Abonnements par commande (usage interne optionnel)
            if (this.subscribers.has(cmdId)) {
                this.subscribers.get(cmdId)?.forEach(cb => cb(value));
            }
        }
    }

    private scheduleReconnect() {
        if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);

        // Exponential backoff: 5s, 10s, 20s, 40s... max 60s
        const delay = Math.min(5000 * Math.pow(2, this.reconnectAttempts), 60000);
        
        console.log(`[JeedomWS] Reconnecting in ${delay}ms...`);
        
        this.reconnectTimeout = setTimeout(() => {
            this.reconnectAttempts++;
            this.initConnection();
        }, delay);
    }

    public subscribe(cmdId: string, callback: JeedomEventCallback) {
        if (!this.subscribers.has(cmdId)) {
            this.subscribers.set(cmdId, new Set());
        }
        this.subscribers.get(cmdId)?.add(callback);
    }

    public unsubscribe(cmdId: string, callback: JeedomEventCallback) {
        if (this.subscribers.has(cmdId)) {
            this.subscribers.get(cmdId)?.delete(callback);
            if (this.subscribers.get(cmdId)?.size === 0) {
                this.subscribers.delete(cmdId);
            }
        }
    }
}

export const jeedomWs = JeedomWebSocketService.getInstance();
