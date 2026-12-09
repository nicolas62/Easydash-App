import { AppSettings, JeedomCommand, JeedomEqLogic, JeedomHealthItem, JeedomScenario } from '../types';
import { getSecretApiKey } from './cryptoService';

const getEffectiveApiKey = (settings: AppSettings): string => (settings.apiKey || getSecretApiKey() || '').trim();

// --- MOCK DATA FOR DEMO MODE ---
const MOCK_DATA: JeedomEqLogic[] = [
  {
    id: '1',
    name: 'Salon',
    eqType_name: 'light',
    isVisible: '1',
    isEnable: '1',
    object_id: '1',
    cmds: [
      { id: '101', name: 'Lumière Plafond', type: 'info', subType: 'binary', value: 1, eqLogic_id: '1', logicalId: 'light_state', generic_type: 'LIGHT_STATE', eqType: 'light', order: '1', isHistorized: '0', unite: '', configuration: {}, template: {}, display: {}, isVisible: '1' },
      { id: '102', name: 'On', type: 'action', subType: 'other', eqLogic_id: '1', logicalId: 'light_on', generic_type: 'LIGHT_ON', eqType: 'light', order: '2', isHistorized: '0', unite: '', configuration: {}, template: {}, display: {}, isVisible: '1' },
      { id: '103', name: 'Off', type: 'action', subType: 'other', eqLogic_id: '1', logicalId: 'light_off', generic_type: 'LIGHT_OFF', eqType: 'light', order: '3', isHistorized: '0', unite: '', configuration: {}, template: {}, display: {}, isVisible: '1' }
    ]
  },
  {
    id: '2',
    name: 'Thermostat',
    eqType_name: 'thermostat',
    isVisible: '1',
    isEnable: '1',
    object_id: '1',
    cmds: [
      { id: '201', name: 'Température', type: 'info', subType: 'numeric', value: 21.5, unite: '°C', eqLogic_id: '2', logicalId: 'temp', generic_type: 'THERMOSTAT_TEMPERATURE', eqType: 'thermostat', order: '1', isHistorized: '1', configuration: {}, template: {}, display: {}, isVisible: '1' },
      { id: '202', name: 'Consigne', type: 'info', subType: 'numeric', value: 22, unite: '°C', eqLogic_id: '2', logicalId: 'setpoint', generic_type: 'THERMOSTAT_SETPOINT', eqType: 'thermostat', order: '2', isHistorized: '0', configuration: {}, template: {}, display: {}, isVisible: '1' }
    ]
  }
];

const MOCK_SCENARIOS: JeedomScenario[] = [
    { id: '1', name: 'Départ Maison', group: 'Sécurité', isActive: '1', mode: 'provoc', state: 'stop', lastLaunch: '2023-10-01 08:00:00', object_id: '', isVisible: '1' },
    { id: '2', name: 'Retour Maison', group: 'Sécurité', isActive: '1', mode: 'provoc', state: 'stop', lastLaunch: '2023-10-01 18:00:00', object_id: '', isVisible: '1' },
    { id: '3', name: 'Arrosage Jardin', group: 'Jardin', isActive: '0', mode: 'schedule', state: 'stop', lastLaunch: '2023-09-28 06:00:00', object_id: '', isVisible: '1' },
    { id: '4', name: 'Simulation Présence', group: 'Lumières', isActive: '1', mode: 'schedule', state: 'run', lastLaunch: '2023-10-01 20:00:00', object_id: '', isVisible: '1' },
];

// --- HELPERS ---

const DEFAULT_TIMEOUT_MS = 10_000;
const LONG_TIMEOUT_MS = 30_000;

export type JeedomErrorKind = 'timeout' | 'network' | 'http' | 'rpc' | 'parse' | 'auth';

/** Typed error so that callers can decide whether a retry through another API is safe. */
export class JeedomRequestError extends Error {
    constructor(message: string, public readonly kind: JeedomErrorKind, public readonly status?: number) {
        super(message);
        this.name = 'JeedomRequestError';
    }
}

/**
 * Falling back from JSON-RPC to the HTTP API is only safe when the RPC request was
 * rejected by Jeedom (RPC disabled, unknown method, 4xx). After a timeout or a network
 * failure the command may already have been executed: retrying would run it twice
 * (a toggle would switch back, a scenario would start twice).
 */
