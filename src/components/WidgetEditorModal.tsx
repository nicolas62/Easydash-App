import React, { useState, useEffect, useRef, useMemo } from 'react';
import { WidgetConfig, JeedomEqLogic, JeedomCommand, JeedomScenario, AppSettings } from '../types';
import { COLORS, CATEGORIES } from '../constants';
import IconSelector from './IconSelector';
import { fetchJeedomScenarios } from '../services/jeedomService';
import { X, Check, Plus, Trash2, ChevronDown, Search, Command, Layers, RotateCw, Star, Workflow, RefreshCw, ShieldAlert, Megaphone } from 'lucide-react';
import { hashPin } from '../utils/crypto';
import { generateId } from '../utils/id';
import { changerCommandeDestinataire, destinatairesValides, equipementsAvecCommandesMessage } from '../utils/annonce';

interface WidgetEditorModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (widget: WidgetConfig) => void;
    initialData?: WidgetConfig;
    availableEqLogics: JeedomEqLogic[];
    availableScenarios?: JeedomScenario[];
    dashboardId: string;
    settings: AppSettings;
}

// --- COMPOSANT INTERNE DE SÉLECTION AVEC RECHERCHE ---
interface CommandSelectorProps {
    value: string | undefined;
    onChange: (value: string) => void;
    availableEqLogics: JeedomEqLogic[];
    filterType?: 'info' | 'action' | 'all';
    placeholder?: string;
    disabled?: boolean;
}

