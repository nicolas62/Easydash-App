import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Loader2, Send } from 'lucide-react';
import { WidgetConfig, AppSettings } from '../../types';
import { ICONS } from '../../constants';
import { executeJeedomMessage } from '../../services/jeedomService';
import { readJSON, writeJSON } from '../../utils/storage';
import {
    LONGUEUR_MAX_MESSAGE,
    accepteOptionsAnnonce,
    cleDestinataireMemorise,
    destinataireChoisi,
    destinatairesValides,
    erreurTexteMessage,
    messageErreurJeedom,
    titrePourCible,
} from '../../utils/annonce';

interface MessageWidgetProps {
    widget: WidgetConfig;
    settings: AppSettings;
    isEditMode: boolean;
    isColorized: boolean;
}

type Retour = { type: 'ok' | 'erreur'; texte: string };

/** Durée d'affichage de « Envoyé à … » ; une erreur reste affichée jusqu'à la prochaine saisie. */
const DUREE_RETOUR_MS = 4000;

const AUCUN_DESTINATAIRE = 'Aucun destinataire : modifiez le widget.';

/**
 * Envoi d'un message à une commande action/message de Jeedom, typiquement « Dire » d'Annonces Cast :
 * choix du destinataire (pastilles), saisie, case « Urgent », envoi par le bouton ou la touche Entrée.
 */