const shouldFallbackToHttp = (err: unknown): boolean => {
    if (!(err instanceof JeedomRequestError)) return false;
    if (err.kind === 'rpc' || err.kind === 'parse') return true;
    return err.kind === 'http' && err.status !== undefined && err.status >= 400 && err.status < 500
        && err.status !== 408 && err.status !== 429;
};

/**
 * Wrapper fetch avec AbortController pour éviter les requêtes zombies.
 */
const fetchWithTimeout = (url: string, options: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
};

// Convertit n'importe quoi (Objet ou Tableau) en Tableau
const normalizeList = (data: any): any[] => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    if (typeof data === 'object') return Object.values(data);
    return [];
};

const getBaseApiUrl = (settings: AppSettings): string => {
    let cleanUrl = settings.jeedomUrl.trim();
    if (!cleanUrl) return '';

    // Fix Protocol
    if (!/^https?:\/\//i.test(cleanUrl)) {
        cleanUrl = `http://${cleanUrl}`;
    }

    // Remove Query Params (Robustly)
    try {
        const urlObj = new URL(cleanUrl);
        cleanUrl = `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}`;
    } catch (e) {
        cleanUrl = cleanUrl.split('?')[0].split('#')[0];
    }

    // Remove trailing slash
    if (cleanUrl.endsWith('/')) {
        cleanUrl = cleanUrl.slice(0, -1);
    }

    // Remove specific file endpoints if user included them by mistake
    if (cleanUrl.endsWith('/index.php')) cleanUrl = cleanUrl.replace(/\/index\.php$/, '');
    if (cleanUrl.endsWith('/index.html')) cleanUrl = cleanUrl.replace(/\/index\.html$/, '');

    // If the user already pointed to jeeApi.php, trust them
    if (cleanUrl.endsWith('jeeApi.php')) {
        return cleanUrl;
    }

    // If the user pointed to /core/api, just append the file
    if (cleanUrl.endsWith('/core/api')) {
        return `${cleanUrl}/jeeApi.php`;
    }

    // Common case: root URL (e.g. http://192.168.1.10, https://jeedom.example.com or .../jeedom)
    return `${cleanUrl}/core/api/jeeApi.php`;
};

/** Human readable network failure, with the HTTPS-page / HTTP-Jeedom (mixed content) case. */
const describeNetworkFailure = (baseUrl: string, useProxy: boolean): string => {
    const pageIsHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
    if (!useProxy && pageIsHttps && /^http:\/\//i.test(baseUrl)) {
        return `ECHEC_RESEAU: EasyDash est ouvert en HTTPS mais Jeedom est en HTTP (${baseUrl}) : le navigateur bloque ce contenu mixte. ` +
            `Utilisez l'URL HTTPS (externe) de Jeedom, ouvrez EasyDash en HTTP sur votre réseau local, ` +
            `ou activez le mode Proxy si votre serveur EasyDash est sur le même réseau que Jeedom.`;
    }
    return `ECHEC_RESEAU: Impossible de joindre Jeedom (${baseUrl}).
            1. Le serveur est peut-être inaccessible (port fermé ?).
            2. Si certificat auto-signé : ouvrez l'URL Jeedom dans un nouvel onglet et acceptez le risque${useProxy ? " (ou démarrez le serveur EasyDash avec ALLOW_INSECURE_TLS=true)" : ''}.
            3. Vérifiez le CORS dans Jeedom, ou activez le mode Proxy.`;
};

/** Error returned by the EasyDash proxy itself ({ error: "..." }), if any. */
const readProxyError = async (response: Response): Promise<string | null> => {
    try {
        const data = await response.clone().json();
        return typeof data?.error === 'string' ? data.error : null;
    } catch {
        return null;
    }
};

const httpError = async (response: Response, useProxy: boolean): Promise<JeedomRequestError> => {
    const detail = useProxy ? await readProxyError(response) : null;
    const suffix = detail ? ` — ${detail}` : (response.statusText ? `: ${response.statusText}` : '');
    if (response.status === 504) {
        return new JeedomRequestError(`TIMEOUT: Jeedom n'a pas répondu dans les temps${detail ? ` (${detail})` : ''}.`, 'timeout', 504);
    }
    return new JeedomRequestError(`HTTP ${response.status}${suffix}`, 'http', response.status);
};

