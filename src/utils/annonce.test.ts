import { describe, it, expect } from 'vitest';
import type { JeedomCommand, JeedomEqLogic, MessageTarget } from '../types';
import { APP_STORAGE_PREFIXES } from './storage';
import {
    LONGUEUR_MAX_MESSAGE,
    accepteOptionsAnnonce,
    changerCommandeDestinataire,
    cleDestinataireMemorise,
    destinataireChoisi,
    destinatairePourCommande,
    destinatairesValides,
    equipementsAvecCommandesMessage,
    erreurTexteMessage,
    libelleDestinataire,
    messageErreurJeedom,
    titreAnnonce,
    titrePourCible,
} from './annonce';

const commande = (id: string, type: string, subType: string, eqType: string, name = 'Dire'): JeedomCommand => ({
    id, name, type, subType, eqType,
    logicalId: '', generic_type: '', order: '0', eqLogic_id: '', isHistorized: '0', unite: '',
    configuration: {}, template: {}, display: {}, isVisible: '1',
});

const equipement = (id: string, name: string, eqType: string, cmds: JeedomCommand[]): JeedomEqLogic => ({
    id, name, eqType_name: eqType, isVisible: '1', isEnable: '1', object_id: '1', cmds,
});

const EQUIPEMENTS: JeedomEqLogic[] = [
    equipement('1', 'Salon', 'light', [commande('10', 'action', 'other', 'light', 'On'), commande('11', 'info', 'binary', 'light', 'État')]),
    equipement('2', 'Telegram Nico', 'telegram', [commande('20', 'action', 'message', 'telegram', 'Message')]),
    equipement('3', 'Louis (Annonces Cast)', 'annoncecast', [
        commande('6376', 'action', 'message', 'annoncecast'),
        commande('6378', 'action', 'other', 'annoncecast', 'Descends'),
    ]),
    equipement('4', 'Antoine', 'annoncecast', [commande('6400', 'action', 'message', 'annoncecast')]),
];

const LOUIS: MessageTarget = { cmdId: '6376', label: 'Louis', eqType: 'annoncecast' };
const TELEGRAM: MessageTarget = { cmdId: '20', label: 'Nico', eqType: 'telegram' };

describe('titreAnnonce', () => {
    it('writes the options understood by « Dire »', () => {
        expect(titreAnnonce(false)).toBe('');
        expect(titreAnnonce(true)).toBe('urgent');
        expect(titreAnnonce(false, 40)).toBe('volume=40');
        expect(titreAnnonce(true, 0)).toBe('urgent, volume=0');
        expect(titreAnnonce(true, 100)).toBe('urgent, volume=100');
    });

    it('ignores a volume that is not an integer from 0 to 100', () => {
        for (const volume of [101, -1, 40.5, Number.NaN, null, undefined]) {
            expect(titreAnnonce(false, volume)).toBe('');
        }
    });
});

describe('options for Annonces Cast only', () => {
    it('sends the options to an Annonces Cast command', () => {
        expect(accepteOptionsAnnonce(LOUIS)).toBe(true);
        expect(accepteOptionsAnnonce({ ...LOUIS, eqType: 'AnnonceCast' })).toBe(true);
        expect(titrePourCible(LOUIS, true, 35)).toBe('urgent, volume=35');
    });

    it('sends no title to another message command, which would show it as is', () => {
        expect(accepteOptionsAnnonce(TELEGRAM)).toBe(false);
        expect(accepteOptionsAnnonce({ cmdId: '20', label: 'Nico' })).toBe(false);
        expect(accepteOptionsAnnonce(null)).toBe(false);
        expect(titrePourCible(TELEGRAM, true, 35)).toBe('');
        expect(titrePourCible(null, true)).toBe('');
    });
});

describe('libelleDestinataire', () => {
    it('drops the « (Annonces Cast) » suffix added by the import', () => {
        expect(libelleDestinataire('Louis (Annonces Cast)')).toBe('Louis');
        expect(libelleDestinataire('Cuisine  ( annonces cast ) ')).toBe('Cuisine');
        expect(libelleDestinataire('  Antoine ')).toBe('Antoine');
    });

    it('keeps the whole name when nothing else is left', () => {
        expect(libelleDestinataire('(Annonces Cast)')).toBe('(Annonces Cast)');
    });
});