const MessageWidget: React.FC<MessageWidgetProps> = ({ widget, settings, isEditMode, isColorized }) => {
    const cibles = useMemo(() => destinatairesValides(widget.messageTargets), [widget.messageTargets]);
    const cleMemoire = cleDestinataireMemorise(widget.id);

    const [cibleId, setCibleId] = useState<string | null>(() => readJSON<string | null>(cleMemoire, null));
    const [texte, setTexte] = useState('');
    const [urgent, setUrgent] = useState(false);
    const [envoi, setEnvoi] = useState(false);
    const [retour, setRetour] = useState<Retour | null>(null);
    const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
    const enCours = useRef(false);

    useEffect(() => () => {
        if (minuterie.current) clearTimeout(minuterie.current);
    }, []);

    const cible = destinataireChoisi(cibles, cibleId);
    const petit = widget.size === 'small';
    const grand = widget.size === 'large';
    const afficherUrgent = !petit && widget.messageAllowUrgent !== false && accepteOptionsAnnonce(cible);
    const inactif = isEditMode || envoi || !cible;
    const saisieInactive = isEditMode || !cible; // pas pendant l'envoi : le champ garde le focus (et le clavier du téléphone)

    const Icon = ICONS[widget.icon] || ICONS['sound'] || ICONS['help-circle'];
    const textColor = isColorized ? 'text-white' : 'text-content-primary';
    const subTextColor = isColorized ? 'text-white/70' : 'text-content-secondary';

    const montrerRetour = (nouveau: Retour | null) => {
        if (minuterie.current) clearTimeout(minuterie.current);
        minuterie.current = null;
        setRetour(nouveau);
        if (nouveau?.type === 'ok') {
            minuterie.current = setTimeout(() => setRetour(null), DUREE_RETOUR_MS);
        }
    };

    const choisir = (cmdId: string) => {
        setCibleId(cmdId);
        writeJSON(cleMemoire, cmdId);
        if (retour) montrerRetour(null);
    };

    const envoyer = async () => {
        if (isEditMode || enCours.current) return;
        if (!cible) {
            montrerRetour({ type: 'erreur', texte: AUCUN_DESTINATAIRE });
            return;
        }
        const erreur = erreurTexteMessage(texte);
        if (erreur) {
            montrerRetour({ type: 'erreur', texte: erreur });
            return;
        }
        enCours.current = true;
        setEnvoi(true);
        montrerRetour(null);
        try {
            await executeJeedomMessage(settings, cible.cmdId, texte.trim(), titrePourCible(cible, urgent, widget.messageVolume));
            setTexte('');
            setUrgent(false); // « Urgent » vaut pour un seul message : il ne doit pas réveiller la maison au suivant
            montrerRetour({ type: 'ok', texte: `Envoyé à ${cible.label}` });
        } catch (e) {
            console.error('Envoi du message impossible :', e);
            montrerRetour({ type: 'erreur', texte: messageErreurJeedom(e) });
        } finally {
            enCours.current = false;
            setEnvoi(false);
        }
    };

    const auClavier = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        if (grand && e.shiftKey) return; // Maj+Entrée : retour à la ligne dans la grande zone de saisie
        e.preventDefault();
        void envoyer();
    };

    const surSaisie = (valeur: string) => {
        setTexte(valeur);
        if (retour?.type === 'erreur') montrerRetour(null);
    };

    const champClasses = `w-full min-w-0 rounded-lg px-2.5 py-1.5 text-sm border select-text cursor-text focus:outline-none focus:ring-2 focus:ring-jeedom-500 disabled:opacity-60 disabled:cursor-not-allowed ${textColor} ${isColorized
        ? 'bg-black/20 border-white/25 placeholder:text-white/50'
        : 'bg-input-bg border-border placeholder:text-content-secondary/60'}`;

    const pastilleClasses = (choisie: boolean) => `shrink-0 max-w-[10rem] truncate px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${choisie
        ? (isColorized ? 'bg-white text-gray-900 border-white' : 'bg-jeedom-500 text-white border-jeedom-500')
        : (isColorized ? 'bg-white/10 text-white/80 border-white/25 hover:bg-white/20' : 'bg-dark-surface text-content-secondary border-border hover:border-jeedom-500')}`;

    const indexCible = cible ? cibles.findIndex(c => c.cmdId === cible.cmdId) : -1;
    const suivante = cibles.length > 1 ? cibles[(indexCible + 1) % cibles.length] : null;
    const aide = !cible ? 'Modifiez le widget.' : null;
    const placeholder = !cible ? 'Aucun destinataire' : (petit ? 'Message…' : `Message pour ${cible.label}…`);

    return (
        <>
            {/* Background watermark icon */}
            <div className={`absolute inset-0 flex items-center justify-center overflow-hidden z-0 pointer-events-none ${isColorized ? 'text-white' : 'text-jeedom-500'}`}>
                {Icon && (
                    <Icon
                        size={petit ? 80 : grand ? 160 : 120}
                        strokeWidth={1}
                        className="opacity-10 transform -rotate-12"
                    />
                )}
            </div>

            <div className="relative z-10 flex flex-col h-full w-full p-2.5 gap-1.5 cursor-default" onClick={e => e.stopPropagation()}>
                {/* Nom du widget, et le destinataire quand il est seul */}
                <div className="flex items-baseline gap-1.5 min-w-0">
                    <h3 className={`text-xs font-semibold truncate ${textColor}`}>{widget.name}</h3>
                    {cibles.length === 1 && cible && (
                        <span className={`text-[10px] truncate ${subTextColor}`}>→ {cible.label}</span>
                    )}
                </div>

                {/* Choix du destinataire : pastilles, ou un bouton qui passe au suivant sur un petit widget */}
                {cibles.length > 1 && !petit && (
                    <div
                        role="radiogroup"
                        aria-label="Destinataire"
                        className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                        {cibles.map(c => (
                            <button
                                key={c.cmdId}
                                type="button"
                                role="radio"
                                aria-checked={c.cmdId === cible?.cmdId}
                                onClick={() => choisir(c.cmdId)}
                                disabled={isEditMode || envoi}
                                className={pastilleClasses(c.cmdId === cible?.cmdId)}
                                title={c.label}
                            >
                                {c.label}
                            </button>
                        ))}
                    </div>
                )}
                {cibles.length > 1 && petit && cible && suivante && (
                    <button
                        type="button"
                        onClick={() => choisir(suivante.cmdId)}
                        disabled={isEditMode || envoi}
                        className={`self-start ${pastilleClasses(true)}`}
                        title={`Destinataire : ${cible.label} (toucher pour passer à ${suivante.label})`}
                    >
                        → {cible.label}
                    </button>
                )}

                {/* Saisie */}
                {grand ? (
                    <textarea
                        value={texte}
                        onChange={e => surSaisie(e.target.value)}
                        onKeyDown={auClavier}
                        maxLength={LONGUEUR_MAX_MESSAGE}
                        disabled={saisieInactive}
                        readOnly={envoi}
                        placeholder={placeholder}
                        aria-label={cible ? `Message pour ${cible.label}` : 'Message'}
                        className={`${champClasses} flex-1 min-h-0 resize-none`}
                    />
                ) : (
                    <input
                        type="text"
                        value={texte}
                        onChange={e => surSaisie(e.target.value)}
                        onKeyDown={auClavier}
                        maxLength={LONGUEUR_MAX_MESSAGE}
                        disabled={saisieInactive}
                        readOnly={envoi}
                        placeholder={placeholder}
                        aria-label={cible ? `Message pour ${cible.label}` : 'Message'}
                        enterKeyHint="send"
                        className={champClasses}
                    />
                )}

                {/* Urgent, retour de l'envoi et bouton Envoyer */}
                <div className={`flex items-center gap-1.5 min-w-0 ${grand ? '' : 'mt-auto'}`}>
                    {afficherUrgent && (
                        <button
                            type="button"
                            aria-pressed={urgent}
                            onClick={() => setUrgent(u => !u)}
                            disabled={isEditMode || envoi}
                            className={`shrink-0 flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${urgent
                                ? (isColorized ? 'bg-white text-orange-600 border-white' : 'bg-orange-500 text-white border-orange-500') // visible aussi sur une carte orange
                                : (isColorized ? 'bg-white/10 text-white/80 border-white/25 hover:bg-white/20' : 'bg-dark-surface text-content-secondary border-border hover:border-orange-500')}`}
                            title="Urgent : passe outre les heures calmes d'Annonces Cast"
                        >
                            <AlertTriangle size={11} />
                            Urgent
                        </button>
                    )}
                    <span
                        role="status"
                        aria-live="polite"
                        title={retour?.texte ?? aide ?? undefined}
                        className={`flex-1 min-w-0 flex items-center gap-1 text-[11px] leading-tight ${retour?.type === 'erreur'
                            ? (isColorized ? 'text-white font-semibold' : 'text-red-400')
                            : retour?.type === 'ok'
                                ? (isColorized ? 'text-white' : 'text-green-400')
                                : subTextColor}`}
                    >
                        {retour?.type === 'erreur' && <AlertTriangle size={11} className="shrink-0" />}
                        {retour?.type === 'ok' && <Check size={11} className="shrink-0" />}
                        <span className="truncate">{retour?.texte ?? aide ?? ''}</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => void envoyer()}
                        disabled={inactif}
                        className={`shrink-0 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${isColorized
                            ? 'bg-white/20 hover:bg-white/30 text-white'
                            : 'bg-jeedom-500 hover:bg-jeedom-600 text-white'}`}
                        title={cible ? `Envoyer à ${cible.label}` : 'Envoyer'}
                        aria-label={cible ? `Envoyer à ${cible.label}` : 'Envoyer'}
                    >
                        {envoi ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        {!petit && <span>Envoyer</span>}
                    </button>
                </div>
            </div>
        </>
    );
};

export default MessageWidget;