const normalizeFetchError = (error: any, baseUrl: string, useProxy: boolean, timeoutMs: number): Error => {
    if (error instanceof JeedomRequestError) return error;
    if (error?.name === 'AbortError') {
        return new JeedomRequestError(`TIMEOUT: Jeedom n'a pas répondu dans les temps (${timeoutMs / 1000}s). Vérifiez que le serveur est accessible.`, 'timeout');
    }
    if (error?.message === 'Failed to fetch' || error?.name === 'TypeError' || error?.message?.includes('ECHEC_RESEAU')) {
        return new JeedomRequestError(describeNetworkFailure(baseUrl, useProxy), 'network');
    }
    return error instanceof Error ? error : new Error(String(error));
};

// Plain-text answers of the HTTP API that are errors, not command values
const PLAIN_TEXT_ERROR = /^(vous n['’]êtes pas autorisé|you are not (allowed|authorized)|clé api (invalide|non valide)|aucune commande correspondant|no command (found|matching))/i;

/**
 * Executes a Standard HTTP GET call to Jeedom API
 * Retourne le JSON brut sans essayer de l'analyser intelligemment.
 */
const jeedomApiCall = async (settings: AppSettings, params: Record<string, string>) => {
    const baseUrl = getBaseApiUrl(settings);

    const urlParams = new URLSearchParams();
    urlParams.append('apikey', getEffectiveApiKey(settings));
    Object.keys(params).forEach(key => urlParams.append(key, params[key]));

    const fetchUrl = `${baseUrl}?${urlParams.toString()}`;

    let response: Response;
    try {
        response = settings.useProxy
            ? await fetchWithTimeout('/api/proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: fetchUrl, method: 'GET' })
              })
            : await fetchWithTimeout(fetchUrl, {
                method: 'GET',
                mode: 'cors',
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                headers: { 'Accept': 'application/json' }
              });
    } catch (error: any) {
        const err = normalizeFetchError(error, baseUrl, settings.useProxy, DEFAULT_TIMEOUT_MS);
        console.error(`API Fail [${params.type ?? '?'}]:`, err.message);
        throw err;
    }

    if (!response.ok) throw await httpError(response, settings.useProxy);

    const text = await response.text();
    if (!text || text.trim() === '') return null;
    const cleanText = text.trim();

    // Gestion spécifique pour le ping qui retourne une string brute
    if (cleanText === 'pong') return 'pong';

    let json: any;
    let isJson = false;
    try {
        json = JSON.parse(cleanText);
        isJson = true;
    } catch { /* not JSON */ }

    if (isJson) {
        // Une erreur Jeedom ne doit jamais être prise pour une valeur ou un succès
        if (json && typeof json === 'object' && json.error) {
            const errMsg = typeof json.error === 'string' ? json.error : (json.error.message || JSON.stringify(json.error));
            if (errMsg && errMsg !== "null") {
                throw new JeedomRequestError(`Jeedom Error: ${errMsg}`, 'rpc');
            }
        }
        return json;
    }

    if (PLAIN_TEXT_ERROR.test(cleanText)) {
        throw new JeedomRequestError(`Jeedom Error: ${cleanText.slice(0, 200)}`, 'auth');
    }

    // Valeur brute d'une commande info (ex: "Arrêté", "12.5")
    if (params.type === 'cmd' && params.id) {
        return cleanText;
    }

    // Scénarios : Jeedom retourne souvent "ok", "1", "true" en texte brut
    if (params.type === 'scenario') {
        return { result: cleanText || 'ok' };
    }

    const snippet = cleanText.length > 100 ? cleanText.substring(0, 100) + '...' : cleanText;
    throw new JeedomRequestError(`Réponse Jeedom invalide (pas de JSON): ${snippet}`, 'parse');
};

// --- JSON RPC CALL ---
const jeedomJsonRpcCall = async (settings: AppSettings, method: string, params: any = {}, timeoutMs = DEFAULT_TIMEOUT_MS) => {
    const baseUrl = getBaseApiUrl(settings);

    const rpcPayload = {
        jsonrpc: "2.0",
        method,
        params: { apikey: getEffectiveApiKey(settings), ...params },
        id: Date.now()
    };

    let response: Response;
    try {
        response = settings.useProxy
            ? await fetchWithTimeout('/api/proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: baseUrl, method: 'POST', body: rpcPayload })
              }, timeoutMs)
            : await fetchWithTimeout(baseUrl, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify(rpcPayload)
              }, timeoutMs);
    } catch (error: any) {
        const err = normalizeFetchError(error, baseUrl, settings.useProxy, timeoutMs);
        console.error(`RPC Fail [${method}]:`, err.message);
        throw err;
    }

    if (!response.ok) throw await httpError(response, settings.useProxy);

    let json: any;
    try {
        json = await response.json();
    } catch {
        throw new JeedomRequestError(`Réponse JSON-RPC invalide pour ${method}`, 'parse');
    }

    if (json?.error) {
        const errMsg = json.error.message || JSON.stringify(json.error);
        if (method === 'scenario::all' && String(errMsg).includes("Vous n'êtes pas autorisé")) {
            console.warn(`[${method}] Accès refusé aux scénarios (droits insuffisants).`);
            throw new JeedomRequestError(`AUTH_ERROR_SCENARIO: ${errMsg}`, 'auth');
        }
        throw new JeedomRequestError(`Jeedom RPC Error: ${errMsg}`, 'rpc');
    }

    return json?.result;
};

