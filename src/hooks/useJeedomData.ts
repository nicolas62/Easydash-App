import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { JeedomEqLogic, JeedomCommand, JeedomScenario, AppSettings, WidgetConfig } from '../types';
import { fetchJeedomFullData, fetchSpecificCommandValues, fetchJeedomScenarios } from '../services/jeedomService';
import { jeedomWs } from '../services/jeedomWs';
import { getSecretApiKey } from '../services/cryptoService';
import { ToastType } from '../components/Toast';
import { readJSON, writeJSON } from '../utils/storage';
import { normalizeJeedomUrl } from '../utils/jeedomUrl';

const EQLOGICS_KEY = 'jeedom_eqLogics';

/** Command ids a widget needs to display its values. */
export function getWidgetCommandIds(w: WidgetConfig): string[] {
    const ids: (string | undefined)[] = [];
    switch (w.type) {
        case 'info': ids.push(w.infoId, w.commandId); break;
        case 'toggle':
        case 'action': ids.push(w.infoId); break;
        case 'thermostat': ids.push(w.currentTempCmdId, w.setpointCmdId, w.stateCmdId, w.modeInfoCmdId); break;
        case 'slider': ids.push(w.sliderInfoId); break;
        case 'weather': ids.push(w.tempCmdId, w.conditionCmdId, w.minCmdId, w.maxCmdId); break;
        case 'shutter': ids.push(w.shutterPositionInfoId); break;
        case 'alarm': ids.push(w.alarmStateId); break;
    }
    ids.push(w.displayInfoId);
    return ids.filter((id): id is string => !!id && String(id).trim() !== '').map(String);
}

/** Keeps only the fields the UI needs: the full Jeedom structure can exceed the storage quota. */
function toStoredEqLogics(eqs: JeedomEqLogic[]): JeedomEqLogic[] {
    return eqs.map(eq => ({
        id: eq.id,
        name: eq.name,
        eqType_name: eq.eqType_name,
        isVisible: eq.isVisible,
        isEnable: eq.isEnable,
        object_id: eq.object_id,
        cmds: (eq.cmds || []).map(c => ({
            id: c.id,
            name: c.name,
            type: c.type,
            subType: c.subType,
            unite: c.unite,
            generic_type: c.generic_type,
            eqLogic_id: c.eqLogic_id,
            logicalId: c.logicalId,
            eqType: c.eqType,
            order: c.order,
            isHistorized: c.isHistorized,
            isVisible: c.isVisible,
            value: c.value,
            collectDate: c.collectDate,
            valueDate: c.valueDate,
        } as JeedomCommand)),
    }));
}

const hasValue = (v: unknown) => v !== undefined && v !== null && v !== '';

