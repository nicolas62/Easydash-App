import { useEffect, useRef } from 'react';
import { JeedomCommand, AlertRule, AlertHistory } from '../types';
import {
    loadStates, saveStates, loadHistory, saveHistory, checkRules,
} from '../services/alertService';
import { broadcastAlert } from '../services/pushService';

interface UseAlertsOptions {
    rules: AlertRule[];
    commands: JeedomCommand[];
    onNewAlerts?: (entries: AlertHistory[]) => void;
}

/**
 * Surveille les changements de commandes et déclenche les alertes actives.
 * Doit être appelé dans App.tsx avec les commandes mises à jour par useJeedomData.
 */
export function useAlerts({ rules, commands, onNewAlerts }: UseAlertsOptions) {
    // Index précédent des valeurs pour détecter les changements
    const prevValuesRef = useRef<Map<string, string | number>>(new Map());
    const statesRef     = useRef(loadStates());
    // Ref: l'appelant peut passer un callback inline sans relancer l'évaluation à chaque rendu
    const onNewAlertsRef = useRef(onNewAlerts);
    onNewAlertsRef.current = onNewAlerts;

    useEffect(() => {
        if (rules.length === 0) return;

        const watchedIds = new Set(rules.filter(r => r.enabled).map(r => String(r.cmdId)));
        if (watchedIds.size === 0) return;

        let statesChanged = false;
        const allHistory: AlertHistory[] = [];

        for (const cmd of commands) {
            const id = String(cmd.id);
            if (!watchedIds.has(id)) continue;

            const currentValue = cmd.value ?? '';
            const prevValue    = prevValuesRef.current.get(id);

            // Ignorer si valeur inchangée (évite re-check inutile)
            if (prevValue !== undefined && String(currentValue) === String(prevValue)) continue;

            const { newStates, historyEntries } = checkRules(rules, id, currentValue, statesRef.current);
            statesRef.current = newStates;
            statesChanged = true;
            if (historyEntries.length > 0) allHistory.push(...historyEntries);

            prevValuesRef.current.set(id, currentValue);
        }

        if (statesChanged) saveStates(statesRef.current);
        if (allHistory.length === 0) return;

        saveHistory([...loadHistory(), ...allHistory]);
        onNewAlertsRef.current?.(allHistory);

        // Diffusion Web Push vers les appareils du foyer (fonctionne même app fermée)
        for (const entry of allHistory) {
            const rule = rules.find(r => r.id === entry.ruleId);
            if (rule && (rule.channel === 'notification' || rule.channel === 'both')) {
                const unit = rule.cmdUnit || '';
                void broadcastAlert({
                    title: rule.name,
                    body: `${entry.cmdName ?? entry.cmdId} : ${entry.value}${unit} (seuil ${entry.threshold}${unit})`,
                    severity: entry.severity,
                });
            }
        }
    }, [commands, rules]);
}