// --- API METHODS ---

export const testJeedomConnection = async (settings: AppSettings): Promise<{success: boolean, message: string}> => {
    if(!settings.jeedomUrl || !getEffectiveApiKey(settings)) return { success: false, message: "URL ou Clé API manquante" };

    try {
        // Try JSON RPC Ping first as it's more robust
        try {
            const result = await jeedomJsonRpcCall(settings, 'ping');
            if (result === 'pong') return { success: true, message: "Connexion réussie (RPC) !" };
        } catch (e) {
            // Fallback to HTTP API if RPC fails (older Jeedom versions?)
            // 'ping' is not officially documented for HTTP API, so we use 'object' which is lightweight
            const result = await jeedomApiCall(settings, { type: 'object' });
            if (result && typeof result === 'object') {
                return { success: true, message: "Connexion réussie (HTTP) !" };
            }
        }
        return { success: true, message: "Connecté" };

    } catch (e: any) {
        return { success: false, message: `Erreur: ${e.message}` };
    }
};

export const fetchJeedomFullData = async (settings: AppSettings): Promise<JeedomEqLogic[]> => {
    if (settings.useDemoMode) {
        return new Promise(resolve => setTimeout(() => resolve(JSON.parse(JSON.stringify(MOCK_DATA))), 500));
    }

    const processEqs = (extractedEqs: any[]) => {
        extractedEqs = normalizeList(extractedEqs);
        const validEqs = extractedEqs.filter((item: any) => item && item.id !== undefined && item.name);

        if (validEqs.length > 0) {
            console.log(`fullData : ${validEqs.length} équipements récupérés.`);
            
            return validEqs.filter((eq: any) => {
                const isEnable = eq.isEnable;
                return isEnable === '1' || isEnable === 1 || isEnable === true;
            }).map((eq: any) => {
                if (eq.cmds) {
                    eq.cmds = normalizeList(eq.cmds);
                } else if (eq.commands) {
                    eq.cmds = normalizeList(eq.commands);
                } else {
                    eq.cmds = [];
                }
                return eq;
            });
        }
        return [];
    };

    try {
        // METHOD 1: JSON RPC jeeObject::full
        const json = await jeedomJsonRpcCall(settings, 'jeeObject::full');
        if (json) {
            // jeeObject::full returns an array of objects (rooms), each with an eqLogics array
            let extractedEqs: any[] = [];
            if (Array.isArray(json)) {
                extractedEqs = json.flatMap(room => Array.isArray(room.eqLogics) ? room.eqLogics : []);
            }
            const processed = processEqs(extractedEqs);
            if (processed.length > 0) return processed;
        }
    } catch (e) {
        console.warn("Echec JSON RPC jeeObject::full, tentative fallback HTTP API...", e);
    }

    try {
        // METHOD 2: HTTP API fullData
        const json = await jeedomApiCall(settings, { type: 'fullData' });
        if (!json) return [];

        let extractedEqs: any[] = [];

        const extractEqs = (root: any): any[] => {
            if (!root) return [];
            if (Array.isArray(root)) {
                const hasSubEqs = root.some(item => item && item.eqLogics && Array.isArray(item.eqLogics));
                if (hasSubEqs) {
                    return root.flatMap(room => Array.isArray(room.eqLogics) ? room.eqLogics : []);
                }
                if (root.length > 0 && root[0] && root[0].id && root[0].eqType_name) {
                     return root;
                }
                return root;
            }
            if (typeof root === 'object') {
                if (root.result) return extractEqs(root.result);
                if (root.eqLogics && Array.isArray(root.eqLogics)) return root.eqLogics;
                const values = Object.values(root);
                if (values.length > 0 && (values[0] as any).id && (values[0] as any).eqType_name) {
                    return values;
                }
            }
            return [];
        };

        extractedEqs = extractEqs(json);
        const processed = processEqs(extractedEqs);
        if (processed.length > 0) return processed;

        console.warn("Format fullData inconnu ou vide, tentative fallback eqLogic::all...");

    } catch (e) {
        console.warn("Echec HTTP API fullData, tentative fallback eqLogic::all...", e);
    }

    // METHOD 3: Fallback JSON RPC eqLogic::all + cmd::all
    console.log("Fallback vers eqLogic::all + cmd::all...");
    try {
        const eqLogicsPromise = jeedomJsonRpcCall(settings, 'eqLogic::all');
        const commandsPromise = jeedomJsonRpcCall(settings, 'cmd::all');

        const [eqRaw, cmdRaw] = await Promise.all([eqLogicsPromise, commandsPromise]);

        const getList = (data: any) => {
             if (data?.result) return normalizeList(data.result);
             return normalizeList(data);
        };

        const eqLogics = getList(eqRaw);
        const allCmds = getList(cmdRaw);

        if (eqLogics.length === 0) {
            return [];
        }

        const processedEqs = eqLogics.map((eq: any) => {
            const eqCmds = allCmds.filter((c: any) => String(c.eqLogic_id) === String(eq.id));
            eqCmds.sort((a: any, b: any) => (parseInt(a.order) || 0) - (parseInt(b.order) || 0));
            return { ...eq, cmds: eqCmds };
        });

        return processedEqs.filter((eq: JeedomEqLogic) => {
            const isEnable = eq.isEnable as any;
            return isEnable === '1' || isEnable === 1 || isEnable === true;
        });

    } catch (error) {
        console.error("Erreur critique fetchJeedomFullData", error);
        throw error;
    }
};

