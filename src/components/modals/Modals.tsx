import React, { Suspense } from 'react';
import ConfirmationModal from '../ConfirmationModal';
import { lazyWithReload } from '../../utils/lazyWithReload';

// Each modal is mounted (and its code downloaded) only when it is opened.
const SettingsModal      = lazyWithReload(() => import('../SettingsModal'));
const WidgetEditorModal  = lazyWithReload(() => import('../WidgetEditorModal'));
const DashboardModal     = lazyWithReload(() => import('../DashboardModal'));
const HelpModal          = lazyWithReload(() => import('../HelpModal'));
const ContactModal       = lazyWithReload(() => import('../ContactModal'));
const ScenarioModal      = lazyWithReload(() => import('../ScenarioModal'));
const ScenarioDetailsModal = lazyWithReload(() => import('../ScenarioDetailsModal'));
const ReleaseNotesModal  = lazyWithReload(() => import('../ReleaseNotesModal'));
import { AppSettings, Dashboard, WidgetConfig, JeedomEqLogic, JeedomCommand, JeedomScenario } from '../../types';

interface ModalsProps {
  isSettingsOpen: boolean;
  closeSettings: () => void;
  settings: AppSettings;
  onSaveSettings: (settings: AppSettings) => void;
  dashboards: Dashboard[];
  widgets: WidgetConfig[];
  commands: JeedomCommand[];
  alertHistoryRefreshKey?: number;
  onImportConfig: (data: any, mode: 'replace' | 'merge', options?: { keepApiKey?: boolean }) => void;
  isWidgetEditorOpen: boolean;
  closeWidgetEditor: () => void;
  editingWidget?: WidgetConfig;
  onSaveWidget: (widget: WidgetConfig) => void;
  eqLogics: JeedomEqLogic[];
  activeDashboardId: string;
  isDashboardModalOpen: boolean;
  closeDashboardModal: () => void;
  editingDashboard?: Dashboard;
  onSaveDashboard: (dashboard: Dashboard) => void;
  deleteWidgetId: string | null;
  confirmDeleteWidget: () => void;
  cancelDeleteWidget: () => void;
  widgetToDelete?: WidgetConfig;
  deleteDashboardId: string | null;
  confirmDeleteDashboard: () => void;
  cancelDeleteDashboard: () => void;
  dashboardToDelete?: Dashboard;
  isHelpModalOpen: boolean;
  closeHelpModal: () => void;
  isContactModalOpen: boolean;
  closeContactModal: () => void;
  isScenarioModalOpen: boolean;
  closeScenarioModal: () => void;
  scenarios: JeedomScenario[];
  onScenarioClick: (scenario: JeedomScenario) => void;
  isScenarioDetailsOpen: boolean;
  closeScenarioDetails: () => void;
  selectedScenario: JeedomScenario | null;
  isResetConfirmationOpen: boolean;
  closeResetConfirmation: () => void;
  performResetConfig: () => void;
  isReleaseNotesOpen: boolean;
  closeReleaseNotes: () => void;
}

const Modals: React.FC<ModalsProps> = ({
  isSettingsOpen,
  closeSettings,
  settings,
  onSaveSettings,
  dashboards,
  widgets,
  commands,
  alertHistoryRefreshKey,
  onImportConfig,
  isWidgetEditorOpen,
  closeWidgetEditor,
  editingWidget,
  onSaveWidget,
  eqLogics,
  activeDashboardId,
  isDashboardModalOpen,
  closeDashboardModal,
  editingDashboard,
  onSaveDashboard,
  deleteWidgetId,
  confirmDeleteWidget,
  cancelDeleteWidget,
  widgetToDelete,
  deleteDashboardId,
  confirmDeleteDashboard,
  cancelDeleteDashboard,
  dashboardToDelete,
  isHelpModalOpen,
  closeHelpModal,
  isContactModalOpen,
  closeContactModal,
  isScenarioModalOpen,
  closeScenarioModal,
  scenarios,
  onScenarioClick,
  isScenarioDetailsOpen,
  closeScenarioDetails,
  selectedScenario,
  isResetConfirmationOpen,
  closeResetConfirmation,
  performResetConfig,
  isReleaseNotesOpen,
  closeReleaseNotes,
}) => {
  return (
    <Suspense fallback={null}>
      {isSettingsOpen && <SettingsModal
        isOpen={isSettingsOpen}
        onClose={closeSettings}
        settings={settings}
        onSave={onSaveSettings}
        dashboards={dashboards}
        widgets={widgets}
        commands={commands}
        alertHistoryRefreshKey={alertHistoryRefreshKey}
        onImport={onImportConfig}
      />}
      {isWidgetEditorOpen && <WidgetEditorModal
        isOpen={isWidgetEditorOpen}
        onClose={closeWidgetEditor}
        initialData={editingWidget}
        onSave={onSaveWidget}
        availableEqLogics={eqLogics}
        availableScenarios={scenarios}
        dashboardId={activeDashboardId}
        settings={settings}
      />}
      {isDashboardModalOpen && <DashboardModal
        isOpen={isDashboardModalOpen}
        onClose={closeDashboardModal}
        initialData={editingDashboard}
        onSave={onSaveDashboard}
        imgbbApiKey={settings.imgbbApiKey}
      />}
      <ConfirmationModal
        isOpen={!!deleteWidgetId}
        onConfirm={confirmDeleteWidget}
        onClose={cancelDeleteWidget}
        title="Supprimer le widget"
        message={`Êtes-vous sûr de vouloir supprimer le widget "${widgetToDelete?.name}" ?`}
      />
      <ConfirmationModal
        isOpen={!!deleteDashboardId}
        onConfirm={confirmDeleteDashboard}
        onClose={cancelDeleteDashboard}
        title="Supprimer le dashboard"
        message={`Supprimer "${dashboardToDelete?.name}" et tous ses widgets ?`}
        confirmLabel="Supprimer"
      />
      {isHelpModalOpen && <HelpModal isOpen={isHelpModalOpen} onClose={closeHelpModal} />}
      {isContactModalOpen && <ContactModal isOpen={isContactModalOpen} onClose={closeContactModal} />}
      {isScenarioModalOpen && <ScenarioModal
        isOpen={isScenarioModalOpen}
        onClose={closeScenarioModal}
        settings={settings}
      />}
      {isScenarioDetailsOpen && <ScenarioDetailsModal
        isOpen={isScenarioDetailsOpen}
        onClose={closeScenarioDetails}
        scenario={selectedScenario}
        settings={settings}
        onUpdate={() => {}}
      />}
      <ConfirmationModal
        isOpen={isResetConfirmationOpen}
        onConfirm={performResetConfig}
        onClose={closeResetConfirmation}
        title="Réinitialiser la configuration"
        message="Toute votre configuration locale (widgets, dashboards) sera perdue. Les données sur votre Jeedom ne seront pas affectées. Continuer ?"
        confirmLabel="Réinitialiser"
      />
      {isReleaseNotesOpen && <ReleaseNotesModal isOpen={isReleaseNotesOpen} onClose={closeReleaseNotes} />}
    </Suspense>
  );
};

export default Modals;