/** Short non-cryptographic fingerprint (FNV-1a) so that a key change triggers a reload. */
function fingerprint(value: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) {
        h ^= value.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

export function useJeedomData(settings: AppSettings, isSettingsLoaded: boolean, widgets: WidgetConfig[], setNotification: (notification: {message: string, type: ToastType} | null) => void) {
  const [eqLogics, setEqLogics] = useState<JeedomEqLogic[]>(() => {
    const saved = readJSON<JeedomEqLogic[]>(EQLOGICS_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [commands, setCommands] = useState<JeedomCommand[]>([]);
  const [scenarios, setScenarios] = useState<JeedomScenario[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const isFetchingRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);
  const lastErrorTimeRef = useRef(0);
  // Most recent value received for each command (WebSocket / polling)
  const liveValuesRef = useRef<Map<string, string | number>>(new Map());
  // Commands whose value was fetched at least once in this session
  const fetchedIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);
  const lastBatteryAlertRef = useRef('');
  const BACKOFF_THRESHOLD = 3;       // erreurs avant backoff
  const BACKOFF_MS = 2 * 60_000;     // 2 minutes de silence après threshold

  // Callbacks read the latest settings / widgets without being re-created on every change
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const setNotificationRef = useRef(setNotification);
  setNotificationRef.current = setNotification;

  const effectiveKey = settings.apiKey || getSecretApiKey();
  const hasCredentials = settings.useDemoMode || (!!settings.jeedomUrl && !!effectiveKey);

  // Only what identifies the Jeedom connection: changing the theme, a widget or the polling
  // interval must not reload the whole Jeedom structure.
  const connectionKey = useMemo(() => [
      settings.useDemoMode ? 'demo' : normalizeJeedomUrl(settings.jeedomUrl),
      settings.useProxy ? 'proxy' : 'direct',
      effectiveKey ? fingerprint(effectiveKey) : 'nokey',
  ].join('|'), [settings.useDemoMode, settings.jeedomUrl, settings.useProxy, effectiveKey]);

  useEffect(() => { writeJSON(EQLOGICS_KEY, toStoredEqLogics(eqLogics)); }, [eqLogics]);

  const checkBatteryLevels = useCallback((eqs: JeedomEqLogic[]) => {
      const lowBatteryDevices: string[] = [];
      eqs.forEach(eq => {
          (eq.cmds || []).forEach(cmd => {
              const name = String(cmd.name || '').toLowerCase();
              const isBatteryCmd = cmd.generic_type === 'BATTERY' || (name.includes('batterie') && cmd.unite === '%');
              if (isBatteryCmd && hasValue(cmd.value)) {
                  const level = parseFloat(String(cmd.value));
                  if (!isNaN(level) && level < 20) {
                      lowBatteryDevices.push(`${eq.name} (${level}%)`);
                  }
              }
          });
      });
      // Only notify when the list changes (not on every structure reload)
      const signature = lowBatteryDevices.join('|');
      if (signature === lastBatteryAlertRef.current) return;
      lastBatteryAlertRef.current = signature;
      if (lowBatteryDevices.length > 0) {
          const msg = lowBatteryDevices.length > 3
            ? `${lowBatteryDevices.length} équipements ont une batterie faible (< 20%).`
            : `Batterie faible: ${lowBatteryDevices.join(', ')}`;
          setNotificationRef.current({ message: msg, type: 'warning' });
      }
  }, []);

  // Rebuild the flat command list; keep live values when the structure has none
  useEffect(() => {
    const live = liveValuesRef.current;
    const allCmds: JeedomCommand[] = [];
    eqLogics.forEach(eq => {
      (eq.cmds || []).forEach(cmd => {
        const id = String(cmd.id);
        if (!hasValue(cmd.value) && live.has(id)) allCmds.push({ ...cmd, value: live.get(id) });
        else allCmds.push(cmd);
      });
    });
    setCommands(allCmds);
    checkBatteryLevels(eqLogics);
  }, [eqLogics, checkBatteryLevels]);

  const updateCommandValues = useCallback((updates: Array<{id: string, value: string | number}>) => {
      if (updates.length === 0) return;
      updates.forEach(u => liveValuesRef.current.set(String(u.id), u.value));
      setCommands(prevCmds => {
          let newCmds: JeedomCommand[] | null = null;
          const indexById = new Map(prevCmds.map((c, i) => [String(c.id), i]));
          updates.forEach(update => {
              const index = indexById.get(String(update.id));
              if (index !== undefined && String(prevCmds[index].value) !== String(update.value)) {
                   if (!newCmds) newCmds = [...prevCmds];
                   newCmds[index] = { ...newCmds[index], value: update.value };
              }
          });
          return newCmds ?? prevCmds;
      });
  }, []);

  const refreshWidgetValues = useCallback(async (widgetsToRefresh: WidgetConfig[]) => {
      if (widgetsToRefresh.length === 0) return;
      if (isFetchingRef.current) return;

      // Backoff : trop d'échecs consécutifs → pause de 2 minutes
      if (consecutiveErrorsRef.current >= BACKOFF_THRESHOLD) {
          const elapsed = Date.now() - lastErrorTimeRef.current;
          if (elapsed < BACKOFF_MS) {
              console.warn(`[Refresh] Backoff actif (${consecutiveErrorsRef.current} erreurs). Reprise dans ${Math.round((BACKOFF_MS - elapsed) / 1000)}s`);
              return;
          }
          consecutiveErrorsRef.current = 0; // reset après expiration du backoff
      }

      const uniqueIds = Array.from(new Set(widgetsToRefresh.flatMap(getWidgetCommandIds)));
      if (uniqueIds.length === 0) return;

      isFetchingRef.current = true;
      try {
          const updates = await fetchSpecificCommandValues(settingsRef.current, uniqueIds);
          if (updates.length === 0) {
              // Toutes les requêtes ont échoué
              consecutiveErrorsRef.current++;
              lastErrorTimeRef.current = Date.now();
              console.warn(`[Refresh] Échec total (${consecutiveErrorsRef.current}/${BACKOFF_THRESHOLD})`);
          } else {
              consecutiveErrorsRef.current = 0;
              updates.forEach(u => fetchedIdsRef.current.add(String(u.id)));
              updateCommandValues(updates);
          }
      } catch (e) {
          consecutiveErrorsRef.current++;
          lastErrorTimeRef.current = Date.now();
          console.error("Error refreshing widget values", e);
      } finally {
          isFetchingRef.current = false;
      }
  }, [updateCommandValues]);

  const loadAvailableData = useCallback(async () => {
      const current = settingsRef.current;
      if (!current.useDemoMode && (!current.jeedomUrl || (!current.apiKey && !getSecretApiKey()))) return;
      setIsLoading(true);
      try {
          const eqs = await fetchJeedomFullData(current);
          if (eqs.length > 0) {
              setEqLogics(eqs);
          }
      } catch (e) {
          console.error("Error loading available data", e);
      } finally {
          setIsLoading(false);
      }
  }, []);

  // Full load: only when the Jeedom connection itself changes
  useEffect(() => {
    if (!isSettingsLoaded || !hasCredentials) return;
    let cancelled = false;

    const initialLoad = async () => {
      setIsLoading(true);
      setNotificationRef.current(null);
      liveValuesRef.current.clear();
      fetchedIdsRef.current.clear();
      try {
        // Requête 1 : scénarios
        const scenes = await fetchJeedomScenarios(settingsRef.current);
        if (cancelled) return;
        setScenarios(scenes);

        // Requête 2 : structure complète + valeurs cachées Jeedom
        await loadAvailableData();
        if (cancelled) return;

        // Requête 3 : valeurs live des widgets (jeeObject::full peut renvoyer des valeurs
        // nulles pour certains plugins). Sautée si le WebSocket gère déjà les mises à jour.
        const currentWidgets = widgetsRef.current;
        if (!jeedomWs.isConnected() && currentWidgets.length > 0) {
            await refreshWidgetValues(currentWidgets);
        }

        if (!settingsRef.current.useDemoMode && scenes.length === 0 && currentWidgets.length === 0) {
            setNotificationRef.current({
                message: 'Bienvenue ! Commencez par créer un widget ou vérifiez votre connexion.',
                type: 'success'
            });
        }
      } catch (err: any) {
        if (!cancelled) setNotificationRef.current({ message: err.message || 'Erreur de connexion', type: 'error' });
      } finally {
        initialLoadDoneRef.current = true;
        if (!cancelled) setIsLoading(false);
      }
    };

    initialLoadDoneRef.current = false;
    initialLoad();
    return () => { cancelled = true; };
  }, [isSettingsLoaded, hasCredentials, connectionKey, loadAvailableData, refreshWidgetValues]);

  // A widget was added or edited: fetch only the commands we have never read yet
  useEffect(() => {
    if (!isSettingsLoaded || !hasCredentials || !initialLoadDoneRef.current) return;
    const missing = Array.from(new Set(widgets.flatMap(getWidgetCommandIds)))
        .filter(id => !fetchedIdsRef.current.has(id));
    if (missing.length === 0) return;
    missing.forEach(id => fetchedIdsRef.current.add(id));
    fetchSpecificCommandValues(settingsRef.current, missing)
        .then(updateCommandValues)
        .catch(() => missing.forEach(id => fetchedIdsRef.current.delete(id)));
  }, [widgets, isSettingsLoaded, hasCredentials, updateCommandValues]);

  return { eqLogics, commands, scenarios, isLoading, loadAvailableData, refreshWidgetValues, updateCommandValues, setCommands };
}