type CommandValue = { id: string; value: string | number };

const extractCommandValue = (val: any): string | number => {
    if (val && typeof val === 'object') {
        if (val.value !== undefined) return val.value;
        if (val.result !== undefined) return val.result;
        return JSON.stringify(val);
    }
    return val;
};

// null = unknown yet, true/false once detected (JSON-RPC cmd::execCmd with an array of ids)
let batchExecSupported: boolean | null = null;
const BATCH_SIZE = 50;

/**
 * Reads many info commands in a single JSON-RPC request (`cmd::execCmd` accepts an array of
 * ids on Jeedom 4.x). Returns null when the batch form is not usable, so that the caller
 * falls back to one request per command.
 */
const fetchValuesBatch = async (settings: AppSettings, ids: string[]): Promise<{ values: CommandValue[]; rpcRejected: boolean } | null> => {
    if (batchExecSupported === false || ids.length < 2) return null;
    try {
        const result = await jeedomJsonRpcCall(settings, 'cmd::execCmd', { id: ids });
        if (!result || typeof result !== 'object' || Array.isArray(result)) {
            batchExecSupported = false;
            return null;
        }
        const values: CommandValue[] = [];
        for (const id of ids) {
            if (Object.prototype.hasOwnProperty.call(result, id)) {
                values.push({ id, value: extractCommandValue(result[id]) });
            }
        }
        if (values.length === 0) {
            batchExecSupported = false;
            return null;
        }
        batchExecSupported = true;
        return { values, rpcRejected: false };
    } catch (e) {
        if (e instanceof JeedomRequestError && (e.kind === 'timeout' || e.kind === 'network')) throw e;
        // RPC error: an unknown id makes the whole batch fail, or the batch form is not supported
        return { values: [], rpcRejected: true };
    }
};

