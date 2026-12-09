import React from 'react';
import ReactDOM from 'react-dom/client';
import { HelmetProvider } from 'react-helmet-async';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import AppErrorBoundary from './components/AppErrorBoundary';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// Service workers only exist in secure contexts (HTTPS / localhost): when EasyDash is
// served over plain HTTP on the LAN, this block is simply skipped.
if ('serviceWorker' in navigator) {
  // A page that was already controlled is being updated → let App reload it when the user
  // is not editing. The very first installation (no previous controller) needs no reload.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    window.dispatchEvent(new Event('easydash:update-ready'));
  });

  registerSW({
    immediate: true,
    onOfflineReady() {
      console.info('[SW] Application prête pour le hors-ligne');
    },
  });
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <AppErrorBoundary>
      <HelmetProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </HelmetProvider>
    </AppErrorBoundary>
  </React.StrictMode>
);