describe('destinatairesValides / destinataireChoisi', () => {
    it('drops empty and duplicate commands and names the unnamed ones', () => {
        const cibles = destinatairesValides([
            { cmdId: '', label: 'Vide' },
            { cmdId: ' 6376 ', label: ' Louis ', eqType: 'annoncecast' },
            { cmdId: '6376', label: 'Doublon' },
            { cmdId: '6400', label: '  ' },
        ]);
        expect(cibles).toEqual([
            { cmdId: '6376', label: 'Louis', eqType: 'annoncecast' },
            { cmdId: '6400', label: 'Destinataire 2' },
        ]);
    });

    it('accepts a missing or broken list', () => {
        expect(destinatairesValides(undefined)).toEqual([]);
        expect(destinatairesValides(null)).toEqual([]);
        expect(destinatairesValides('6376' as unknown as MessageTarget[])).toEqual([]);
    });

    it('picks the remembered target if it is still listed, otherwise the first one', () => {
        const cibles = [LOUIS, TELEGRAM];
        expect(destinataireChoisi(cibles, '20')).toBe(TELEGRAM);
        expect(destinataireChoisi(cibles, '999')).toBe(LOUIS);
        expect(destinataireChoisi(cibles, null)).toBe(LOUIS);
        expect(destinataireChoisi([], '20')).toBeNull();
    });

    it('remembers the choice under a key cleared by « Réinitialiser la configuration »', () => {
        const cle = cleDestinataireMemorise('w42');
        expect(cle).toContain('w42');
        expect(APP_STORAGE_PREFIXES.some(prefixe => cle.startsWith(prefixe))).toBe(true);
    });
});

describe('equipementsAvecCommandesMessage', () => {
    it('keeps only the action/message commands, Annonces Cast first', () => {
        const resultat = equipementsAvecCommandesMessage(EQUIPEMENTS);
        expect(resultat.map(eq => eq.id)).toEqual(['3', '4', '2']);
        expect(resultat[0].cmds.map(c => c.id)).toEqual(['6376']);
    });

    it('does not change the list it is given', () => {
        equipementsAvecCommandesMessage(EQUIPEMENTS);
        expect(EQUIPEMENTS.map(eq => eq.id)).toEqual(['1', '2', '3', '4']);
        expect(EQUIPEMENTS[2].cmds).toHaveLength(2);
    });

    it('accepts a missing list', () => {
        expect(equipementsAvecCommandesMessage(undefined)).toEqual([]);
    });
});

describe('destinatairePourCommande / changerCommandeDestinataire', () => {
    it('names the target after its equipment and keeps its plugin', () => {
        expect(destinatairePourCommande(EQUIPEMENTS, '6376')).toEqual(LOUIS);
        expect(destinatairePourCommande(EQUIPEMENTS, '20')).toEqual({ cmdId: '20', label: 'Telegram Nico', eqType: 'telegram' });
        expect(destinatairePourCommande(EQUIPEMENTS, '999')).toEqual({ cmdId: '999', label: '' });
    });

    it('follows the new equipment unless the label was written by hand', () => {
        expect(changerCommandeDestinataire(EQUIPEMENTS, { cmdId: '', label: '' }, '6376')).toEqual(LOUIS);
        expect(changerCommandeDestinataire(EQUIPEMENTS, LOUIS, '6400')).toEqual({ cmdId: '6400', label: 'Antoine', eqType: 'annoncecast' });
        expect(changerCommandeDestinataire(EQUIPEMENTS, { ...LOUIS, label: 'Chambre des garçons' }, '6400'))
            .toEqual({ cmdId: '6400', label: 'Chambre des garçons', eqType: 'annoncecast' });
        expect(changerCommandeDestinataire(EQUIPEMENTS, undefined, '20').label).toBe('Telegram Nico');
    });
});

describe('erreurTexteMessage', () => {
    it('refuses an empty or too long text', () => {
        expect(erreurTexteMessage('')).not.toBeNull();
        expect(erreurTexteMessage('   \n ')).not.toBeNull();
        expect(erreurTexteMessage('a'.repeat(LONGUEUR_MAX_MESSAGE + 1))).toMatch(/trop long/);
    });

    it('accepts a text up to the limit, spaces around it not counted', () => {
        expect(erreurTexteMessage('  À table !  ')).toBeNull();
        expect(erreurTexteMessage(` ${'a'.repeat(LONGUEUR_MAX_MESSAGE)} `)).toBeNull();
    });
});

describe('messageErreurJeedom', () => {
    it('shows the error of the command without the technical prefix', () => {
        expect(messageErreurJeedom(new Error('Jeedom RPC Error: Aucune enceinte cible pour l\'équipement [Maison][Louis]')))
            .toBe('Aucune enceinte cible pour l\'équipement [Maison][Louis]');
        expect(messageErreurJeedom(new Error('Jeedom Error: Equipement désactivé'))).toBe('Equipement désactivé');
    });

    it('says that the message may have left after a timeout', () => {
        const erreur = Object.assign(new Error('TIMEOUT: Jeedom n\'a pas répondu dans les temps (10s).'), { kind: 'timeout' });
        expect(messageErreurJeedom(erreur)).toMatch(/peut-être parti/);
    });

    it('keeps a network failure short', () => {
        const erreur = Object.assign(new Error('ECHEC_RESEAU: Impossible de joindre Jeedom (http://192.168.1.10).\n 1. …'), { kind: 'network' });
        expect(messageErreurJeedom(erreur)).toBe('Jeedom injoignable : vérifiez la connexion.');
    });

    it('never returns an empty text', () => {
        expect(messageErreurJeedom(new Error(''))).toBe('Échec de l’envoi.');
        expect(messageErreurJeedom(undefined)).toBe('Échec de l’envoi.');
        expect(messageErreurJeedom('refus')).toBe('refus');
    });
});
