import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';

import { useSettings } from './hooks/useSettings';
import { useDashboards } from './hooks/useDashboards';
import { useJeedomData } from './hooks/useJeedomData';
import { useUI } from './hooks/useUI';
import { usePullToRefresh } from './hooks/usePullToRefresh';
import { useDnd } from './hooks/useDnd';
import { usePolling } from './hooks/usePolling';
import { useSwipe } from './hooks/useSwipe';
import { useWebSocket } from './hooks/useWebSocket';
import { useNotifications } from './hooks/useNotifications';
import { useAlertRules } from './hooks/useAlertRules';
import { useAlerts } from './hooks/useAlerts';
import { jeedomWs } from './services/jeedomWs';
import { hasSecretApiKey } from './services/cryptoService';
import { syncSubscription } from './services/pushService';
import { lazyWithReload } from './utils/lazyWithReload';

import Header from './components/layout/Header';
import Sidebar from './components/layout/Sidebar';
import MainContent from './components/layout/MainContent';
import MobileNav from './components/layout/MobileNav';
import Modals from './components/modals/Modals';

import LandingPage from './components/LandingPage';
import PrivacyPolicyPage from './components/PrivacyPolicyPage';
import LegalPage from './components/LegalPage';
import CookieBanner from './components/CookieBanner';

const SettingsModal = lazyWithReload(() => import('./components/SettingsModal'));
import RouteTracker from './components/RouteTracker';
import Toast from './components/Toast';
import SEO from './components/SEO';
import PinUnlockModal from './components/PinUnlockModal';
import { useConnectionStatus } from './hooks/useConnectionStatus';

