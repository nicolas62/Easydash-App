import { useCallback, useSyncExternalStore } from 'react';
import { AlertRule } from '../types';
import { loadRules, saveRules, RULES_STORAGE_KEY } from '../services/alertService';

/**
 * Single shared store for alert rules.
 * App (evaluation) and the Alerts settings tab (edition) read the same state, so a rule
 * created, edited or disabled takes effect immediately — without reloading the page.
 * Changes made in another tab are picked up through the `storage` event.
 */
let rules: AlertRule[] = loadRules();
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(l => l());

const setRules = (updater: (prev: AlertRule[]) => AlertRule[]) => {
    rules = updater(rules);
    saveRules(rules);
    emit();
};

if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
        if (e.key === RULES_STORAGE_KEY || e.key === null) {
            rules = loadRules();
            emit();
        }
    });
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

const getSnapshot = () => rules;

export function useAlertRules() {
    const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    const addRule = useCallback((rule: AlertRule) => {
        setRules(prev => [...prev, rule]);
    }, []);

    const updateRule = useCallback((updated: AlertRule) => {
        setRules(prev => prev.map(r => r.id === updated.id ? updated : r));
    }, []);

    const deleteRule = useCallback((id: string) => {
        setRules(prev => prev.filter(r => r.id !== id));
    }, []);

    const toggleRule = useCallback((id: string) => {
        setRules(prev => prev.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r));
    }, []);

    return { rules: current, addRule, updateRule, deleteRule, toggleRule };
}
