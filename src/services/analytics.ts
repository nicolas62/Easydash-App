import ReactGA from 'react-ga4';

export const MEASUREMENT_ID = 'G-YJZZ70VHG0';

const CONSENT_KEY = 'analytics_consent';
const CONSENT_DATE_KEY = 'analytics_consent_date';
// CNIL: the choice must be asked again after 13 months at most
const CONSENT_MAX_AGE_MS = 13 * 30 * 24 * 3600 * 1000;
export const CONSENT_RESET_EVENT = 'easydash:consent-reset';

export type ConsentValue = 'granted' | 'denied';

let initialized = false;

export function getAnalyticsConsent(): ConsentValue | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    if (value !== 'granted' && value !== 'denied') return null;
    const date = Number(localStorage.getItem(CONSENT_DATE_KEY));
    if (!date) {
      // Choice made before the date was recorded: start counting now
      localStorage.setItem(CONSENT_DATE_KEY, String(Date.now()));
      return value;
    }
    if (Date.now() - date > CONSENT_MAX_AGE_MS) return null; // expired → ask again
    return value;
  } catch {
    return null;
  }
}

export const hasAnalyticsConsent = () => getAnalyticsConsent() === 'granted';

export function setAnalyticsConsent(value: ConsentValue): void {
  try {
    localStorage.setItem(CONSENT_KEY, value);
    localStorage.setItem(CONSENT_DATE_KEY, String(Date.now()));
  } catch { /* ignore */ }
  if (value === 'granted') initGA();
  else disableGA();
}

/** Withdraws the choice: analytics stop immediately and the banner is shown again. */
export function resetAnalyticsConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
    localStorage.removeItem(CONSENT_DATE_KEY);
  } catch { /* ignore */ }
  disableGA();
  window.dispatchEvent(new Event(CONSENT_RESET_EVENT));
}

export const initGA = () => {
  if (!MEASUREMENT_ID) return;
  (window as any)[`ga-disable-${MEASUREMENT_ID}`] = false;
  if (initialized) return;
  ReactGA.initialize(MEASUREMENT_ID);
  initialized = true;
};

function disableGA(): void {
  if (!MEASUREMENT_ID) return;
  // Official opt-out flag: gtag stops sending hits for this property
  (window as any)[`ga-disable-${MEASUREMENT_ID}`] = true;
  // Remove the analytics cookies already set on this domain
  try {
    const host = window.location.hostname;
    const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
    document.cookie.split(';').map(c => c.split('=')[0].trim()).filter(n => n === '_ga' || n.startsWith('_ga_')).forEach(name => {
      domains.forEach(domain => {
        document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
      });
    });
  } catch { /* ignore */ }
}

export const logEvent = (category: string, action: string, label?: string) => {
  if (hasAnalyticsConsent() && MEASUREMENT_ID) {
    ReactGA.event({
      category,
      action,
      label,
    });
  }
};