const App: React.FC = () => {
  const location = useLocation();

  // Tous les hooks doivent être appelés inconditionnellement (règles des hooks React)
  const { notification, setNotification } = useNotifications();
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);
  const { settings, setSettings, isSettingsLoaded, performResetConfig, handleImportConfig: importSettings } = useSettings();

  // Déclaré avant useJeedomData / usePolling / useWebSocket qui en dépendent
  const isDemoUrl = useMemo(() => new URLSearchParams(window.location.search).get('demo') === 'true', []);
  const effectiveSettings = useMemo(() => isDemoUrl ? { ...settings, useDemoMode: true } : settings, [settings, isDemoUrl]);

  const {
    dashboards,
    setDashboards,
    widgets,
    setWidgets,
    activeDashboardId,
    setActiveDashboardId,
    editingDashboard,
    setEditingDashboard,
    handleSaveWidget,
    handleSaveDashboard,
    handleDeleteDashboard,
    handleImportConfig: importDashboards
  } = useDashboards();

  const { eqLogics, commands, scenarios, isLoading, loadAvailableData, refreshWidgetValues, updateCommandValues } = useJeedomData(effectiveSettings, isSettingsLoaded, widgets, setNotification);

  const {
    isSettingsOpen, setIsSettingsOpen,
    isEditMode, setIsEditMode,
    isWidgetEditorOpen, setIsWidgetEditorOpen,
    isDashboardModalOpen, setIsDashboardModalOpen,
    isHelpModalOpen, setIsHelpModalOpen,
    isContactModalOpen, setIsContactModalOpen,
    isScenarioModalOpen, setIsScenarioModalOpen,
    isScenarioDetailsOpen, setIsScenarioDetailsOpen,
    selectedScenario,
    isResetConfirmationOpen, setIsResetConfirmationOpen,
    deleteWidgetId,
    deleteDashboardId,
    editingWidget,
    handleAddWidget, handleEditWidget, handleDeleteWidgetClick, confirmDeleteWidget,
    handleDeleteDashboardClick, cancelDeleteDashboard,
    handleAddDashboard, handleEditDashboard, handleScenarioClick,
    isReleaseNotesOpen, setIsReleaseNotesOpen,
    isAdminUnlocked, setIsAdminUnlocked,
  } = useUI(loadAvailableData, dashboards, activeDashboardId, setActiveDashboardId, setDashboards);

  const requirePin = useCallback((action: () => void) => {
    if (!settings.dashboardPinHash || isAdminUnlocked) {
      action();
    } else {
      setPendingAdminAction(() => action);
    }
  }, [settings.dashboardPinHash, isAdminUnlocked]);

  const mainRef = useRef<HTMLElement>(null);
  const { pullChange, handleTouchStart: handlePullToRefreshTouchStart, handleTouchMove, handleTouchEnd: handlePullToRefreshTouchEnd } = usePullToRefresh(mainRef, () => refreshWidgetValues(widgets));

  const { handleTouchStart: handleSwipeTouchStart, handleTouchEnd: handleSwipeTouchEnd } = useSwipe(dashboards, activeDashboardId, setActiveDashboardId);

  const { sensors, handleDragEnd } = useDnd(setWidgets);

  usePolling(effectiveSettings, isSettingsLoaded, refreshWidgetValues, widgets, activeDashboardId);
  useWebSocket(effectiveSettings, isSettingsLoaded, updateCommandValues);

  // ── Système d'alertes ──────────────────────────────────────────────────────
  const { rules } = useAlertRules();
  const [alertHistoryRefreshKey, setAlertHistoryRefreshKey] = useState(0);

  useAlerts({
    rules,
    commands,
    onNewAlerts: () => setAlertHistoryRefreshKey(k => k + 1),
  });

  // Écoute les toasts d'alerte émis par alertService.dispatchNotification()
  useEffect(() => {
    const handler = (e: Event) => {
      const { title, body, severity } = (e as CustomEvent).detail;
      const type = severity === 'critical' ? 'error' : severity === 'warning' ? 'warning' : 'success';
      setNotification({ message: `${title} — ${body}`, type });
    };
    window.addEventListener('easydash:alert', handler);
    return () => window.removeEventListener('easydash:alert', handler);
  }, [setNotification]);
  // Ré-enregistre l'abonnement push de cet appareil (migration vers les foyers, serveur réinitialisé…)
  const hasApiKey = !!(settings.apiKey || hasSecretApiKey());
  useEffect(() => {
    if (isSettingsLoaded && hasApiKey && !effectiveSettings.useDemoMode) void syncSubscription();
  }, [isSettingsLoaded, hasApiKey, effectiveSettings.useDemoMode]);
  // ──────────────────────────────────────────────────────────────────────────

  // Mise à jour de l'application (nouveau service worker) : rechargement seulement quand
  // l'utilisateur n'est pas en train d'éditer, pour ne jamais perdre une saisie.
  const [isUpdateReady, setIsUpdateReady] = useState(false);
  useEffect(() => {
    const onUpdate = () => setIsUpdateReady(true);
    window.addEventListener('easydash:update-ready', onUpdate);
    return () => window.removeEventListener('easydash:update-ready', onUpdate);
  }, []);

  // Rafraîchit les valeurs au changement de dashboard uniquement si le WS ne gère pas les updates
  // (pas au démarrage : le chargement initial lit déjà toutes les valeurs)
  const prevDashboardIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isSettingsLoaded) return;
    const previous = prevDashboardIdRef.current;
    prevDashboardIdRef.current = activeDashboardId;
    if (previous === null || previous === activeDashboardId || jeedomWs.isConnected()) return;
    const currentWidgets = widgets.filter(w => {
      if (activeDashboardId === 'default') return w.isFavorite;
      return w.dashboardId === activeDashboardId;
    });
    if (currentWidgets.length > 0) refreshWidgetValues(currentWidgets);
  }, [activeDashboardId, isSettingsLoaded]);

  const handleTouchStart = (e: React.TouchEvent) => {
    handlePullToRefreshTouchStart(e);
    handleSwipeTouchStart(e);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    handlePullToRefreshTouchEnd();
    handleSwipeTouchEnd(e);
  };

  const currentWidgetsMemo = useMemo(() => widgets.filter(w => {
    if (activeDashboardId === "default") return w.isFavorite;
    return w.dashboardId === activeDashboardId;
  }), [widgets, activeDashboardId]);

  const activeDashboard = useMemo(() => dashboards.find(d => d.id === activeDashboardId), [dashboards, activeDashboardId]);

  const isBusyEditing = isEditMode || isSettingsOpen || isWidgetEditorOpen || isDashboardModalOpen || isScenarioModalOpen || isScenarioDetailsOpen || !!pendingAdminAction;
  useEffect(() => {
    if (!isUpdateReady || isBusyEditing) return;
    const timer = setTimeout(() => window.location.reload(), 1500);
    return () => clearTimeout(timer);
  }, [isUpdateReady, isBusyEditing]);
  const widgetToDelete = useMemo(() => widgets.find(w => w.id === deleteWidgetId), [widgets, deleteWidgetId]);
  const dashboardToDelete = useMemo(() => dashboards.find(d => d.id === deleteDashboardId), [dashboards, deleteDashboardId]);

  // ── Routes statiques (après tous les hooks) ────────────────────────────────
  if (location.pathname === '/privacy') {
    return (
      <>
        <RouteTracker />
        <PrivacyPolicyPage />
        <CookieBanner />
      </>
    );
  }

  if (location.pathname === '/legal') {
    return (
      <>
        <RouteTracker />
        <LegalPage />
        <CookieBanner />
      </>
    );
  }
  // ──────────────────────────────────────────────────────────────────────────

  if (!isSettingsLoaded) {
    return (
      <div className="min-h-screen bg-dark-bg flex items-center justify-center text-jeedom-500">
        <RefreshCw className="animate-spin" size={32} />
      </div>
    );
  }

  const isConfigured = effectiveSettings.useDemoMode || !!(effectiveSettings.jeedomUrl && (effectiveSettings.apiKey || hasSecretApiKey()));

  if (!isConfigured) {
    return (
      <>
        <CookieBanner />
        <LandingPage onConnect={() => setIsSettingsOpen(true)} />
        {notification && (
          <Toast
            message={notification.message}
            type={notification.type}
            onClose={() => setNotification(null)}
          />
        )}
        {isSettingsOpen && (
          <Suspense fallback={null}>
            <SettingsModal
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              settings={settings}
              onSave={setSettings}
            />
          </Suspense>
        )}
      </>
    );
  }


  return (
    <div className="min-h-screen bg-dark-bg text-content-primary flex flex-col font-sans overflow-hidden transition-colors duration-300">
      <RouteTracker />
      <SEO title="EasyDash | Dashboard" />

      {notification && (
        <Toast
          message={notification.message}
          type={notification.type}
          onClose={() => setNotification(null)}
        />
      )}

      <CookieBanner />

      <Header
        isEditMode={isEditMode}
        toggleEditMode={() => isEditMode ? setIsEditMode(false) : requirePin(() => setIsEditMode(true))}
        openSettings={() => requirePin(() => setIsSettingsOpen(true))}
        openScenarios={() => setIsScenarioModalOpen(true)}
        openHelp={() => setIsHelpModalOpen(true)}
        openContact={() => setIsContactModalOpen(true)}
        openResetConfirmation={() => setIsResetConfirmationOpen(true)}
        openReleaseNotes={() => setIsReleaseNotesOpen(true)}
        useDemoMode={settings.useDemoMode}
        isAdminUnlocked={isAdminUnlocked}
        hasPinProtection={!!settings.dashboardPinHash}
        onLock={() => setIsAdminUnlocked(false)}
      />

      <div className="flex h-screen pt-16">
        <Sidebar
          dashboards={dashboards}
          activeDashboardId={activeDashboardId}
          setActiveDashboardId={setActiveDashboardId}
          isEditMode={isEditMode}
          onAddDashboard={() => {
            setEditingDashboard(undefined)
            handleAddDashboard()
          }}
          onEditDashboard={(dashboard) => {
            setEditingDashboard(dashboard)
            handleEditDashboard(dashboard)
          }}
          onDeleteDashboard={handleDeleteDashboardClick}
          openScenarios={() => setIsScenarioModalOpen(true)}
          openHelp={() => setIsHelpModalOpen(true)}
          openContact={() => setIsContactModalOpen(true)}
          openReleaseNotes={() => setIsReleaseNotesOpen(true)}
        />

        <div className="flex-1 flex flex-col min-w-0 bg-dark-bg relative transition-colors duration-300">
          <MobileNav
            dashboards={dashboards}
            activeDashboardId={activeDashboardId}
            setActiveDashboardId={setActiveDashboardId}
            isEditMode={isEditMode}
            onAddDashboard={() => {
                setEditingDashboard(undefined)
                handleAddDashboard()
            }}
            onEditDashboard={(dashboard) => {
                setEditingDashboard(dashboard)
                handleEditDashboard(dashboard)
            }}
            onDeleteDashboard={handleDeleteDashboardClick}
          />
          <MainContent
            scenarios={scenarios}
            settings={effectiveSettings}
            onAddWidget={handleAddWidget}
            onScenarioClick={(scenarioId: string) => {
              const scenario = scenarios.find(s => s.id === scenarioId);
              if (scenario) handleScenarioClick(scenario);
            }}
            mainRef={mainRef}
            pullChange={pullChange}
            isLoading={isLoading}
            activeDashboard={activeDashboard}
            currentWidgets={currentWidgetsMemo}
            commands={commands}
            isEditMode={isEditMode}
            sensors={sensors}
            handleDragEnd={handleDragEnd}
            onEditWidget={handleEditWidget}
            onDeleteWidget={handleDeleteWidgetClick}
            isConfigured={isConfigured}
            handleTouchStart={handleTouchStart}
            handleTouchMove={handleTouchMove}
            handleTouchEnd={handleTouchEnd}
          />
        </div>
      </div>

      <Modals
        isSettingsOpen={isSettingsOpen}
        closeSettings={() => setIsSettingsOpen(false)}
        settings={settings}
        onSaveSettings={setSettings}
        dashboards={dashboards}
        widgets={widgets}
        commands={commands}
        alertHistoryRefreshKey={alertHistoryRefreshKey}
        onImportConfig={(data, mode, options) => {
          importDashboards(data, mode);
          if (mode === 'replace') {
            const result = importSettings(data, options);
            if (result.apiKeyCleared) {
              setNotification({
                message: "Configuration importée. Saisissez la clé API de ce Jeedom dans les paramètres.",
                type: 'warning',
              });
              return; // keep the settings open so that the key can be entered
            }
          }
          setIsSettingsOpen(false);
        }}
        isWidgetEditorOpen={isWidgetEditorOpen}
        closeWidgetEditor={() => setIsWidgetEditorOpen(false)}
        editingWidget={editingWidget}
        onSaveWidget={(widget) => handleSaveWidget(widget, editingWidget)}
        eqLogics={eqLogics}
        activeDashboardId={activeDashboardId}
        isDashboardModalOpen={isDashboardModalOpen}
        closeDashboardModal={() => {
            setIsDashboardModalOpen(false)
            setEditingDashboard(undefined)
        }}
        editingDashboard={editingDashboard}
        onSaveDashboard={(dashboard) => {
            handleSaveDashboard(dashboard)
            setIsDashboardModalOpen(false)
        }}
        deleteWidgetId={deleteWidgetId}
        confirmDeleteWidget={() => confirmDeleteWidget(() => setWidgets(widgets.filter(w => w.id !== deleteWidgetId)))}
        cancelDeleteWidget={() => handleDeleteWidgetClick('')}
        widgetToDelete={widgetToDelete}
        deleteDashboardId={deleteDashboardId}
        confirmDeleteDashboard={() => { if (deleteDashboardId) handleDeleteDashboard(deleteDashboardId); cancelDeleteDashboard(); }}
        cancelDeleteDashboard={cancelDeleteDashboard}
        dashboardToDelete={dashboardToDelete}
        isHelpModalOpen={isHelpModalOpen}
        closeHelpModal={() => setIsHelpModalOpen(false)}
        isContactModalOpen={isContactModalOpen}
        closeContactModal={() => setIsContactModalOpen(false)}
        isScenarioModalOpen={isScenarioModalOpen}
        closeScenarioModal={() => setIsScenarioModalOpen(false)}
        scenarios={scenarios}
        onScenarioClick={(scenario) => handleScenarioClick(scenario)}
        isScenarioDetailsOpen={isScenarioDetailsOpen}
        closeScenarioDetails={() => setIsScenarioDetailsOpen(false)}
        selectedScenario={selectedScenario}
        isResetConfirmationOpen={isResetConfirmationOpen}
        closeResetConfirmation={() => setIsResetConfirmationOpen(false)}
        performResetConfig={performResetConfig}
        isReleaseNotesOpen={isReleaseNotesOpen}
        closeReleaseNotes={() => setIsReleaseNotesOpen(false)}
      />

      {pendingAdminAction && settings.dashboardPinHash && (
        <PinUnlockModal
          storedHash={settings.dashboardPinHash}
          onSuccess={() => {
            setIsAdminUnlocked(true);
            pendingAdminAction();
            setPendingAdminAction(null);
          }}
          onCancel={() => setPendingAdminAction(null)}
        />
      )}
    </div>
  );
};

export default App;
