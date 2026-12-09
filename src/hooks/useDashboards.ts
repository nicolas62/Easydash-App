import { useState, useEffect } from 'react';
import { Dashboard, WidgetConfig } from '../types';
import { readJSON, writeJSON } from '../utils/storage';

const DEFAULT_DASHBOARDS: Dashboard[] = [
    { id: 'default', name: 'Accueil', icon: 'home' },
    { id: 'favorites', name: 'Favoris', icon: 'star' },
];

function loadDashboards(): Dashboard[] {
    const parsed = readJSON<Dashboard[] | null>('jeedom_dashboards', null);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_DASHBOARDS;
    const valid = parsed.filter(d => d && typeof d === 'object' && typeof d.id === 'string');
    if (valid.length === 0) return DEFAULT_DASHBOARDS;
    if (!valid.find(d => d.id === 'favorites')) {
        const defaultIndex = valid.findIndex(d => d.id === 'default');
        if (defaultIndex !== -1) {
            const next = [...valid];
            next.splice(defaultIndex + 1, 0, { id: 'favorites', name: 'Favoris', icon: 'star' });
            return next;
        }
        return [{ id: 'favorites', name: 'Favoris', icon: 'star' }, ...valid];
    }
    return valid;
}

function loadWidgets(): WidgetConfig[] {
    const parsed = readJSON<WidgetConfig[] | null>('jeedom_widgets', null);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(w => w && typeof w === 'object' && typeof w.id === 'string');
}

export function useDashboards() {
  const [dashboards, setDashboards] = useState<Dashboard[]>(loadDashboards);
  const [widgets, setWidgets] = useState<WidgetConfig[]>(loadWidgets);
  const [activeDashboardId, setActiveDashboardId] = useState<string>(() => dashboards[0]?.id ?? 'default');
  const [editingDashboard, setEditingDashboard] = useState<Dashboard | undefined>(undefined);

  useEffect(() => { writeJSON('jeedom_dashboards', dashboards); }, [dashboards]);
  useEffect(() => { writeJSON('jeedom_widgets', widgets); }, [widgets]);

  const handleSaveWidget = (widget: WidgetConfig, editingWidget: WidgetConfig | undefined) => {
    setWidgets(prev => editingWidget ? prev.map(w => w.id === widget.id ? widget : w) : [...prev, widget]);
  };

  const handleSaveDashboard = (dashboard: Dashboard) => {
    if (editingDashboard) setDashboards(prev => prev.map(d => d.id === dashboard.id ? dashboard : d));
    else {
        setDashboards(prev => [...prev, dashboard]);
        setActiveDashboardId(dashboard.id);
    }
    setEditingDashboard(undefined);
  };

  const handleDeleteDashboard = (id: string) => {
      if (dashboards.length <= 1) return;
      const remaining = dashboards.filter(d => d.id !== id);
      setDashboards(remaining);
      setWidgets(prev => prev.filter(w => w.dashboardId !== id));
      if (activeDashboardId === id) setActiveDashboardId(remaining[0].id);
  };

  const handleImportConfig = (
    data: { dashboards?: Dashboard[], widgets?: WidgetConfig[] },
    mode: 'replace' | 'merge' = 'replace'
  ) => {
    const importedDashboards = Array.isArray(data.dashboards)
      ? data.dashboards.filter(d => d && typeof d.id === 'string')
      : undefined;
    const importedWidgets = Array.isArray(data.widgets)
      ? data.widgets.filter(w => w && typeof w.id === 'string')
      : undefined;

    if (mode === 'replace') {
      if (importedDashboards) setDashboards(importedDashboards.length > 0 ? importedDashboards : DEFAULT_DASHBOARDS);
      if (importedWidgets) setWidgets(importedWidgets);
      if (importedDashboards && importedDashboards.length > 0) {
        const exists = importedDashboards.find(d => d.id === activeDashboardId);
        if (!exists) setActiveDashboardId(importedDashboards[0].id);
      }
    } else {
      // Merge : ajoute uniquement les entrées absentes (par ID)
      if (importedDashboards) {
        setDashboards(prev => [
          ...prev,
          ...importedDashboards.filter(d => !prev.find(p => p.id === d.id)),
        ]);
      }
      if (importedWidgets) {
        setWidgets(prev => [
          ...prev,
          ...importedWidgets.filter(w => !prev.find(p => p.id === w.id)),
        ]);
      }
    }
  };

  return {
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
    handleImportConfig
  };
}
