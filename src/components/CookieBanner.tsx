import React, { useState, useEffect } from 'react';
import {
  getAnalyticsConsent,
  setAnalyticsConsent,
  initGA,
  CONSENT_RESET_EVENT,
} from '../services/analytics';

const CookieBanner: React.FC = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const consent = getAnalyticsConsent();
    if (consent === 'granted') initGA();
    setIsVisible(consent === null);

    // "Gérer les cookies" (mentions légales) shows the banner again
    const onReset = () => setIsVisible(true);
    window.addEventListener(CONSENT_RESET_EVENT, onReset);
    return () => window.removeEventListener(CONSENT_RESET_EVENT, onReset);
  }, []);

  const choose = (value: 'granted' | 'denied') => {
    setAnalyticsConsent(value);
    setIsVisible(false);
  };

  if (!isVisible) return null;

  const buttonClass = 'px-4 py-2 text-sm font-medium rounded-lg border transition-colors min-w-[7rem]';

  return (
    <div className="fixed bottom-0 left-0 w-full bg-dark-surface border-t border-border p-4 shadow-lg z-[100] animate-in slide-in-from-bottom-4 duration-300">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="text-content-primary text-sm text-center sm:text-left">
          <p>
            Nous utilisons des cookies de mesure d'audience (Google Analytics) uniquement avec votre accord.
            Vous pouvez changer d'avis à tout moment depuis les mentions légales.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => choose('denied')}
            className={`${buttonClass} border-border text-content-primary bg-input-bg hover:bg-dark-card`}
          >
            Refuser
          </button>
          <button
            onClick={() => choose('granted')}
            className={`${buttonClass} border-border text-content-primary bg-input-bg hover:bg-dark-card`}
          >
            Accepter
          </button>
        </div>
      </div>
    </div>
  );
};

export default CookieBanner;
