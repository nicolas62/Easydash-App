/**
 * Widget Message : envoi d'un texte à une commande action de sous-type message de Jeedom, en pratique la commande
 * « Dire » du plugin Annonces Cast. Son Titre porte les options (« urgent », « volume=NN »), son Message le texte.
 * Une autre commande message (notification, SMS…) reçoit le texte seul : elle afficherait le Titre tel quel.
 */
import type { JeedomEqLogic, MessageTarget } from '../types';

/** Longueur maximale d'un message, comme sur la page Annonces du plugin. */
export const LONGUEUR_MAX_MESSAGE = 1000;

/** Type des équipements du plugin Annonces Cast dans Jeedom. */
export const EQTYPE_ANNONCES_CAST = 'annoncecast';

/** Titre de la commande « Dire » d'Annonces Cast : « urgent » et/ou « volume=NN » (0-100), séparés par une virgule. */
export const titreAnnonce = (urgent: boolean, volume?: number | null): string => {
    const options: string[] = [];
    if (urgent) options.push('urgent');
    if (typeof volume === 'number' && Number.isInteger(volume) && volume >= 0 && volume <= 100) {
        options.push(`volume=${volume}`);
    }
    return options.join(', ');
};

/** Vrai si le destinataire est une commande d'Annonces Cast : elle seule comprend les options du Titre. */
export const accepteOptionsAnnonce = (cible?: MessageTarget | null): boolean =>
    !!cible && String(cible.eqType ?? '').toLowerCase() === EQTYPE_ANNONCES_CAST;

/** Titre envoyé avec le message : les options pour Annonces Cast, rien pour une autre commande. */
export const titrePourCible = (cible: MessageTarget | null | undefined, urgent: boolean, volume?: number | null): string =>
    accepteOptionsAnnonce(cible) ? titreAnnonce(urgent, volume) : '';

/** Libellé d'un destinataire tiré du nom de son équipement, sans le suffixe « (Annonces Cast) » de l'import. */
export const libelleDestinataire = (nomEquipement: string): string => {
    const court = nomEquipement.replace(/\s*\(\s*annonces\s+cast\s*\)\s*$/i, '').trim();
    return court || nomEquipement.trim();
};

/** Destinataires utilisables : commande renseignée, sans doublon, libellé « Destinataire N » s'il est vide. */
export const destinatairesValides = (cibles: MessageTarget[] | undefined | null): MessageTarget[] => {
    const vus = new Set<string>();
    const resultat: MessageTarget[] = [];
    for (const cible of Array.isArray(cibles) ? cibles : []) {
        const cmdId = String(cible?.cmdId ?? '').trim();
        if (cmdId === '' || vus.has(cmdId)) continue;
        vus.add(cmdId);
        const label = String(cible.label ?? '').trim() || `Destinataire ${resultat.length + 1}`;
        resultat.push({ ...cible, cmdId, label });
    }
    return resultat;
};

/** Destinataire choisi : celui mémorisé s'il fait toujours partie de la liste, sinon le premier. */
export const destinataireChoisi = (cibles: MessageTarget[], cmdIdMemorise?: string | null): MessageTarget | null =>
    cibles.find(c => c.cmdId === String(cmdIdMemorise ?? '')) ?? cibles[0] ?? null;

/** Clé du stockage local qui retient le dernier destinataire choisi sur ce widget, pour cet appareil. */
export const cleDestinataireMemorise = (widgetId: string): string => `easydash_message_cible_${widgetId}`;

/** Équipements réduits à leurs commandes action de sous-type message, ceux d'Annonces Cast en premier. */
export const equipementsAvecCommandesMessage = (equipements: JeedomEqLogic[] | undefined | null): JeedomEqLogic[] => {
    const rang = (eq: JeedomEqLogic) => (String(eq.eqType_name ?? '').toLowerCase() === EQTYPE_ANNONCES_CAST ? 0 : 1);
    return (Array.isArray(equipements) ? equipements : [])
        .map(eq => ({ ...eq, cmds: (eq.cmds ?? []).filter(c => c.type === 'action' && c.subType === 'message') }))
        .filter(eq => eq.cmds.length > 0)
        .sort((a, b) => rang(a) - rang(b)); // tri stable : l'ordre de Jeedom est gardé dans chaque groupe
};

/** Destinataire tiré d'une commande : libellé = nom de l'équipement, plugin retenu pour les options. */
export const destinatairePourCommande = (equipements: JeedomEqLogic[] | undefined | null, cmdId: string): MessageTarget => {
    for (const eq of Array.isArray(equipements) ? equipements : []) {
        const cmd = (eq.cmds ?? []).find(c => String(c.id) === String(cmdId));
        if (cmd) {
            const eqType = cmd.eqType || eq.eqType_name;
            return eqType
                ? { cmdId: String(cmd.id), label: libelleDestinataire(eq.name ?? ''), eqType }
                : { cmdId: String(cmd.id), label: libelleDestinataire(eq.name ?? '') };
        }
    }
    return { cmdId: String(cmdId), label: '' };
};

/**
 * Destinataire après le choix d'une autre commande dans l'éditeur. Le libellé suit l'équipement choisi,
 * sauf s'il a été écrit à la main (différent du nom de l'ancien équipement) : il est alors gardé.
 */
export const changerCommandeDestinataire = (
    equipements: JeedomEqLogic[] | undefined | null,
    ancienne: MessageTarget | undefined,
    cmdId: string,
): MessageTarget => {
    const nouvelle = destinatairePourCommande(equipements, cmdId);
    const libelleEcrit = String(ancienne?.label ?? '').trim();
    const libelleAuto = ancienne?.cmdId ? destinatairePourCommande(equipements, ancienne.cmdId).label : '';
    return libelleEcrit !== '' && libelleEcrit !== libelleAuto ? { ...nouvelle, label: libelleEcrit } : nouvelle;
};

/** Raison pour laquelle un texte ne peut pas être envoyé, ou null s'il peut l'être. */
export const erreurTexteMessage = (texte: string): string | null => {
    const propre = texte.trim();
    if (propre === '') return 'Écrivez d’abord votre message.';
    if (propre.length > LONGUEUR_MAX_MESSAGE) return `Message trop long : ${LONGUEUR_MAX_MESSAGE} caractères au plus.`;
    return null;
};

/**
 * Message d'erreur court pour le widget : sans les préfixes techniques du service Jeedom. Après un délai dépassé,
 * Jeedom a pu exécuter la commande : le message le dit, pour qu'on ne le renvoie pas les yeux fermés.
 */
export const messageErreurJeedom = (erreur: unknown): string => {
    const kind = typeof erreur === 'object' && erreur !== null ? (erreur as { kind?: unknown }).kind : undefined;
    if (kind === 'timeout') return 'Jeedom n’a pas répondu à temps : le message est peut-être parti quand même.';
    if (kind === 'network') return 'Jeedom injoignable : vérifiez la connexion.';
    const brut = erreur instanceof Error ? erreur.message : String(erreur ?? '');
    const nettoye = brut.replace(/^(Jeedom RPC Error|Jeedom Error)\s*:\s*/i, '').trim();
    return nettoye || 'Échec de l’envoi.';
};