const CommandSelector: React.FC<CommandSelectorProps> = ({
    value, onChange, availableEqLogics, filterType = 'all', placeholder = "Sélectionner...", disabled
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const wrapperRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Fermer le menu si on clique ailleurs
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Focus sur l'input quand on ouvre
    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
        }
        if (!isOpen) {
            setSearchTerm(""); // Reset recherche à la fermeture
        }
    }, [isOpen]);

    // Trouver le nom de la commande sélectionnée pour l'affichage
    const selectedCommandName = useMemo(() => {
        if (!value) return null;
        for (const eq of (availableEqLogics || [])) {
            const cmd = eq.cmds?.find(c => String(c.id) === String(value));
            if (cmd) return `${eq.name} - ${cmd.name}`;
        }
        return value; // Fallback ID si non trouvé
    }, [value, availableEqLogics]);

    // Filtrer les données
    const filteredData = useMemo(() => {
        const lowerSearch = searchTerm.toLowerCase();

        return (availableEqLogics || []).map(eq => {
            // Filtrer les commandes par type ET par recherche
            const matchingCmds = (eq.cmds || []).filter(cmd => {
                const typeMatch = filterType === 'all' || cmd.type === filterType;
                const searchMatch =
                    cmd.name.toLowerCase().includes(lowerSearch) ||
                    eq.name.toLowerCase().includes(lowerSearch); // On garde si le nom de l'équipement matche aussi

                return typeMatch && searchMatch;
            });

            return { ...eq, cmds: matchingCmds };
        }).filter(eq => eq.cmds.length > 0); // On ne garde que les équipements qui ont des commandes correspondantes
    }, [availableEqLogics, filterType, searchTerm]);

    return (
        <div className="relative" ref={wrapperRef}>
            <button
                type="button"
                disabled={disabled}
                onClick={() => setIsOpen(!isOpen)}
                className={`w-full flex items-center justify-between bg-input-bg border border-border text-content-primary rounded-lg p-3 text-sm outline-none focus:ring-2 focus:ring-jeedom-500 transition-all ${disabled ? 'opacity-50 cursor-not-allowed' : 'hover:border-content-secondary/50'}`}
            >
                <span className={`truncate ${!selectedCommandName ? 'text-content-secondary' : ''}`}>
                    {selectedCommandName || placeholder}
                </span>
                <ChevronDown size={16} className={`ml-2 text-content-secondary transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && !disabled && (
                <div className="absolute z-50 w-full mt-1 bg-dark-card border border-border rounded-lg shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100 flex flex-col max-h-60">
                    {/* Barre de recherche */}
                    <div className="sticky top-0 bg-dark-card p-2 border-b border-border z-10">
                        <div className="relative">
                            <Search className="absolute left-2.5 top-2.5 text-content-secondary" size={14} />
                            <input
                                ref={inputRef}
                                type="text"
                                className="w-full bg-input-bg border border-border rounded-md py-2 pl-8 pr-3 text-sm text-content-primary focus:outline-none focus:border-jeedom-500 placeholder:text-content-secondary/50"
                                placeholder="Rechercher une commande..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                    </div>

                    {/* Liste des résultats */}
                    <div className="overflow-y-auto custom-scrollbar flex-1">
                        {filteredData.length === 0 ? (
                            <div className="p-4 text-center text-xs text-content-secondary">
                                Aucune commande trouvée.
                            </div>
                        ) : (
                            filteredData.map(eq => (
                                <div key={eq.id}>
                                    <div className="px-3 py-1.5 bg-dark-surface/50 text-[10px] font-bold text-jeedom-500 uppercase tracking-wider sticky top-0">
                                        {eq.name}
                                    </div>
                                    {eq.cmds.map(cmd => (
                                        <button
                                            key={cmd.id}
                                            type="button"
                                            onClick={() => {
                                                onChange(cmd.id);
                                                setIsOpen(false);
                                            }}
                                            className={`w-full text-left px-4 py-2 text-sm hover:bg-jeedom-600 hover:text-white transition-colors flex items-center justify-between ${String(value) === String(cmd.id) ? 'bg-jeedom-600/20 text-jeedom-500' : 'text-content-primary'}`}
                                        >
                                            <span>{cmd.name}</span>
                                            {String(value) === String(cmd.id) && <Check size={14} />}
                                        </button>
                                    ))}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

// --- FIN COMPOSANT INTERNE ---

const WidgetEditorModal: React.FC<WidgetEditorModalProps> = ({ isOpen, onClose, onSave, initialData, availableEqLogics, availableScenarios = [], dashboardId, settings }) => {
    const [scenarios, setScenarios] = useState<JeedomScenario[]>(availableScenarios || []);
    const [isLoadingScenarios, setIsLoadingScenarios] = useState(false);
    const [scenarioError, setScenarioError] = useState<string | null>(null);
    const [alarmCodeInput, setAlarmCodeInput] = useState('');
    const [alarmCodeError, setAlarmCodeError] = useState<string | null>(null);
    const [messageError, setMessageError] = useState<string | null>(null);
    const messageErrorRef = useRef<HTMLParagraphElement>(null);

    // Commandes proposées au widget Message : actions de sous-type message, Annonces Cast en premier
    const messageEqLogics = useMemo(() => equipementsAvecCommandesMessage(availableEqLogics), [availableEqLogics]);

    // The « Valider » button is outside the scrolling form: bring the error into view
    useEffect(() => {
        if (messageError) messageErrorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, [messageError]);

    // Sync with props but allow local override
    useEffect(() => {
        if ((availableScenarios || []).length > 0) {
            setScenarios(availableScenarios);
        }
    }, [availableScenarios]);

    const loadScenarios = async () => {
        if (!settings) return;
        setIsLoadingScenarios(true);
        setScenarioError(null);
        try {
            const data = await fetchJeedomScenarios(settings);
            // Sort: Groups first, then names
            data.sort((a, b) => {
                if (a.group === b.group) return a.name.localeCompare(b.name);
                return (a.group || 'Aucun').localeCompare(b.group || 'Aucun');
            });
            setScenarios(data);
        } catch (e: any) {
            console.error("Failed to load scenarios in editor", e);
            setScenarioError(e.message || "Erreur de chargement");
        } finally {
            setIsLoadingScenarios(false);
        }
    };

    const [widget, setWidget] = useState<WidgetConfig>({
        id: '',
        dashboardId: dashboardId,
        name: '',
        type: 'info',
        category: 'other',
        icon: 'activity',
        color: 'bg-jeedom-500',
        size: 'small',
        additionalCommandIds: [],
        actionExecutionMode: 'sequence',
        isFavorite: false
    });

    // Fetch scenarios only when editing a scenario widget and none are loaded yet
    useEffect(() => {
        if (isOpen && settings && widget.type === 'scenario' && scenarios.length === 0) {
            loadScenarios();
        }
    }, [isOpen, settings, widget.type]);

    useEffect(() => {
        setAlarmCodeInput('');
        setAlarmCodeError(null); // Reset plain-text code input on each open
        setMessageError(null);
    }, [isOpen]);

    useEffect(() => {
        if (initialData) {
            // Migration logic for sequenceSteps
            let steps = initialData.sequenceSteps || [];
            if (steps.length === 0 && initialData.actionExecutionMode === 'sequence') {
                // Legacy migration: commandId is step 1, additionalCommandIds are subsequent steps
                if (initialData.commandId) steps.push([initialData.commandId]);
                if (initialData.additionalCommandIds) {
                    initialData.additionalCommandIds.forEach(id => steps.push([id]));
                }
            }
            // Ensure at least one step if empty
            if (steps.length === 0) steps = [['']];

            setWidget({
                ...initialData,
                category: initialData.category || 'other',
                additionalCommandIds: initialData.additionalCommandIds || [],
                sequenceSteps: steps,
                actionExecutionMode: initialData.actionExecutionMode || 'sequence',
                isFavorite: initialData.isFavorite || false
            });
        } else {
            setWidget({
                id: generateId(),
                dashboardId: dashboardId,
                name: '',
                type: 'info',
                category: 'other',
                icon: 'activity',
                color: 'bg-jeedom-500',
                size: 'small',
                additionalCommandIds: [],
                sequenceSteps: [['']], // Start with 1 step, 1 command
                actionExecutionMode: 'sequence',
                isFavorite: false
            });
        }
    }, [initialData, isOpen, dashboardId]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const finalWidget = { ...widget };

        // Alarm: hash the PIN before saving — never store the plain-text code
        if (finalWidget.type === 'alarm') {
            const trimmedCode = alarmCodeInput.trim();
            if (trimmedCode) {
                if (trimmedCode.length < 6) {
                    setAlarmCodeError('Le code de désactivation doit contenir au moins 6 caractères.');
                    return;
                }
                finalWidget.alarmCodeHash = await hashPin(trimmedCode);
            }
            // If alarmCodeInput is empty and a hash already exists, keep it (editing without changing the code)
        }

        // Message: at least one target command; empty rows and duplicates are dropped
        if (finalWidget.type === 'message') {
            const targets = destinatairesValides(finalWidget.messageTargets);
            if (targets.length === 0) {
                setMessageError('Choisissez au moins une commande destinataire.');
                return;
            }
            const volume = finalWidget.messageVolume;
            if (volume !== undefined && !(Number.isInteger(volume) && volume >= 0 && volume <= 100)) {
                setMessageError('Le volume doit être un nombre entier de 0 à 100, ou vide.');
                return;
            }
            finalWidget.messageTargets = targets;
        }

        // Sync commandId with first command of first step for consistency
        // Only sync for 'action' type where sequence mode is used
        if (finalWidget.type === 'action' && finalWidget.actionExecutionMode === 'sequence' && finalWidget.sequenceSteps && finalWidget.sequenceSteps.length > 0) {
            const firstStep = finalWidget.sequenceSteps[0];
            if (firstStep && firstStep.length > 0) {
                finalWidget.commandId = firstStep[0];
            }
        }

        onSave(finalWidget);
        onClose();
    };

    const hasAvailableData = availableEqLogics && availableEqLogics.length > 0;

    // --- SEQUENCE MODE HANDLERS ---
    const handleAddStep = () => {
        setWidget(prev => ({
            ...prev,
            sequenceSteps: [...(prev.sequenceSteps || []), ['']]
        }));
    };

    const handleRemoveStep = (index: number) => {
        setWidget(prev => {
            const newSteps = [...(prev.sequenceSteps || [])];
            newSteps.splice(index, 1);
            return { ...prev, sequenceSteps: newSteps };
        });
    };

    const handleAddCommandToStep = (stepIndex: number) => {
        setWidget(prev => {
            const newSteps = [...(prev.sequenceSteps || [])];
            newSteps[stepIndex] = [...newSteps[stepIndex], ''];
            return { ...prev, sequenceSteps: newSteps };
        });
    };

    const handleRemoveCommandFromStep = (stepIndex: number, cmdIndex: number) => {
        setWidget(prev => {
            const newSteps = [...(prev.sequenceSteps || [])];
            const step = [...newSteps[stepIndex]];
            step.splice(cmdIndex, 1);
            newSteps[stepIndex] = step;

            // If step becomes empty, remove it (unless it's the only one)
            if (step.length === 0 && newSteps.length > 1) {
                newSteps.splice(stepIndex, 1);
            } else if (step.length === 0) {
                newSteps[stepIndex] = ['']; // Keep at least one empty slot
            }

            return { ...prev, sequenceSteps: newSteps };
        });
    };

    const handleUpdateStepCommand = (stepIndex: number, cmdIndex: number, value: string) => {
        setWidget(prev => {
            const newSteps = [...(prev.sequenceSteps || [])];
            const step = [...newSteps[stepIndex]];
            step[cmdIndex] = value;
            newSteps[stepIndex] = step;

            // Sync commandId if it's the first command of first step
            let newCommandId = prev.commandId;
            if (stepIndex === 0 && cmdIndex === 0) {
                newCommandId = value;
            }

            return { ...prev, sequenceSteps: newSteps, commandId: newCommandId };
        });
    };

    // --- BATCH MODE HANDLERS ---
    const handleAddAction = () => {
        setWidget(prev => ({
            ...prev,
            additionalCommandIds: [...(prev.additionalCommandIds || []), '']
        }));
    };

    const handleRemoveAction = (index: number) => {
        setWidget(prev => ({
            ...prev,
            additionalCommandIds: prev.additionalCommandIds?.filter((_, i) => i !== index)
        }));
    };

    const handleUpdateAdditionalAction = (index: number, value: string) => {
        const newIds = [...(widget.additionalCommandIds || [])];
        newIds[index] = value;
        setWidget(prev => ({ ...prev, additionalCommandIds: newIds }));
    };

    // --- MESSAGE TARGET HANDLERS ---
    const handleTypeChange = (type: WidgetConfig['type']) => {
        setWidget(prev => {
            const next: WidgetConfig = { ...prev, type };
            if (type === 'message') {
                if (prev.icon === 'activity') next.icon = 'sound';
                if (prev.size === 'small') next.size = 'medium';
                if (!prev.messageTargets?.length) next.messageTargets = [{ cmdId: '', label: '' }];
            }
            return next;
        });
    };

    const handleAddMessageTarget = () => {
        setWidget(prev => ({ ...prev, messageTargets: [...(prev.messageTargets || []), { cmdId: '', label: '' }] }));
    };

    const handleRemoveMessageTarget = (index: number) => {
        setWidget(prev => ({ ...prev, messageTargets: (prev.messageTargets || []).filter((_, i) => i !== index) }));
    };

    const handleUpdateMessageTarget = (index: number, cmdId: string) => {
        setMessageError(null);
        setWidget(prev => {
            const targets = [...(prev.messageTargets || [])];
            targets[index] = changerCommandeDestinataire(availableEqLogics, targets[index], cmdId);
            return { ...prev, messageTargets: targets };
        });
    };

    const handleUpdateMessageTargetLabel = (index: number, label: string) => {
        setWidget(prev => {
            const targets = [...(prev.messageTargets || [])];
            targets[index] = { ...targets[index], label };
            return { ...prev, messageTargets: targets };
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-dark-bg/60 backdrop-blur-sm">
            <div className="bg-dark-surface w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-2xl border border-border flex flex-col max-h-[95vh] animate-in slide-in-from-bottom duration-300">
                <div className="flex items-center justify-between p-6 border-b border-border">
                    <h2 className="text-xl font-bold text-content-primary">{initialData ? 'Modifier Widget' : 'Nouveau Widget'}</h2>
                    <button onClick={onClose} className="text-content-secondary hover:text-content-primary">
                        <X size={24} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-6 overflow-y-auto custom-scrollbar">

                    {/* Name & Favorites */}
                    <div className="flex gap-4 items-start">
                        <div className="flex-1">
                            <label className="block text-sm font-medium text-content-secondary mb-1">Nom</label>
                            <input
                                type="text"
                                required
                                value={widget.name}
                                onChange={e => setWidget({ ...widget, name: e.target.value })}
                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                placeholder="Ex: Température Salon"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-content-secondary mb-1">Favori</label>
                            <button
                                type="button"
                                onClick={() => setWidget(prev => ({ ...prev, isFavorite: !prev.isFavorite }))}
                                className={`h-[50px] w-[50px] flex items-center justify-center rounded-lg border transition-all ${widget.isFavorite
                                        ? 'bg-yellow-500/10 border-yellow-500 text-yellow-500'
                                        : 'bg-input-bg border-border text-content-secondary hover:bg-dark-card'
                                    }`}
                            >
                                <Star size={24} fill={widget.isFavorite ? "currentColor" : "none"} />
                            </button>
                        </div>
                    </div>

                    {/* Category */}
                    <div>
                        <label className="block text-sm font-medium text-content-secondary mb-2">Catégorie (pour les filtres)</label>
                        <div className="grid grid-cols-4 gap-2">
                            {CATEGORIES.filter(c => c.id !== 'all').map(cat => (
                                <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setWidget({ ...widget, category: cat.id })}
                                    className={`flex flex-col items-center justify-center p-2 rounded-lg border transition-all ${widget.category === cat.id
                                            ? 'bg-jeedom-600/20 border-jeedom-500 text-jeedom-500'
                                            : 'bg-input-bg border-transparent text-content-secondary hover:bg-dark-card'
                                        }`}
                                >
                                    <cat.icon size={18} className="mb-1" />
                                    <span className="text-[10px] font-medium">{cat.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Type & Size */}
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-content-secondary mb-1">Type</label>
                            <select
                                value={widget.type}
                                onChange={e => handleTypeChange(e.target.value as WidgetConfig['type'])}
                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                            >
                                <option value="info">Information</option>
                                <option value="action">Action (Bouton)</option>
                                <option value="toggle">Interrupteur (Toggle)</option>
                                <option value="scenario">Scénario</option>
                                <option value="chart">Graphique (Historique)</option>
                                <option value="camera">Caméra</option>
                                <option value="slider">Curseur (Slider)</option>
                                <option value="thermostat">Thermostat</option>
                                <option value="weather">Météo</option>
                                <option value="alarm">Alarme</option>
                                <option value="shutter">Volet / Portail</option>
                                <option value="variable">Variable de scénario</option>
                                <option value="message">Envoi de message</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-content-secondary mb-1">Taille</label>
                            <select
                                value={widget.size}
                                onChange={e => setWidget({ ...widget, size: e.target.value as any })}
                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                            >
                                <option value="small">Carré (1x1)</option>
                                <option value="medium">Large (2x1)</option>
                                <option value="large">Grand (2x2)</option>
                                <option value="wide">Très Large (3x1)</option>
                            </select>
                        </div>
                    </div>

                    {/* Commands Link */}
                    <div className="space-y-3">
                        {widget.type === 'scenario' ? (
                            <>
                                <div>
                                    <label className="block text-sm font-medium text-content-secondary flex items-center gap-2 mb-2">
                                        <Workflow size={14} className="text-jeedom-500" />
                                        Scénario à lancer
                                        {isLoadingScenarios && <RefreshCw size={12} className="animate-spin ml-2" />}
                                        {!isLoadingScenarios && (
                                            <button
                                                type="button"
                                                onClick={loadScenarios}
                                                className="ml-2 text-xs text-jeedom-500 hover:underline flex items-center gap-1"
                                            >
                                                <RefreshCw size={10} /> Actualiser
                                            </button>
                                        )}
                                        <span className="text-[10px] text-content-secondary ml-auto">
                                            {scenarios.length} trouvés
                                        </span>
                                    </label>
                                    {scenarios.length === 0 && !isLoadingScenarios && scenarioError && (
                                        <div className="mb-2 p-2 bg-orange-500/10 border border-orange-500/20 rounded text-xs text-orange-300">
                                            {scenarioError}
                                        </div>
                                    )}
                                    <select
                                        value={widget.scenarioId || ''}
                                        onChange={(e) => setWidget({ ...widget, scenarioId: e.target.value })}
                                        className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                                        disabled={isLoadingScenarios}
                                    >
                                        <option value="">-- Sélectionner un scénario --</option>
                                        {scenarios.length > 0 ? (
                                            scenarios.map(sc => (
                                                <option key={sc.id} value={sc.id}>
                                                    {sc.group ? `[${sc.group}] ` : ''}{sc.name}
                                                </option>
                                            ))
                                        ) : (
                                            <option value="" disabled>
                                                {isLoadingScenarios ? "Chargement..." : (scenarioError ? `Erreur: ${scenarioError}` : "Aucun scénario trouvé")}
                                            </option>
                                        )}
                                    </select>
                                </div>

                                {/* Tags de scénario */}
                                <div className="mt-4">
                                    <label className="block text-sm font-medium text-content-secondary mb-2">
                                        Tags passés au scénario (optionnel)
                                    </label>
                                    <div className="space-y-2">
                                        {(widget.scenarioTags || []).map((tag, i) => (
                                            <div key={i} className="flex gap-2 items-center">
                                                <input
                                                    type="text"
                                                    value={tag.name}
                                                    onChange={e => {
                                                        const tags = [...(widget.scenarioTags || [])];
                                                        tags[i] = { ...tags[i], name: e.target.value };
                                                        setWidget({ ...widget, scenarioTags: tags });
                                                    }}
                                                    placeholder="nom_tag"
                                                    className="flex-1 bg-input-bg border border-border text-content-primary rounded-lg p-2 text-sm outline-none focus:ring-1 focus:ring-jeedom-500"
                                                />
                                                <span className="text-content-secondary text-sm">=</span>
                                                <input
                                                    type="text"
                                                    value={tag.value}
                                                    onChange={e => {
                                                        const tags = [...(widget.scenarioTags || [])];
                                                        tags[i] = { ...tags[i], value: e.target.value };
                                                        setWidget({ ...widget, scenarioTags: tags });
                                                    }}
                                                    placeholder="valeur"
                                                    className="flex-1 bg-input-bg border border-border text-content-primary rounded-lg p-2 text-sm outline-none focus:ring-1 focus:ring-jeedom-500"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const tags = (widget.scenarioTags || []).filter((_, idx) => idx !== i);
                                                        setWidget({ ...widget, scenarioTags: tags });
                                                    }}
                                                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                        ))}
                                        <button
                                            type="button"
                                            onClick={() => setWidget({ ...widget, scenarioTags: [...(widget.scenarioTags || []), { name: '', value: '' }] })}
                                            className="flex items-center gap-1 text-xs text-jeedom-500 hover:text-jeedom-400 transition-colors mt-1"
                                        >
                                            <Plus size={12} /> Ajouter un tag
                                        </button>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                {/* CONFIGURATION POUR INFO */}
                                {widget.type === 'info' && (
                                    <div className="mt-4">
                                        <label className="block text-sm font-medium text-content-secondary mb-1">
                                            Commande d'information
                                        </label>
                                        <CommandSelector
                                            value={widget.infoId}
                                            onChange={(val) => setWidget({ ...widget, infoId: val })}
                                            availableEqLogics={availableEqLogics}
                                            filterType="info"
                                            placeholder="Sélectionner l'information..."
                                            disabled={!hasAvailableData}
                                        />
                                    </div>
                                )}

                                {/* CONFIGURATION POUR CAMERA */}
                                {widget.type === 'camera' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                URL du flux (Stream MJPEG ou Snapshot)
                                            </label>
                                            <input
                                                type="text"
                                                value={widget.streamUrl || ''}
                                                onChange={e => setWidget({ ...widget, streamUrl: e.target.value })}
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                placeholder="/plugins/camera/core/php/snapshot.php?id=1"
                                            />
                                            <p className="text-[10px] text-content-secondary mt-1">
                                                Une URL commençant par « / » est résolue avec l'URL Jeedom de chaque appareil (local ou externe). La clé API n'est ajoutée que pour les URL servies par Jeedom. Si snapshot, activez le rafraîchissement.
                                            </p>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Rafraîchissement (ms) - 0 pour flux vidéo
                                            </label>
                                            <input
                                                type="number"
                                                value={widget.refreshInterval || 0}
                                                onChange={e => setWidget({ ...widget, refreshInterval: parseInt(e.target.value) || 0 })}
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                placeholder="Ex: 5000 pour 5s"
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION POUR SLIDER */}
                                {widget.type === 'slider' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Info (valeur courante)
                                            </label>
                                            <CommandSelector
                                                value={widget.sliderInfoId}
                                                onChange={(val) => setWidget({ ...widget, sliderInfoId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner la commande info..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Action (envoyer la valeur)
                                            </label>
                                            <CommandSelector
                                                value={widget.sliderActionId}
                                                onChange={(val) => setWidget({ ...widget, sliderActionId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Sélectionner la commande action..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div className="grid grid-cols-3 gap-3">
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">Min</label>
                                                <input
                                                    type="number"
                                                    value={widget.sliderMin ?? 0}
                                                    onChange={e => setWidget({ ...widget, sliderMin: Number(e.target.value) })}
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">Max</label>
                                                <input
                                                    type="number"
                                                    value={widget.sliderMax ?? 100}
                                                    onChange={e => setWidget({ ...widget, sliderMax: Number(e.target.value) })}
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">Pas</label>
                                                <input
                                                    type="number"
                                                    value={widget.sliderStep ?? 1}
                                                    onChange={e => setWidget({ ...widget, sliderStep: Number(e.target.value) })}
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION POUR THERMOSTAT */}
                                {widget.type === 'thermostat' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Température Actuelle (Info)
                                            </label>
                                            <CommandSelector
                                                value={widget.currentTempCmdId}
                                                onChange={(val) => setWidget({ ...widget, currentTempCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner la température..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Consigne (Info)
                                            </label>
                                            <CommandSelector
                                                value={widget.setpointCmdId}
                                                onChange={(val) => setWidget({ ...widget, setpointCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner la consigne..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Action (+)
                                                </label>
                                                <CommandSelector
                                                    value={widget.actionUpCmdId}
                                                    onChange={(val) => setWidget({ ...widget, actionUpCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="action"
                                                    placeholder="Monter"
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Action (-)
                                                </label>
                                                <CommandSelector
                                                    value={widget.actionDownCmdId}
                                                    onChange={(val) => setWidget({ ...widget, actionDownCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="action"
                                                    placeholder="Descendre"
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                État (Chauffe/Clim/Arrêt) - Optionnel
                                            </label>
                                            <CommandSelector
                                                value={widget.stateCmdId}
                                                onChange={(val) => setWidget({ ...widget, stateCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner l'état..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Mode actuel (Info) - Optionnel
                                            </label>
                                            <CommandSelector
                                                value={widget.modeInfoCmdId}
                                                onChange={(val) => setWidget({ ...widget, modeInfoCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner le mode..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Action Mode Absent
                                                </label>
                                                <CommandSelector
                                                    value={widget.awayModeCmdId}
                                                    onChange={(val) => setWidget({ ...widget, awayModeCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="action"
                                                    placeholder="Mode absent..."
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Action Mode Éco
                                                </label>
                                                <CommandSelector
                                                    value={widget.ecoModeCmdId}
                                                    onChange={(val) => setWidget({ ...widget, ecoModeCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="action"
                                                    placeholder="Mode éco..."
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION POUR METEO */}
                                {widget.type === 'weather' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Température (Info)
                                            </label>
                                            <CommandSelector
                                                value={widget.tempCmdId}
                                                onChange={(val) => setWidget({ ...widget, tempCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner la température..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Condition Météo (Info Texte ou Numérique)
                                            </label>
                                            <CommandSelector
                                                value={widget.conditionCmdId}
                                                onChange={(val) => setWidget({ ...widget, conditionCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner la condition..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Min (Info)
                                                </label>
                                                <CommandSelector
                                                    value={widget.minCmdId}
                                                    onChange={(val) => setWidget({ ...widget, minCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="info"
                                                    placeholder="Temp. Min"
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Max (Info)
                                                </label>
                                                <CommandSelector
                                                    value={widget.maxCmdId}
                                                    onChange={(val) => setWidget({ ...widget, maxCmdId: val })}
                                                    availableEqLogics={availableEqLogics}
                                                    filterType="info"
                                                    placeholder="Temp. Max"
                                                    disabled={!hasAvailableData}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION POUR ALARME */}
                                {widget.type === 'alarm' && (
                                    <div className="mt-4 space-y-4">
                                        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                                            <ShieldAlert size={16} className="text-red-400 shrink-0" />
                                            <p className="text-xs text-red-300">
                                                Le widget devient rouge lorsque l'alarme est armée. Le code de désactivation est haché (PBKDF2-SHA-256 salé) — jamais stocké en clair. C'est un verrou d'interface : il ne remplace pas la sécurité de votre alarme côté Jeedom.
                                            </p>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Activer (Action)
                                            </label>
                                            <CommandSelector
                                                value={widget.alarmActivateCmdId}
                                                onChange={(val) => setWidget({ ...widget, alarmActivateCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Commande pour armer..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Désactiver (Action)
                                            </label>
                                            <CommandSelector
                                                value={widget.alarmDeactivateCmdId}
                                                onChange={(val) => setWidget({ ...widget, alarmDeactivateCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Commande pour désarmer..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                État de l'alarme (Info) — Optionnel
                                            </label>
                                            <CommandSelector
                                                value={widget.alarmStateId}
                                                onChange={(val) => setWidget({ ...widget, alarmStateId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Commande info pour l'état..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        {widget.alarmStateId && (
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Valeur = Armée
                                                    <span className="ml-2 text-[10px] font-normal opacity-70">(défaut: 1)</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    value={widget.alarmArmedValue ?? '1'}
                                                    onChange={e => setWidget({ ...widget, alarmArmedValue: e.target.value })}
                                                    placeholder="1"
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none text-sm"
                                                />
                                                <p className="text-[10px] text-content-secondary mt-1">
                                                    Valeur retournée par la commande Info quand l'alarme est armée (ex: 1, "armé", "total"…)
                                                </p>
                                            </div>
                                        )}

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Code de désactivation
                                                {widget.alarmCodeHash && !alarmCodeInput && (
                                                    <span className="ml-2 text-[10px] text-green-400 font-normal">Code configuré ✓ — laisser vide pour conserver</span>
                                                )}
                                            </label>
                                            <input
                                                type="password"
                                                inputMode="numeric"
                                                value={alarmCodeInput}
                                                onChange={e => { setAlarmCodeInput(e.target.value); setAlarmCodeError(null); }}
                                                placeholder={widget.alarmCodeHash ? '••••••  (inchangé)' : 'Min. 6 caractères...'}
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                                autoComplete="new-password"
                                            />
                                            {alarmCodeError && (
                                                <p className="text-xs text-red-400 mt-1">{alarmCodeError}</p>
                                            )}
                                            <p className="text-[10px] text-content-secondary mt-1">
                                                Ce code (min. 6 caractères) sera demandé pour désactiver l'alarme. Haché via PBKDF2-SHA-256, jamais visible en clair.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION POUR VOLET / PORTAIL */}
                                {widget.type === 'shutter' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Ouvrir / Monter <span className="text-red-400">*</span>
                                            </label>
                                            <CommandSelector
                                                value={widget.shutterOpenCmdId}
                                                onChange={(val) => setWidget({ ...widget, shutterOpenCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Commande pour monter..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Fermer / Descendre <span className="text-red-400">*</span>
                                            </label>
                                            <CommandSelector
                                                value={widget.shutterCloseCmdId}
                                                onChange={(val) => setWidget({ ...widget, shutterCloseCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Commande pour descendre..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Stop
                                                <span className="ml-2 text-[10px] font-normal opacity-70">— Optionnel</span>
                                            </label>
                                            <CommandSelector
                                                value={widget.shutterStopCmdId}
                                                onChange={(val) => setWidget({ ...widget, shutterStopCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Commande pour stopper..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Position actuelle (Info)
                                                <span className="ml-2 text-[10px] font-normal opacity-70">— Optionnel, 0-100</span>
                                            </label>
                                            <CommandSelector
                                                value={widget.shutterPositionInfoId}
                                                onChange={(val) => setWidget({ ...widget, shutterPositionInfoId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Info pour lire la position..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Définir la position (Action slider)
                                                <span className="ml-2 text-[10px] font-normal opacity-70">— Optionnel, affiche un curseur</span>
                                            </label>
                                            <CommandSelector
                                                value={widget.shutterPositionCmdId}
                                                onChange={(val) => setWidget({ ...widget, shutterPositionCmdId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="action"
                                                placeholder="Action pour positionner..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* SEQUENCE D'ACTIONS (Seulement pour type Action) */}
                                {widget.type === 'action' && (
                                    <div className="mt-4 space-y-4 border-l-2 border-border pl-3">

                                        {/* Mode Selection: Cycle vs Batch */}
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-2">Mode d'exécution des actions</label>
                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setWidget({ ...widget, actionExecutionMode: 'sequence' })}
                                                    className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 transition-all ${widget.actionExecutionMode !== 'batch'
                                                            ? 'bg-jeedom-600/20 border-jeedom-500 text-jeedom-500'
                                                            : 'bg-input-bg border-transparent text-content-secondary hover:bg-dark-card'
                                                        }`}
                                                >
                                                    <RotateCw size={14} />
                                                    Cycle (Étapes)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setWidget({ ...widget, actionExecutionMode: 'batch' })}
                                                    className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 transition-all ${widget.actionExecutionMode === 'batch'
                                                            ? 'bg-jeedom-600/20 border-jeedom-500 text-jeedom-500'
                                                            : 'bg-input-bg border-transparent text-content-secondary hover:bg-dark-card'
                                                        }`}
                                                >
                                                    <Layers size={14} />
                                                    Tout exécuter
                                                </button>
                                            </div>
                                            <p className="text-[10px] text-content-secondary mt-1.5">
                                                {widget.actionExecutionMode === 'batch'
                                                    ? "Toutes les actions listées ci-dessous seront lancées en même temps au clic."
                                                    : "Chaque clic exécutera l'étape suivante (boucle). Une étape peut contenir plusieurs actions."}
                                            </p>
                                        </div>

                                        {/* EDITOR FOR SEQUENCE MODE */}
                                        {widget.actionExecutionMode !== 'batch' && (
                                            <div className="space-y-6">
                                                {widget.sequenceSteps?.map((step, stepIndex) => (
                                                    <div key={stepIndex} className="bg-dark-card/50 p-3 rounded-lg border border-border/50">
                                                        <div className="flex items-center justify-between mb-2">
                                                            <span className="text-xs font-bold text-jeedom-500 uppercase tracking-wider">
                                                                Étape {stepIndex + 1}
                                                            </span>
                                                            <div className="flex gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleAddCommandToStep(stepIndex)}
                                                                    className="text-[10px] bg-jeedom-600/20 text-jeedom-500 px-2 py-1 rounded hover:bg-jeedom-600/30"
                                                                >
                                                                    + Action
                                                                </button>
                                                                {widget.sequenceSteps && widget.sequenceSteps.length > 1 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleRemoveStep(stepIndex)}
                                                                        className="text-red-400 hover:text-red-500"
                                                                    >
                                                                        <Trash2 size={14} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div className="space-y-2">
                                                            {step.map((cmdId, cmdIndex) => (
                                                                <div key={cmdIndex} className="flex gap-2 items-center">
                                                                    <div className="flex-1">
                                                                        <CommandSelector
                                                                            value={cmdId}
                                                                            onChange={(val) => handleUpdateStepCommand(stepIndex, cmdIndex, val)}
                                                                            availableEqLogics={availableEqLogics}
                                                                            filterType="action"
                                                                            placeholder={`Action ${cmdIndex + 1}`}
                                                                            disabled={!hasAvailableData}
                                                                        />
                                                                    </div>
                                                                    {step.length > 1 && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleRemoveCommandFromStep(stepIndex, cmdIndex)}
                                                                            className="text-content-secondary hover:text-red-400 p-1"
                                                                        >
                                                                            <X size={14} />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}

                                                <button
                                                    type="button"
                                                    onClick={handleAddStep}
                                                    className="w-full py-2 border border-dashed border-border rounded-lg text-xs text-content-secondary hover:text-jeedom-500 hover:border-jeedom-500 transition-colors flex items-center justify-center gap-2"
                                                >
                                                    <Plus size={14} />
                                                    Ajouter une étape au cycle
                                                </button>
                                            </div>
                                        )}

                                        {/* EDITOR FOR BATCH MODE (Legacy) */}
                                        {widget.actionExecutionMode === 'batch' && (
                                            <div className="space-y-3">
                                                <label className="block text-sm font-medium text-content-secondary flex items-center gap-2">
                                                    Actions à exécuter
                                                </label>

                                                {/* Main Command (Always first in batch) */}
                                                <div className="flex gap-2 items-start">
                                                    <div className="flex-1">
                                                        <CommandSelector
                                                            value={widget.commandId}
                                                            onChange={(val) => setWidget({ ...widget, commandId: val })}
                                                            availableEqLogics={availableEqLogics}
                                                            filterType="action"
                                                            placeholder="Action Principale"
                                                            disabled={!hasAvailableData}
                                                        />
                                                    </div>
                                                </div>

                                                {widget.additionalCommandIds?.map((cmdId, index) => (
                                                    <div key={index} className="flex gap-2 animate-in fade-in slide-in-from-left-2 items-start">
                                                        <div className="flex-1">
                                                            <CommandSelector
                                                                value={cmdId}
                                                                onChange={(val) => handleUpdateAdditionalAction(index, val)}
                                                                availableEqLogics={availableEqLogics}
                                                                filterType="action"
                                                                placeholder={`Action supplémentaire ${index + 1}`}
                                                                disabled={!hasAvailableData}
                                                            />
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveAction(index)}
                                                            className="p-3 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors border border-transparent hover:border-red-500/20"
                                                        >
                                                            <Trash2 size={18} />
                                                        </button>
                                                    </div>
                                                ))}

                                                <button
                                                    type="button"
                                                    onClick={handleAddAction}
                                                    className="text-sm text-jeedom-500 hover:text-jeedom-400 font-medium flex items-center gap-1 mt-2"
                                                >
                                                    <Plus size={16} />
                                                    Ajouter une action
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* CONFIGURATION SPECIFIQUE POUR TOGGLE (Simple Action) */}
                                {widget.type === 'toggle' && (
                                    <div className="mt-4">
                                        <label className="block text-sm font-medium text-content-secondary mb-1">
                                            Commande d'action
                                        </label>
                                        <CommandSelector
                                            value={widget.commandId}
                                            onChange={(val) => setWidget({ ...widget, commandId: val })}
                                            availableEqLogics={availableEqLogics}
                                            filterType="action"
                                            placeholder="Sélectionner l'action (On/Off/Toggle)..."
                                            disabled={!hasAvailableData}
                                        />
                                    </div>
                                )}

                                {/* CONFIGURATION SPECIFIQUE POUR CHART */}
                                {widget.type === 'chart' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Commande Historisée (Info)
                                            </label>
                                            <CommandSelector
                                                value={widget.commandId}
                                                onChange={(val) => setWidget({ ...widget, commandId: val })}
                                                availableEqLogics={availableEqLogics}
                                                filterType="info"
                                                placeholder="Sélectionner l'info historisée..."
                                                disabled={!hasAvailableData}
                                            />
                                        </div>

                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Type de graphique
                                                </label>
                                                <select
                                                    value={widget.chartType || 'line'}
                                                    onChange={e => setWidget({ ...widget, chartType: e.target.value as any })}
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                                                >
                                                    <option value="line">Ligne (Courbe)</option>
                                                    <option value="bar">Barres (Histogramme)</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-sm font-medium text-content-secondary mb-1">
                                                    Agrégation des données
                                                </label>
                                                <select
                                                    value={widget.chartAggregation || 'none'}
                                                    onChange={e => setWidget({ ...widget, chartAggregation: e.target.value as any })}
                                                    className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                                                >
                                                    <option value="none">Aucune (Données brutes)</option>
                                                    <option value="daily_avg">Moyenne par jour</option>
                                                    <option value="daily_max">Maximum par jour</option>
                                                    <option value="daily_sum">Somme par jour</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Période d'historique
                                            </label>
                                            <select
                                                value={widget.historyPeriod || '24h'}
                                                onChange={e => setWidget({ ...widget, historyPeriod: e.target.value as any })}
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                                            >
                                                <option value="24h">Dernières 24 heures</option>
                                                <option value="7d">7 derniers jours</option>
                                                <option value="30d">30 derniers jours</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {/* Retour d'état pour Toggle ET Action (pour gérer l'icône dynamique) */}
                                {(widget.type === 'toggle' || widget.type === 'action') && (
                                    <div className="mt-2">
                                        <label className="block text-sm font-medium text-content-secondary mb-1">
                                            Info d'état (Retour)
                                            {widget.type === 'action' && <span className="ml-2 text-[10px] text-content-secondary opacity-70 font-normal">(Requis pour changer l'icône ON/OFF)</span>}
                                        </label>
                                        <CommandSelector
                                            value={widget.infoId}
                                            onChange={(val) => setWidget({ ...widget, infoId: val })}
                                            availableEqLogics={availableEqLogics}
                                            filterType="info"
                                            placeholder="-- Sélectionner l'état --"
                                            disabled={!hasAvailableData}
                                        />
                                    </div>
                                )}

                                {/* Information SECONDAIRE pour les tuiles LARGE (Action/Toggle) */}
                                {widget.size === 'large' && (widget.type === 'toggle' || widget.type === 'action') && (
                                    <div className="mt-4 pt-4 border-t border-dashed border-border">
                                        <label className="block text-sm font-medium text-content-secondary mb-1">
                                            Information à afficher (Secondaire)
                                            <span className="ml-2 text-[10px] bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded">Mode Large</span>
                                        </label>
                                        <p className="text-xs text-content-secondary mb-2">
                                            Permet d'afficher une valeur (ex: température, conso) tout en gardant l'action au clic.
                                        </p>
                                        <CommandSelector
                                            value={widget.displayInfoId}
                                            onChange={(val) => setWidget({ ...widget, displayInfoId: val })}
                                            availableEqLogics={availableEqLogics}
                                            filterType="info"
                                            placeholder="-- Sélectionner une info --"
                                            disabled={!hasAvailableData}
                                        />
                                    </div>
                                )}

                                {/* CONFIGURATION VARIABLE DE SCÉNARIO */}
                                {widget.type === 'variable' && (
                                    <div className="mt-4 space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Nom de la variable <span className="text-red-400">*</span>
                                            </label>
                                            <p className="text-xs text-content-secondary mb-2">
                                                Entrez le nom sans les <code className="bg-dark-card px-1 rounded">#</code>. Ex&nbsp;: <code className="bg-dark-card px-1 rounded">maVariable</code>
                                            </p>
                                            <input
                                                type="text"
                                                value={widget.variableName ?? ''}
                                                onChange={e => setWidget({ ...widget, variableName: e.target.value })}
                                                placeholder="ex: compteurArrosage"
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none focus:ring-2 focus:ring-jeedom-500 font-mono text-sm"
                                            />
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <span className="text-sm font-medium text-content-secondary">Permettre la modification</span>
                                                <p className="text-xs text-content-secondary">Affiche un champ pour écrire une nouvelle valeur</p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setWidget({ ...widget, variableAllowEdit: !widget.variableAllowEdit })}
                                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${widget.variableAllowEdit ? 'bg-jeedom-500' : 'bg-border'}`}
                                            >
                                                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${widget.variableAllowEdit ? 'translate-x-6' : 'translate-x-1'}`} />
                                            </button>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Intervalle de rafraîchissement
                                            </label>
                                            <select
                                                value={widget.variablePollInterval ?? 60}
                                                onChange={e => setWidget({ ...widget, variablePollInterval: Number(e.target.value) })}
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 outline-none"
                                            >
                                                <option value={30}>30 secondes</option>
                                                <option value={60}>1 minute</option>
                                                <option value={300}>5 minutes</option>
                                                <option value={600}>10 minutes</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {/* CONFIGURATION ENVOI DE MESSAGE (« Dire » d'Annonces Cast ou autre commande message) */}
                                {widget.type === 'message' && (
                                    <div className="mt-4 space-y-4">
                                        <div className="flex items-start gap-2 p-3 bg-jeedom-500/10 border border-jeedom-500/20 rounded-lg">
                                            <Megaphone size={16} className="text-jeedom-500 shrink-0 mt-0.5" />
                                            <p className="text-xs text-content-secondary">
                                                Le texte écrit sur le widget est envoyé à une commande action de sous-type message. Avec la commande « Dire » d'un équipement Annonces Cast, l'enceinte prononce le message.
                                                Pendant les heures calmes, Annonces Cast baisse le volume ou se tait selon son réglage, sauf pour un message urgent.
                                            </p>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Destinataires <span className="text-red-400">*</span>
                                            </label>
                                            <p className="text-xs text-content-secondary mb-2">
                                                Une commande par destinataire. S'il y en a plusieurs, des pastilles permettent de choisir sur le widget ; le premier est choisi par défaut.
                                            </p>
                                            {hasAvailableData && messageEqLogics.length === 0 && (
                                                <div className="mb-2 p-2 bg-orange-500/10 border border-orange-500/20 rounded text-xs text-orange-300">
                                                    Aucune commande message trouvée. L'équipement (par exemple Annonces Cast) doit être actif, visible et rattaché à un objet visible dans Jeedom ; actualisez ensuite les données d'EasyDash.
                                                </div>
                                            )}
                                            <div className="space-y-3">
                                                {(widget.messageTargets || []).map((target, index) => (
                                                    <div key={index} className="bg-dark-card/50 p-3 rounded-lg border border-border/50 space-y-2">
                                                        <div className="flex gap-2 items-center">
                                                            <div className="flex-1 min-w-0">
                                                                <CommandSelector
                                                                    value={target.cmdId || undefined}
                                                                    onChange={(val) => handleUpdateMessageTarget(index, val)}
                                                                    availableEqLogics={messageEqLogics}
                                                                    filterType="action"
                                                                    placeholder="Commande « Dire »…"
                                                                    disabled={!hasAvailableData}
                                                                />
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveMessageTarget(index)}
                                                                className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                                                title="Retirer ce destinataire"
                                                                aria-label="Retirer ce destinataire"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>
                                                        </div>
                                                        <input
                                                            type="text"
                                                            value={target.label}
                                                            onChange={e => handleUpdateMessageTargetLabel(index, e.target.value)}
                                                            placeholder="Nom affiché sur le widget (ex : Louis)"
                                                            maxLength={30}
                                                            className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-2 text-sm outline-none focus:ring-1 focus:ring-jeedom-500"
                                                        />
                                                    </div>
                                                ))}
                                                <button
                                                    type="button"
                                                    onClick={handleAddMessageTarget}
                                                    className="flex items-center gap-1 text-xs text-jeedom-500 hover:text-jeedom-400 transition-colors"
                                                >
                                                    <Plus size={12} /> Ajouter un destinataire
                                                </button>
                                            </div>
                                            {messageError && (
                                                <p ref={messageErrorRef} role="alert" className="text-xs text-red-400 mt-2">{messageError}</p>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between">
                                            <div>
                                                <span className="text-sm font-medium text-content-secondary">Bouton « Urgent »</span>
                                                <p className="text-xs text-content-secondary">Un message urgent passe outre les heures calmes d'Annonces Cast</p>
                                            </div>
                                            <button
                                                type="button"
                                                aria-pressed={widget.messageAllowUrgent !== false}
                                                onClick={() => setWidget({ ...widget, messageAllowUrgent: widget.messageAllowUrgent === false })}
                                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${widget.messageAllowUrgent !== false ? 'bg-jeedom-500' : 'bg-border'}`}
                                            >
                                                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${widget.messageAllowUrgent !== false ? 'translate-x-6' : 'translate-x-1'}`} />
                                            </button>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-content-secondary mb-1">
                                                Volume des messages
                                                <span className="ml-2 text-[10px] font-normal opacity-70">— Optionnel, 0 à 100</span>
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                max={100}
                                                step={1}
                                                inputMode="numeric"
                                                value={widget.messageVolume ?? ''}
                                                onChange={e => {
                                                    setMessageError(null);
                                                    const raw = e.target.value.trim();
                                                    setWidget({ ...widget, messageVolume: raw === '' || !Number.isFinite(Number(raw)) ? undefined : Number(raw) });
                                                }}
                                                placeholder="Volume habituel de l'enceinte"
                                                className="w-full bg-input-bg border border-border text-content-primary rounded-lg p-3 focus:ring-2 focus:ring-jeedom-500 outline-none"
                                            />
                                            <p className="text-[10px] text-content-secondary mt-1">
                                                Pour Annonces Cast uniquement. Vide : volume réglé dans le plugin. Les heures calmes s'appliquent quand même, sauf message urgent.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* TEMPS DEPUIS LA DERNIÈRE MISE À JOUR */}
                                {(widget.type === 'info' || widget.type === 'action' || widget.type === 'toggle' || widget.type === 'slider') && (
                                    <div className="mt-4 pt-4 border-t border-dashed border-border flex items-center justify-between">
                                        <div>
                                            <span className="text-sm font-medium text-content-secondary">Afficher le temps écoulé</span>
                                            <p className="text-xs text-content-secondary">Ex : "il y a 5 min" sous le nom du widget</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setWidget({ ...widget, showElapsedTime: !widget.showElapsedTime })}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${widget.showElapsedTime ? 'bg-jeedom-500' : 'bg-border'}`}
                                        >
                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${widget.showElapsedTime ? 'translate-x-6' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Colors */}
                    <div>
                        <label className="block text-sm font-medium text-content-secondary mb-2">Couleur de fond (Actif)</label>
                        <div className="flex flex-wrap gap-2 mb-4">
                            {COLORS.map(c => (
                                <button
                                    key={c.value}
                                    type="button"
                                    onClick={() => setWidget({ ...widget, color: c.value })}
                                    className={`w-8 h-8 rounded-full ${c.value} ring-2 ring-offset-2 ring-offset-dark-surface transition-all ${widget.color === c.value ? 'ring-content-primary scale-110' : 'ring-transparent opacity-70 hover:opacity-100'}`}
                                />
                            ))}
                        </div>

                        <label className="block text-sm font-medium text-content-secondary mb-2">Couleur de la bordure</label>
                        <div className="flex flex-wrap gap-2">
                            {/* Default/None option */}
                            <button
                                type="button"
                                onClick={() => setWidget({ ...widget, borderColor: undefined })}
                                className={`w-8 h-8 rounded-full bg-transparent border-2 border-dashed border-gray-500 ring-2 ring-offset-2 ring-offset-dark-surface transition-all ${!widget.borderColor ? 'ring-content-primary scale-110' : 'ring-transparent opacity-70 hover:opacity-100'}`}
                                title="Aucune bordure (Par défaut)"
                            />
                            {COLORS.map(c => {
                                const borderClass = c.value.replace('bg-', 'border-');
                                return (
                                    <button
                                        key={`border-${c.value}`}
                                        type="button"
                                        onClick={() => setWidget({ ...widget, borderColor: borderClass })}
                                        className={`w-8 h-8 rounded-full border-2 ${borderClass} ring-2 ring-offset-2 ring-offset-dark-surface transition-all ${widget.borderColor === borderClass ? 'ring-content-primary scale-110' : 'ring-transparent opacity-70 hover:opacity-100'}`}
                                    />
                                );
                            })}
                        </div>
                    </div>

                    {/* Icon */}
                    <div>
                        <label className="block text-sm font-medium text-content-secondary mb-2">Icone</label>
                        <IconSelector
                            selectedIcon={widget.icon}
                            onSelect={(icon) => setWidget({ ...widget, icon })}
                        />
                    </div>

                </form>

                <div className="p-6 border-t border-border">
                    <button
                        onClick={handleSubmit}
                        className="w-full bg-jeedom-600 hover:bg-jeedom-500 text-white py-3 px-4 rounded-xl font-medium flex items-center justify-center gap-2"
                    >
                        <Check size={20} />
                        Valider
                    </button>
                </div>
            </div>
        </div>
    );
};

export default WidgetEditorModal;