export const fetchSpecificCommandValues = async (settings: AppSettings, cmdIds: string[]): Promise<CommandValue[]> => {
    if (cmdIds.length === 0) return [];
    if (settings.useDemoMode) {
        return cmdIds.map(id => ({ id, value: Math.floor(Math.random() * 100) }));
    }

    const fetchOne = async (id: string): Promise<CommandValue | null> => {
        try {
            return { id, value: extractCommandValue(await jeedomJsonRpcCall(settings, 'cmd::execCmd', { id })) };
        } catch (e) {
            if (!shouldFallbackToHttp(e)) return null;
            try {
                let val = await jeedomApiCall(settings, { type: 'cmd', id });
                if (val && typeof val === 'object') {
                    val = val.result !== undefined ? val.result : (val.value !== undefined ? val.value : JSON.stringify(val));
                }
                return { id, value: val };
            } catch {
                return null;
            }
        }
    };

    const results: CommandValue[] = [];
    try {
        for (let i = 0; i < cmdIds.length; i += BATCH_SIZE) {
            const chunkIds = cmdIds.slice(i, i + BATCH_SIZE);
            const batch = await fetchValuesBatch(settings, chunkIds);
            if (batch) results.push(...batch.values);

            const found = new Set(batch?.values.map(v => v.id) ?? []);
            const missing = chunkIds.filter(id => !found.has(id));

            // Limite la concurrence à 3 requêtes simultanées pour éviter les bans IP
            const CHUNK = 3;
            let individualOk = 0;
            for (let j = 0; j < missing.length; j += CHUNK) {
                const chunk = (await Promise.all(missing.slice(j, j + CHUNK).map(fetchOne)))
                    .filter((r): r is CommandValue => r !== null);
                individualOk += chunk.length;
                results.push(...chunk);
            }
            // Batch refused but every command readable one by one → the batch form is unsupported
            if (batch?.rpcRejected && missing.length > 0 && individualOk === missing.length) {
                batchExecSupported = false;
            }
        }
    } catch (e) {
        console.warn('[refresh] Jeedom injoignable :', (e as Error).message);
    }
    return results;
};

export const executeJeedomCommand = async (settings: AppSettings, cmdId: string, options: any = {}): Promise<void> => {
    if (settings.useDemoMode) return;
    if (!cmdId || String(cmdId).trim() === '') {
        console.warn("executeJeedomCommand: ID vide ignoré");
        return;
    }

    try {
        const params: any = { id: cmdId };
        if (options.value !== undefined) {
            params.options = {
                slider: String(options.value),
                title: String(options.value),
                message: String(options.value),
                color: String(options.value)
            };
        }
        await jeedomJsonRpcCall(settings, 'cmd::execCmd', params);
    } catch (e) {
        // No retry after a timeout / network error: the command may already have run
        if (!shouldFallbackToHttp(e)) throw e;
        console.warn("RPC refusé, tentative via l'API HTTP pour l'exécution de la commande...");
        const params: Record<string, string> = {
            type: 'cmd',
            id: cmdId
        };

        if (options.value !== undefined) {
            params.slider = String(options.value);
            params.title = String(options.value);
            params.message = String(options.value);
            params.color = String(options.value);
        }

        await jeedomApiCall(settings, params);
    }
};

/**
 * True when JSON-RPC itself could not be used (access refused, unknown method, unreadable answer, HTTP 4xx).
 * An error raised by the command (for instance « Aucune enceinte cible ») is not one: it must reach the user.
 */
