import { useState, useEffect, useRef } from 'react';
import { AppSettings } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import {
  encryptData,
  decryptData,
  setSecretApiKey,
  getSecretApiKey,
  clearSecretApiKey,
  setSecretImgbbKey,
  getSecretImgbbKey,
  clearSecretImgbbKey,
  resetMasterKeyCache,
  needsReencryption,
} from '../services/cryptoService';
import { readJSON, writeJSON, clearAppStorage } from '../utils/storage';
import { unsubscribeCurrentDevice } from '../services/pushService';
import { normalizeJeedomUrl } from '../utils/jeedomUrl';

export { normalizeJeedomUrl };

const SETTINGS_KEY = 'jeedom_settings';

export interface ImportSettingsOptions {
  /** Keep the API key currently in memory even though the imported Jeedom URL differs. */
  keepApiKey?: boolean;
}

export interface ImportSettingsResult {
  applied: boolean;
  /** The current API key was dropped because the imported URL points to another Jeedom. */
  apiKeyCleared: boolean;
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isSettingsLoaded, setIsSettingsLoaded] = useState(false);
  // Track the last plaintext keys we encrypted to avoid re-encrypting on unrelated changes
  const prevApiKeyRef = useRef<string>('');
  const prevImgbbKeyRef = useRef<string>('');
  // Set once a reset has started: a save still waiting for its encryption must not bring the configuration back
  const resettingRef = useRef(false);

  useEffect(() => {
    const loadSettings = async () => {
      const parsed = readJSON<Record<string, any> | null>(SETTINGS_KEY, null);
      if (parsed && typeof parsed === 'object') {
        try {
          if (parsed.apiKey) {
            const decryptedKey = await decryptData(parsed.apiKey);
            prevApiKeyRef.current = decryptedKey;
            setSecretApiKey(decryptedKey);
            parsed.apiKey = ''; // Keep plaintext out of React state
          }
          if (parsed.imgbbApiKey) {
            const decryptedImgbb = await decryptData(parsed.imgbbApiKey);
            prevImgbbKeyRef.current = decryptedImgbb;
            setSecretImgbbKey(decryptedImgbb);
            parsed.imgbbApiKey = ''; // Keep plaintext out of React state
          }
          if (!parsed.theme) parsed.theme = 'dark';
          setSettings({ ...DEFAULT_SETTINGS, ...parsed });
        } catch (e) {
          console.error("Failed to load settings", e);
          setSettings(DEFAULT_SETTINGS);
        }
      }
      setIsSettingsLoaded(true);
    };
    loadSettings();
  }, []);

  useEffect(() => {
    if (!isSettingsLoaded) return;

    const saveSettings = async () => {
      if (resettingRef.current) return;
      const settingsToSave: AppSettings = { ...settings };
      const effectiveApiKey = (settings.apiKey || getSecretApiKey()).trim();
      const effectiveImgbbKey = (settings.imgbbApiKey || getSecretImgbbKey()).trim();
      const storedParsed = readJSON<Record<string, any>>(SETTINGS_KEY, {});

      const persistSecret = async (
        value: string,
        storedValue: unknown,
        prevRef: { current: string },
      ): Promise<string> => {
        if (value === prevRef.current && typeof storedValue === 'string' && storedValue && !needsReencryption(storedValue)) {
          // Unchanged — reuse the stored ciphertext (avoids a Web Crypto operation on every change)
          return storedValue;
        }
        try {
          const encrypted = await encryptData(value);
          prevRef.current = value;
          return encrypted;
        } catch (err) {
          // Never lose the rest of the configuration because of the vault:
          // the key stays usable in memory for this session, the user will be asked again later.
          console.error("Chiffrement impossible, la clé ne sera pas conservée après rechargement :", err);
          return '';
        }
      };

      if (effectiveApiKey) {
        setSecretApiKey(effectiveApiKey);
        settingsToSave.apiKey = await persistSecret(effectiveApiKey, storedParsed.apiKey, prevApiKeyRef);
        if (resettingRef.current) return;
      } else {
        clearSecretApiKey();
        prevApiKeyRef.current = '';
        settingsToSave.apiKey = '';
      }

      if (effectiveImgbbKey) {
        setSecretImgbbKey(effectiveImgbbKey);
        settingsToSave.imgbbApiKey = await persistSecret(effectiveImgbbKey, storedParsed.imgbbApiKey, prevImgbbKeyRef);
      } else {
        clearSecretImgbbKey();
        prevImgbbKeyRef.current = '';
        settingsToSave.imgbbApiKey = '';
      }

      // The keys are encrypted asynchronously: a reset may have started in the meantime
      if (resettingRef.current) return;
      writeJSON(SETTINGS_KEY, settingsToSave);

      // Purge any plaintext keys from React state immediately after persisting
      if (settings.apiKey || settings.imgbbApiKey) {
        setSettings(prev => ({ ...prev, apiKey: '', imgbbApiKey: '' }));
      }
    };
    saveSettings().catch(err => {
      console.error("Sauvegarde des paramètres échouée :", err);
    });
  }, [settings, isSettingsLoaded]);

  // Theme Application
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const metaThemeColor = document.querySelector("meta[name=theme-color]");
    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", settings.theme === 'dark' ? '#121212' : '#f3f4f6');
    }
  }, [settings.theme]);

  const handleImportConfig = (
    data: { settings?: AppSettings },
    options: ImportSettingsOptions = {},
  ): ImportSettingsResult => {
    if (!data.settings) return { applied: false, apiKeyCleared: false };
    const s = data.settings;
    if (typeof s.jeedomUrl !== 'string' || typeof s.refreshInterval !== 'number') {
      console.error("Import ignoré : données settings invalides");
      return { applied: false, apiKeyCleared: false };
    }

    const importedKey = typeof s.apiKey === 'string' ? s.apiKey.trim() : '';
    const importedImgbb = typeof s.imgbbApiKey === 'string' ? s.imgbbApiKey.trim() : '';
    let apiKeyCleared = false;

    if (importedKey) {
      setSecretApiKey(importedKey);
    } else if (
      getSecretApiKey() &&
      !options.keepApiKey &&
      normalizeJeedomUrl(s.jeedomUrl) !== normalizeJeedomUrl(settings.jeedomUrl)
    ) {
      // The file has no key and points to another Jeedom: never send the current key there
      // without the user's explicit consent (a shared "template" could exfiltrate it).
      clearSecretApiKey();
      apiKeyCleared = true;
    }
    if (importedImgbb) setSecretImgbbKey(importedImgbb);

    setSettings({
      ...DEFAULT_SETTINGS,
      ...s,
      apiKey: importedKey,
      imgbbApiKey: importedImgbb,
      // An import without PIN must not silently remove the admin PIN protection of this device
      dashboardPinHash: s.dashboardPinHash || settings.dashboardPinHash,
    });
    return { applied: true, apiKeyCleared };
  };

  const performResetConfig = async () => {
    resettingRef.current = true;
    // Remove this device's push subscription first (needs the API key to compute the scope)
    try { await unsubscribeCurrentDevice(); } catch { /* ignore */ }

    clearAppStorage();
    clearSecretApiKey();
    clearSecretImgbbKey();
    resetMasterKeyCache();
    try {
      indexedDB.deleteDatabase('easydash_vault');
    } catch { /* ignore */ }
    try {
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.filter(n => !n.includes('precache')).map(n => caches.delete(n)));
      }
    } catch { /* ignore */ }
    window.location.reload();
  };

  return { settings, setSettings, isSettingsLoaded, handleImportConfig, performResetConfig };
}