const isRpcUnavailable = (err: unknown): boolean => {
    if (!(err instanceof JeedomRequestError)) return false;
    if (err.kind === 'rpc') {
        return /n['’]êtes pas autorisé|not (allowed|authorized)|aucune méthode correspondante|method not found/i.test(err.message);
    }
    return shouldFallbackToHttp(err);
};

/**
 * Executes an action/message command (for instance « Dire » of the Annonces Cast plugin) with a distinct title
 * (options) and message (text). Unlike executeJeedomCommand, the text is not copied into every field: a number in
 * the text would otherwise become a volume in the title.
 * The HTTP API is only used when JSON-RPC is unavailable: an error raised by the command is thrown as is, without
 * a second try (the HTTP API would return it as a plain value, i.e. as a success).
 */
export const executeJeedomMessage = async (settings: AppSettings, cmdId: string, message: string, title = ''): Promise<void> => {
    if (settings.useDemoMode) return;
    if (!cmdId || String(cmdId).trim() === '') {
        throw new Error('Aucun destinataire : modifiez le widget.');
    }
    try {
        await jeedomJsonRpcCall(settings, 'cmd::execCmd', { id: String(cmdId), options: { title, message } });
        return;
    } catch (e) {
        if (!isRpcUnavailable(e)) throw e;
        console.warn("JSON-RPC indisponible, envoi du message via l'API HTTP...");
    }
    const answer = await jeedomApiCall(settings, { type: 'cmd', id: String(cmdId), title, message });
    // An action command returns nothing: a text in return is the message of an error raised by the command.
    if (typeof answer === 'string' && answer.trim() !== '') {
        throw new JeedomRequestError(`Jeedom Error: ${answer.trim().slice(0, 300)}`, 'rpc');
    }
};

export const fetchJeedomHealth = async (settings: AppSettings): Promise<JeedomHealthItem[]> => {
    if (settings.useDemoMode) return [];

    try {
        let rawData;
        try {
             rawData = await jeedomJsonRpcCall(settings, 'jeedom::isOk');
        } catch(e) {
             // fallback
        }

        if (rawData && typeof rawData === 'object') {
             const items: JeedomHealthItem[] = [];
             Object.keys(rawData).forEach((key) => {
                const val = rawData[key];
                if (typeof val === 'object' && val !== null) {
                    items.push({
                        id: key, 
                        name: key, 
                        state: (val.status === 'OK' || val.state === 'OK') ? 'OK' : 'NOK', 
                        details: val.result || val.comment || JSON.stringify(val), 
                        type: 'other'
                    });
                }
            });
            return items;
        }

        await jeedomJsonRpcCall(settings, 'ping');
        return [{
            id: 'system',
            name: 'API Connection',
            state: 'OK',
            details: 'Connexion API fonctionnelle',
            type: 'network'
        }];

    } catch (e) {
        console.error("Health Fetch Error:", e);
        return [{
            id: 'error',
            name: 'Erreur Connexion',
            state: 'NOK',
            details: (e as Error).message,
            type: 'other'
        }];
    }
};

// --- SCENARIO METHODS (JSON RPC) ---

export const fetchJeedomScenarios = async (settings: AppSettings): Promise<JeedomScenario[]> => {
    if (settings.useDemoMode) {
        return new Promise(resolve => setTimeout(() => resolve(MOCK_SCENARIOS), 500));
    }

    try {
        // Use JSON RPC 'scenario::all'
        const result = await jeedomJsonRpcCall(settings, 'scenario::all');
        
        const list = normalizeList(result);

        const filtered = list
            .filter((s: any) => s && (s.id !== undefined && s.id !== null) && s.name)
            .map((s: any) => ({
                id: String(s.id), // Ensure ID is string
                name: s.name,
                isActive: s.isActive,
                group: s.group,
                mode: s.mode,
                state: s.state,
                lastLaunch: s.lastLaunch,
                object_id: s.object_id,
                isVisible: s.isVisible
            }));
        return filtered;
    } catch (e: any) {
        if (e.message && e.message.startsWith('AUTH_ERROR_SCENARIO')) {
             console.log("Scénarios ignorés : L'utilisateur n'a pas les droits nécessaires.");
        } else {
             console.error("Fetch Scenarios Error (RPC):", e);
        }
        // Return empty array instead of throwing to avoid breaking the whole app load
        return [];
    }
};

/**
 * Helper: exécute une action scénario avec double fallback (RPC → HTTP → erreur claire)
 * Ne relance jamais d'erreur si au moins l'une des méthodes réussit.
 */
const executeScenarioAction = async (
    settings: AppSettings,
    scenarioId: string,
    rpcState: string,
    httpAction: string,
    tags?: string
): Promise<void> => {
    // Tentative 1 : JSON-RPC
    let rpcError: any = null;
    try {
        const rpcParams: Record<string, string> = { id: scenarioId, state: rpcState };
        if (tags) rpcParams.tags = tags;
        await jeedomJsonRpcCall(settings, 'scenario::changeState', rpcParams);
        return; // succès → on sort
    } catch (e: any) {
        rpcError = e;
        console.warn(`[scenario] RPC failed (state=${rpcState}):`, e?.message || e);
    }

    // Pas de second essai après un timeout / une coupure : le scénario a pu être lancé
    if (!shouldFallbackToHttp(rpcError)) {
        if (rpcError instanceof JeedomRequestError && (rpcError.kind === 'network' || rpcError.kind === 'timeout')) {
            throw new Error(`Impossible de joindre Jeedom. Vérifiez la connexion réseau (l'action a peut-être été exécutée).`);
        }
        throw rpcError;
    }

    // Tentative 2 : HTTP API fallback
    try {
        const httpParams: Record<string, string> = { type: 'scenario', id: scenarioId, action: httpAction };
        if (tags) httpParams.tags = tags;
        await jeedomApiCall(settings, httpParams);
        return; // succès → on sort
    } catch (e: any) {
        console.error(`[scenario] HTTP fallback also failed (action=${httpAction}):`, e?.message || e);
        throw new Error(`Echec action scénario. RPC: ${rpcError?.message || '?'} | HTTP: ${e?.message || '?'}`);
    }
};

export const executeScenario = async (
    settings: AppSettings,
    scenarioId: string,
    tags?: { name: string; value: string }[]
): Promise<void> => {
    if (settings.useDemoMode) return;
    const tagsStr = tags?.length ? tags.map(t => `${t.name}=${t.value}`).join('|') : undefined;
    await executeScenarioAction(settings, scenarioId, 'run', 'start', tagsStr);
};

export const stopScenario = async (settings: AppSettings, scenarioId: string): Promise<void> => {
    if (settings.useDemoMode) return;
    await executeScenarioAction(settings, scenarioId, 'stop', 'stop');
};

export const toggleScenarioState = async (settings: AppSettings, scenarioId: string, currentState: boolean): Promise<void> => {
    if (settings.useDemoMode) return;
    const state = currentState ? 'disable' : 'enable';
    await executeScenarioAction(settings, scenarioId, state, state);
};

export const getJeedomHistory = async (settings: AppSettings, commandId: string, startTime: string, endTime: string): Promise<any[]> => {
    if (settings.useDemoMode) {
        // Mock data for demo
        const data: { datetime: string; value: number }[] = [];
        const end = new Date();
        const start = new Date(end.getTime() - 24 * 60 * 60 * 1000); // 24h
        const pad = (n: number) => String(n).padStart(2, '0');
        for (let d = new Date(start); d <= end; d.setHours(d.getHours() + 1)) {
            data.push({
                // Local time, like Jeedom
                datetime: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
                value: Math.floor(Math.random() * 30) + 10
            });
        }
        return new Promise(resolve => setTimeout(() => resolve(data), 500));
    }

    try {
        const result = await jeedomJsonRpcCall(settings, 'cmd::getHistory', {
            id: commandId,
            startTime: startTime,
            endTime: endTime
        });
        return Array.isArray(result) ? result : [];
    } catch (e) {
        console.error("Error fetching history:", e);
        return [];
    }
};

// --- SYSTEM METHODS ---

export const getJeedomUsbMapping = async (settings: AppSettings): Promise<Record<string, string>> => {
    if (settings.useDemoMode) {
        return new Promise(resolve => setTimeout(() => resolve({
            "/dev/ttyUSB0": "Z-Wave Stick (Sigma Designs)",
            "/dev/ttyUSB1": "RFXCom (RFXtrx433)",
            "/dev/ttyACM0": "Zigbee Key (ConBee II)"
        }), 500));
    }
    try {
        const result = await jeedomJsonRpcCall(settings, 'jeedom::getUsbMapping');
        // Result format: { "port": "value", ... } or { "result": { ... } }
        return result || {};
    } catch (e) {
        console.error("Error fetching USB mapping:", e);
        return {};
    }
};

export const jeedomReboot = async (settings: AppSettings): Promise<void> => {
    if (settings.useDemoMode) return new Promise(resolve => setTimeout(resolve, 2000));
    await jeedomJsonRpcCall(settings, 'jeedom::reboot', {}, LONG_TIMEOUT_MS);
};

export const jeedomHalt = async (settings: AppSettings): Promise<void> => {
    if (settings.useDemoMode) return new Promise(resolve => setTimeout(resolve, 2000));
    await jeedomJsonRpcCall(settings, 'jeedom::halt', {}, LONG_TIMEOUT_MS);
};

export const jeedomUpdate = async (settings: AppSettings): Promise<void> => {
    if (settings.useDemoMode) return new Promise(resolve => setTimeout(resolve, 2000));
    await jeedomJsonRpcCall(settings, 'update::update', {}, LONG_TIMEOUT_MS);
};

export const jeedomBackup = async (settings: AppSettings): Promise<void> => {
    if (settings.useDemoMode) return new Promise(resolve => setTimeout(resolve, 2000));
    await jeedomJsonRpcCall(settings, 'jeedom::backup', {}, LONG_TIMEOUT_MS);
};

export const fetchVariableValue = async (settings: AppSettings, name: string): Promise<string | null> => {
    if (settings.useDemoMode) return null;
    if (!name) return null;
    try {
        const result = await jeedomApiCall(settings, { type: 'variable', name });
        if (result === null || result === undefined) return null;
        return String(result);
    } catch {
        return null;
    }
};

export const setVariableValue = async (settings: AppSettings, name: string, value: string): Promise<boolean> => {
    if (settings.useDemoMode) return true;
    if (!name) return false;
    try {
        await jeedomApiCall(settings, { type: 'variable', name, value });
        return true;
    } catch {
        return false;
    }
};