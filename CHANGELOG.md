# Changelog

All notable changes to EasyDash are documented here.

## [1.1.0] — 2026-12-09

### Nouveautés
- **Widget « Envoi de message »** : un champ de saisie qui envoie le texte à une commande action de sous-type message de Jeedom, typiquement « Dire » du plugin Annonces Cast pour faire parler une enceinte. Plusieurs destinataires au choix (pastilles, dernier choix mémorisé sur l'appareil), bouton « Urgent » (passe outre les heures calmes d'Annonces Cast), volume fixe optionnel, envoi avec Entrée (Maj+Entrée pour un retour à la ligne en taille Grand), « Envoyé à … » ou l'erreur de Jeedom affichés sur le widget. Le titre (options) et le message sont envoyés séparément ; une autre commande que celles d'Annonces Cast reçoit le texte seul ; pas de nouvel essai par l'API HTTP quand la commande a refusé le message ou a pu le recevoir ; la commande n'est jamais lue par le rafraîchissement (la lire l'exécuterait).

### Sécurité
- **Dépendances** : `react-router-dom ^7.18.7` (GHSA-mjj8-rxh9-q8f5, GHSA-8wpx-2pj4-ggvx, GHSA-7m2v-44vx-v55w, GHSA-x8j4-g9rr-8j87 — alertes Dependabot #60 à #63 — ainsi que GHSA-2rq8-3rm6-2w8f et GHSA-qhgm-jj2j-75wj), `terser ^5.51.3` (GHSA-6jpm-p5cq-9q44, alerte #65). `firebase` (non utilisé) retiré, ce qui élimine `websocket-driver` (critique) et les overrides `protobufjs` / `@grpc/grpc-js` / `websocket-driver`. Overrides restants en `^` (plus de saut de version majeure involontaire). `minimatch 11.0.12` (GHSA-3924-r96c-gp9w, alerte #64, dépendance de build).
- **Proxy Jeedom / caméra (anti-SSRF)** : métadonnées cloud bloquées sous toutes leurs notations (IPv4-mapped, NAT64, `fd00:ec2::254`…), vérification de l'IP au moment de la connexion (pas de DNS rebinding), `/api/proxy` limité à `jeeApi.php` et à GET/POST, limitation de débit par IP, durée et taille des réponses plafonnées (fin des flux MJPEG bufferisés sans limite), réponses jamais servies en HTML, redirections signalées clairement. Nouvelle option `PROXY_BLOCK_PRIVATE_NETWORKS` pour les instances publiques ; un Jeedom local en HTTP reste joignable par défaut.
- **Notifications push** : ID d'appareil = SHA-256 de l'endpoint (deux appareils Chrome/Android, Firefox ou Safari s'écrasaient mutuellement), cloisonnement par foyer (dérivé de la clé API Jeedom) pour la diffusion, la liste et la suppression des appareils, limite de diffusion par foyer, endpoints push limités aux hôtes publics en HTTPS, écriture atomique du fichier d'abonnements, migration automatique des anciens abonnements.
- **Caméras** : la clé API Jeedom n'est plus ajoutée qu'aux URL servies par Jeedom (jamais à une caméra ou un service tiers) ; les flux externes ne sont plus mis en cache par le service worker.
- **Import de configuration** : un fichier sans clé API pointant vers une autre URL Jeedom ne réutilise plus la clé actuelle sans confirmation ; un import sans PIN ne supprime plus la protection admin ; la restauration Google Drive est validée.
- **TLS** : `ALLOW_INSECURE_TLS` ne s'applique plus qu'au proxy Jeedom/caméra (et non plus à tout le processus, Web Push compris).
- **Google Drive** : `gapi-script` (non maintenu, `eval`) remplacé par l'API REST Drive ; Google Identity Services n'est plus chargé au démarrage pour tous les visiteurs, uniquement à l'ouverture de l'onglet Sauvegarde.
- **Cookies (RGPD)** : retrait du consentement depuis les mentions légales, expiration du choix après 13 mois, boutons Accepter / Refuser équivalents. Consentement explicite avant toute publication d'image sur catbox.moe.
- **Docker** : exécution sans root, `npm ci`, image d'exécution limitée aux dépendances serveur, `HEALTHCHECK`, arrêt propre sur SIGTERM.

### Corrections de bugs
- **Accès en HTTP sur le réseau local** (`http://ip:3000`) : l'ajout d'un dashboard/widget faisait planter l'application et les réglages contenant une clé API n'étaient jamais enregistrés (APIs réservées aux contextes sécurisés). Repli sans `crypto.randomUUID` ni Web Crypto, avec avertissement dans les réglages.
- **Alertes** : plus de plantage de l'application à la première notification sur Chrome Android / Safari iOS ; règles créées, modifiées ou désactivées prises en compte immédiatement (sans recharger) ; notifications push envoyées même sans avoir ouvert l'onglet Alertes depuis le démarrage.
- **Données Jeedom** : plus de rechargement complet de la structure Jeedom à chaque déplacement de widget, modification ou changement de thème ; les valeurs temps réel ne sont plus écrasées par des valeurs vides ; lecture des valeurs par lot (`cmd::execCmd` avec plusieurs ID, repli automatique).
- **Commandes et scénarios** : plus de double exécution après un timeout (pas de nouvel essai HTTP quand la commande a pu partir) ; les erreurs Jeedom ne sont plus prises pour des valeurs ou des succès ; messages d'erreur explicites (contenu mixte HTTPS/HTTP, certificat auto-signé, erreur du proxy).
- **Graphiques** : la dernière heure (deux en été) manquait — bornes envoyées en heure locale, agrégation journalière par jour local, dates compatibles Safari.
- **Réinitialisation** : supprime désormais aussi les règles et l'historique d'alertes, le cache Jeedom, les verrouillages et l'abonnement push de l'appareil ; une sauvegarde des réglages encore en cours (chiffrement de la clé API) ne peut plus réécrire la configuration après la remise à zéro.
- **Mises à jour** : plus de rechargement forcé à la première visite ni pendant une édition ; un chunk disparu après déploiement recharge la page au lieu d'un écran blanc ; écran de secours en cas d'erreur inattendue.
- **Stockage** : données corrompues ou quota dépassé ne font plus planter l'application.
- **Widgets (tactile & accessibilité)** : hors mode édition, un balayage commencé sur un widget fait de nouveau défiler le dashboard (`touch-action: none` réservé au mode édition), et les lecteurs d'écran n'annoncent plus chaque widget comme un « bouton désactivé ».

### Performances & Améliorations
- Modales chargées à l'ouverture seulement, Recharts chargé uniquement si un graphique est affiché, comparaison des widgets en O(1).
- Logo de 6,3 Mo remplacé par des images optimisées (icônes PWA 192/512 + maskable, favicon, badge de notification, image de partage 1200×630), un seul manifeste, orientation libre pour les tablettes murales.
- Caméras : flux arrêtés hors écran ou onglet masqué ; URL relatives (`/plugins/camera/...`) résolues avec l'URL Jeedom de l'appareil (local ou externe).
- WebSocket : reconnexion immédiate au retour du réseau ou de l'onglet.
- Serveur : cache long des assets, 404 JSON sur `/api/*`, `trust proxy`.
- Qualité : tests automatisés à chaque PR et avant chaque publication — unitaires et d'intégration (Vitest : logique, hooks, services, serveur HTTP réel contre un faux Jeedom), navigateur (Playwright, dans un contexte sécurisé et en HTTP sur le réseau local), image Docker (utilisateur non-root, healthcheck, migration du volume, arrêt propre) ; publication Docker conditionnée à la CI, tag de version immuable, Dependabot, actions épinglées, version unique issue de `package.json`, `console.log` retirés du build.
- Serveur découpé en `createApp()` (configuration, application, démarrage) pour être testable sans effet de bord.

---

## [1.0.2] — 2026-11-16

### Corrections de bugs
- **Widget Météo, Volet & Alarme** : transmission des valeurs initiales à `WeatherWidget`, ajout des IDs de commandes (`tempCmdId`, `conditionCmdId`, `minCmdId`, `maxCmdId`, `shutterPositionInfoId`, `alarmStateId`) au polling HTTP et au comparateur `React.memo`, et correction du formatage `undefined` / `NaN°`.
- **Système d'alertes** : déclenchement sur front montant/descendant même lorsque `hysteresis = 0` et sauvegarde systématique de `lastValue` dans `useAlerts` pour fiabiliser les conditions `change`, `above`, `below` et `equals`.
- **Widget Caméra** : maintien du conteneur DOM en cas d'erreur transitoire pour permettre la reprise automatique du flux, ajout d'un `AbortController` sur le proxy caméra, fallback `getSecretApiKey()`, et correction de l'état plein écran par instance.
- **Mode Séquence & Toggle** : suivi fiable de l'étape courante via `localStepIndexRef`, support de `commandOffId` et restriction de `optimisticValue` aux commandes binaires.
- **UI & Modales** : transmission de `imgbbApiKey` à `DashboardModal`, mise à jour immédiate de l'état dans `ScenarioDetailsModal`, déverrouillage automatique par timer après 30 s sur `AlarmWidget`, protection du dashboard `Favoris` sur mobile (`MobileNav`), et grille responsive `col-span-2 sm:col-span-3` pour la taille `wide`.

### Sécurité & Performances
- **Proxy & SSRF (`server.ts`)** : autorisation des instances Jeedom locales sur `127.0.0.1` / `localhost` en mode Proxy (en ne bloquant que le port d'EasyDash lui-même contre les boucles auto-référentes), interdiction des redirections upstream (`redirect: 'error'`), et purge automatique des entrées expirées du rate-limiter.
- **Dépendances** : override `glob >=14.0.6` et `minimatch >=11.0.8` (`GHSA-3g3m-2fjr-6pw4`, `GHSA-g3hv-75wg-m249`).
- **Bundle & Performances** : code-splitting `React.lazy` harmonisé et découpage en chunks vendors (`index.js` réduit de 1,19 Mo à 351 Ko), court-circuit `prev.commands === next.commands` dans `WidgetCard`, et remplacement des `alert()` natifs par des notifications `Toast`.

---

## [1.0.1] — 2026-10-29

### Sécurité
- **proxy-addr** (critical) : CVE-2026-90711 / GHSA-jqcg-44mw-7w3h (usurpation d'IP via sous-réseau IPv4-mapped IPv6) — mise à jour `express ^5.3.0` et override `>=2.0.8` (ferme l'alerte Dependabot #53).
- **source-map-js** (high) : CVE-2026-93749 / GHSA-68fv-2mgg-jv7q (DoS de l'event-loop via offsets de sections source-map) — override `>=1.2.2` (ferme l'alerte Dependabot #54).
- **fast-uri** (medium ×2, low ×2) : CVE-2026-110306 (GHSA-w74x-v6f9-j3xg), CVE-2026-110180 (GHSA-wjr9-j795-jxcr), CVE-2026-110095 (GHSA-xhq7-xmqj-769h), CVE-2026-110725 (GHSA-333x-w4r6-6crp) — override `>=4.2.1 → >=4.2.3` (ferme les alertes Dependabot #55 à #58).
- **body-parser** (high) : GHSA-27r3-jxmh-p828 (DoS via octets résiduels après un corps de requête compressé) — override `>=2.3.0 → >=2.4.0`.
- **qs** (moderate) : GHSA-6pq8-jhm2-2vcw (DoS `TypeError` non interceptée dans `qs.stringify` avec `arrayFormat: 'comma'`) — override `>=6.16.0 → >=6.17.1`.
- **vite** (high) : GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-rq7h-c2jc-7f22, GHSA-9jrq-w75r-8gcw — mise à jour `6.4.3 → 6.4.5`.
- **serialize-javascript** (low) : GHSA-m5mm-p8h7-m29v (XSS via `</script` non échappé en fin de corps de fonction) — override `>=7.1.4`.

---

## [1.0.0] — 2026-10-05

### Sécurité & Cryptographie
- **Clé API inviolable au repos (IndexedDB + Clé non extractible)** : La clé maîtresse AES-GCM 256 bits est désormais stockée en natif dans IndexedDB (`easydash_vault`) avec le drapeau W3C `{ extractable: false }`. L'exportation de la clé brute est matériellement interdite par le moteur du navigateur, neutralisant toute tentative d'extraction via la console DevTools.
- **Suppression définitive du stockage de clé en clair** : Migration automatique et purge immédiate de `localStorage.getItem('jeedom_secure_key')`.
- **Masquage de la clé dans le DOM** : Dès qu'une clé API est enregistrée, elle n'est plus jamais injectée dans le DOM HTML ou dans l'attribut `value` d'un formulaire. Elle apparaît sous forme de placeholder masqué (`••••••••••••••••`) avec un badge "Protégée & Chiffrée".
- **Secret Vault en mémoire** : La clé déchiffrée est isolée dans une closure JavaScript privée en mémoire, inaccessible depuis l'objet global `window` ou les DevTools.
- **Renforcement du Code PIN (OWASP)** : Migration de PBKDF2 vers 600 000 itérations SHA-256 avec format `pbkdf2v2:` et rétrocompatibilité complète. Ajout d'une comparaison en temps constant contre les attaques temporelles et protection anti-force brute (5 essais max).
- **Confidentialité des logs** : Suppression de l'affichage des 4 premiers caractères de la clé API dans les logs console du WebSocket.
- **Dépendances & Dependabot (0 vulnérabilité)** :
  - `fast-uri` : override `>=4.2.1` (ferme l'alerte Dependabot #51 / CVE-2026-86818).
  - `brace-expansion` : override `>=5.0.12` (ferme GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p).
  - `@grpc/grpc-js` : override `>=1.14.0` (ferme GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4).

---

## [0.9.12] — 2026-09-03

### Sécurité
- **fast-uri** (high ×4) : GHSA-5jgf-p345-68v8 (host confusion IDN), GHSA-f65p-4m7j-42xc (SSRF via IPv6), GHSA-fph4-wmhf-6fwf (SSRF via percent-decoding répété), GHSA-jqff-g426-hqxp (host confusion percent-encoded scheme) — override bumped `>=4.1.2 → >=4.1.4`, dépendance transitive `vite-plugin-pwa → workbox-build → ajv` (build only).
- **qs** (moderate ×2) : GHSA-x5fp-wj9c-mxmx (contournement array-limit via clés bracket) + GHSA-4mjr-xmp4-gh2g (DoS via isBuffer contrôlé par l'attaquant) — override bumped `>=6.15.2 → >=6.16.0`, dépendance `express → body-parser` (runtime serveur).
- **nanoid** (high) : GHSA-2v37-7h3g-55p8 (boucle infinie générateur custom avec `size=0`) — override `^3.3.18`, dépendance transitive `postcss` (build only).
- **browserslist** (high ×2) : GHSA-c83g-rgw3-j3cx (croissance mémoire non bornée) + GHSA-73wf-gq98-2v4g (crash / écriture de prototype) — override `>=4.28.7`, dépendances transitives `@babel/core`, `autoprefixer`, `workbox-build` (build only).

---

## [0.9.11] — 2026-08-07

### Sécurité
- **react-router** / **react-router-dom** (high) : GHSA-wrjc-x8rr-h8h6 (open redirect backslash), GHSA-h8fp-f39c-q6mh (XSS RSCErrorHandler), GHSA-337j-9hxr-rhxg (injection constructeur SSR hydration), GHSA-chx6-hx7r-mcp5 (DoS route matching) — mise à jour `7.13.1 → 7.18.2`. GHSA-qwww-vcr4-c8h2 (CSRF mode RSC) non applicable — EasyDash utilise `BrowserRouter` classique, pas les API RSC `unstable_*`.
- **postcss** (high) : GHSA-r28c-9q8g-f849 (path traversal sourceMappingURL) + GHSA-fxqj-rqcc-2cmp (lecture arbitraire de fichiers `.map`) — mise à jour `8.5.14 → 8.5.26`.
- **fast-uri** (high) : GHSA-7p8r-x3mc-p8w7 (host confusion via backslash) — override bumped `>=3.1.4 → >=4.1.2`, dépendance transitive `vite-plugin-pwa → workbox-build → ajv` (build only).
- **brace-expansion** (high ×2) : GHSA-mh99-v99m-4gvg + GHSA-rgw5-rvv9-x895 (DoS expansion/tableaux non bornés) — override bumped `>=2.1.2 → >=5.0.9`, dépendance transitive `vite-plugin-pwa → workbox-build → minimatch` (build only).

---

## [0.9.10] — 2026-07-22

### Sécurité
- **websocket-driver** (critical) : GHSA-mp7j-qc5w-4988 (resource limit bypass) + GHSA-xv26-6w52-cph6 (message corruption) — override `>=0.7.5`, dépendance transitive `firebase → @firebase/database → faye-websocket`.
- **fast-uri** (high ×2) : GHSA-v2hh-gcrm-f6hx + GHSA-4c8g-83qw-93j6 (host confusion backslash/IDN) — override bumped `>=3.1.2 → >=3.1.4`, dépendance transitive `vite-plugin-pwa → workbox-build → ajv` (build only).
- **brace-expansion** (high) : GHSA-3jxr-9vmj-r5cp (DoS expansion exponentielle) — override `>=2.1.2`, dépendance transitive `vite-plugin-pwa → workbox-build → minimatch` (build only).
- **protobufjs** (moderate) : GHSA-j3f2-48v5-ccww (DoS boucle infinie parsing `.proto`) — override bumped `>=8.6.0 → >=8.6.6`, dépendance transitive `firebase → @grpc/proto-loader`.
- **body-parser** (low) : GHSA-v422-hmwv-36x6 (DoS limite taille silencieusement désactivée) — override `>=2.3.0`, dépendance transitive `express@5`.

---

## [0.9.9] — 2026-06-25

### Ajouté
- **Widget Variable** : nouveau type de widget pour lire et écrire les variables de scénarios Jeedom (`#maVariable#`) via l'API `type=variable`. Polling configurable (30 s, 1 min, 5 min, 10 min). Édition inline optionnelle avec validation au clavier (Entrée / Échap). Compatible Jeedom 3.x+.
- **Temps écoulé** : option "Afficher le temps écoulé" sur les widgets Info, Action, Toggle et Slider. Affiche "à l'instant", "il y a N min", "il y a Nh", "il y a Nj" sous le nom du widget. Se met à jour automatiquement toutes les 60 secondes. Tracking client-side, aucune dépendance de version Jeedom.

### Technique
- `useJeedomCommand` retourne désormais `{ value, updateTime }` (timestamp ms du dernier changement, initialisé depuis `collectDate` de l'API Jeedom si disponible).
- Nouveau hook `useElapsedTime(ts)` et utilitaire `formatElapsed(ts)`.
- Nouveau hook `useVariableWidget(settings, name, pollInterval)` avec optimistic update.
- Nouveaux services `fetchVariableValue()` et `setVariableValue()` dans `jeedomService.ts`.

---

## [0.9.8] — 2026-06-24

### Corrigé
- Sécurité — **protobufjs** (moderate) : CVE-2026-54270 (amplification mémoire binary decode) + CVE-2026-54269 (shadowing de propriétés runtime) — override `>=8.6.0` (8.6.5 installé), dépendance transitive firebase → `@grpc/proto-loader`.
- Sécurité — **@babel/core** (low) : GHSA-4x5r-pxfx-6jf8 (lecture arbitraire de fichiers via `sourceMappingURL`) — `7.29.0 → 7.29.7`, dépendance dev transitive.
- Sécurité — **SSRF hardening** : `localhost`, `127.0.0.1` et `0.0.0.0` ajoutés dans la liste de blocage du proxy serveur. HTTP local et IPs LAN (192.168.x, 10.x) restent autorisés pour Jeedom.

---

## [0.9.7] — 2026-06-14

### Ajouté
- Icône **GitHub** (lucide-react) dans le menu principal et le footer de la landing page, cliquable vers le dépôt open source.

### Corrigé
- Sécurité — **react-router** (high) : 6 CVEs (XSS redirections RSC, stored XSS prerendered, RCE turbo-stream, open redirect, DoS `__manifest` et single-fetch) — mise à jour `>=7.14.3`.
- Sécurité — **@grpc/grpc-js** (high) : crash sur requête compressée/mal formée (GHSA-5375, GHSA-99f4) — mise à jour via `npm audit fix`.
- Sécurité — **esbuild** GHSA-gv7w-rqvm-qjhr (intégrité binaire Deno) non applicable à EasyDash (projet npm) — alerte Dependabot dismissée. GHSA-g7r4 corrigé par vite 6.4.3.

---

## [0.9.6] — 2026-06-01

### Corrigé
- Sécurité — **qs** CVE-2026-8723 (moderate) : `TypeError` dans `qs.stringify` sur tableaux `comma` avec valeurs `null`/`undefined` — override `>=6.15.2`, dépendance transitive d'express.

---

## [0.9.5] — 2026-06-01

### Amélioré
- Navigation mobile — **swipe** : après un swipe entre dashboards, le sélecteur en haut de l'écran scrolle automatiquement pour centrer le dashboard actif.

---

## [0.9.4] — 2026-05-10

### Corrigé
- Sécurité — **protobufjs** : 6 CVE high/moderate (code injection, DoS, prototype pollution) — override `>=8.2.0` (8.0.1 → 8.4.2, via firebase → `@grpc/proto-loader`).
- Sécurité — **CSP** `connect-src` : ajout de `http:` pour les instances Jeedom en LAN (était bloqué par la politique HTTPS uniquement).

---

## [0.9.3] — 2026-05-05

### Ajouté
- **Code PIN admin** : mode édition et paramètres protégés par PBKDF2-SHA-256 (min. 6 caractères). Anti-bruteforce : 5 tentatives → verrouillage 5 min. Section Sécurité dans les Paramètres.
- **Session admin déverrouillée** : une seule saisie par session ; bouton cadenas dans le header pour re-verrouiller.

### Amélioré
- Sécurité — code PIN alarme migré de SHA-256 non salé vers PBKDF2-SHA-256 (100 000 itérations, sel 16 octets) — rétrocompatible.
- Sécurité — en-têtes HTTP : `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.
- Sécurité — clé API ImgBB dans le corps POST au lieu du paramètre d'URL.

### Corrigé
- Validation protocole URL caméra : seuls `http:` et `https:` acceptés.
- TypeScript : erreur `Cannot find module virtual:pwa-register` corrigée.

---

## [0.9.2] — 2026-05-04

### Ajouté
- Nouveau widget **Volet / Portail** : boutons Ouvrir / Stop / Fermer, position temps réel, curseur de positionnement optionnel (0–100 %).

### Corrigé
- Sécurité — **vite** 6.4.2 (GHSA-4w7w, GHSA-p9ff).
- Sécurité — **firebase** 12.12.0 + override protobufjs `>=7.5.5` (GHSA-xq3m).

### Supprimé
- Dépendance directe **lodash** (non utilisée). Intégration Google AdSense et fichiers Android legacy.

---

## [0.9.1] — 2026-03-27

### Nouveau — Widget Alarme
- **Widget Alarme** : nouveau type de widget permettant d'activer/désactiver une alarme Jeedom directement depuis le tableau de bord. Le widget devient rouge lorsque l'alarme est armée (icône `ShieldAlert`) et revient à sa couleur normale désarmé (`ShieldCheck`).
- **Code de désactivation sécurisé** : le code est haché via SHA-256 (Web Crypto API) avant d'être stocké. Le code en clair n'est jamais sauvegardé — ni en `localStorage`, ni dans la config, ni visible dans les DevTools navigateur.
- **État temps réel optionnel** : si une commande info Jeedom est configurée (`alarmStateId`), l'état armé/désarmé est synchronisé en temps réel via WebSocket. La valeur déclenchant l'état "armé" est configurable (défaut : `1`).
- **Fallback local** : sans commande d'état, le widget gère l'état localement pour la session en cours.

### Corrections
- **Service Worker désactivé** (`src/index.tsx`) : le SW était désactivé et désenregistré à chaque chargement de page — reliquat d'un ancien workaround de stabilité qui avait été oublié. Cela empêchait totalement les notifications push de fonctionner après un refresh de page.
- **État abonnement push après refresh** : initialisation de `isSubscribed` corrigée — passage de `useState(false)` à `useState(() => !!localStorage.getItem(DEVICE_ID_KEY))` (optimiste) et remplacement de `serviceWorker.ready` par `serviceWorker.getRegistration()` pour la confirmation asynchrone.

---

## [0.9.0] — 2026-03-23

### Nouveau — Notifications Push Web (Web Push API)
- **Service Worker push** : migration PWA vers `injectManifest` — le SW personnalisé (`src/sw.ts`) gère le précache Workbox, le fallback SPA, l'événement `push` et le clic sur notification. Les notifications arrivent même lorsque l'app est fermée.
- **Endpoints push** : `/api/push/vapid-public-key`, `/api/push/subscribe`, `/api/push/subscribe/:id` (DELETE), `/api/push/devices`, `/api/push/broadcast`, `/api/push/test/:id` — avec nettoyage automatique des abonnements expirés (statut 404/410).
- **Stockage des abonnements** : fichier JSON persisté dans un volume Docker dédié (`data/subscriptions.json`), chargé au démarrage du serveur.
- **Hook `useAlertSubscription`** : gestion complète (permission, clé VAPID, subscribe PushManager, POST serveur, unsubscribe, test, liste appareils). L'ID d'appareil est conservé en `localStorage`.
- **`useAlerts` broadcast** : quand une règle avec canal `notification` ou `both` se déclenche, un `POST /api/push/broadcast` est envoyé en fire-and-forget vers tous les appareils abonnés.
- **UI onglet Push** : nouvel onglet "Push" dans Alertes (Settings) — statut d'abonnement, bouton activer/désactiver, test de notification, liste des appareils enregistrés.

### Corrections / Améliorations
- **Build script corrigé** : `vite build --config src/vite.config.ts` — VitePWA était silencieusement ignoré depuis l'origine faute de ce flag.
- **VAPID configurable** : clés injectées via `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (env vars). Si absentes, le push est désactivé proprement sans crash.
- **docker-compose.local.yml** : ajout des env vars VAPID + volume persistant pour les abonnements.

---

## [0.8.5] — 2026-03-22

### Sécurité
- **Proxy caméra** : les images sont récupérées côté serveur via `/api/camera` — la clé API n'apparaît plus dans l'attribut `src`, le DOM ou le cache disque du navigateur.
- **Protection SSRF** : toutes les requêtes passant par `/api/proxy` et `/api/camera` sont filtrées par `isSafeUrl()` — blocage de `169.254.169.254` (métadonnées cloud AWS/GCP/Azure), `::1`, protocoles non HTTP/HTTPS.
- **TLS conditionnel** : `NODE_TLS_REJECT_UNAUTHORIZED` n'est plus désactivé par défaut. Requiert désormais `ALLOW_INSECURE_TLS=true` pour les Jeedom avec certificat auto-signé.

### Performances
- **Comparateur WidgetCard O(1)** : `areWidgetCardPropsEqual` construit deux `Map` avant la boucle de comparaison → lookup O(1) par ID au lieu de `Array.find()` O(n). ~1 600 → ~208 opérations par widget.
- **Slider sans jank** : `handleChange` utilise `requestAnimationFrame` pour throttler les mises à jour d'état à 60fps max pendant le drag.
- **Chiffrement apiKey conditionnel** : `encryptData` (AES-GCM) n'est appelé que si `settings.apiKey` a réellement changé (suivi par `prevApiKeyRef`).
- **Cache graphiques TTL adaptatif** : 15 min (24h) / 2h (7j) / 6h (30j) au lieu d'un TTL fixe de 5 min.

### Corrections
- **Reconnexion zombie** : le heartbeat WebSocket force la reconnexion directement sans attendre `onclose` (non garanti sur réseau mort).
- **Hot path WebSocket** : suppression du `console.log` dans `useJeedomCommand` appelé à chaque message reçu.

---

## [0.8.4] — 2026-03-22

### Nouveaux widgets
- **Widget Slider** — curseur interactif pour contrôler des valeurs numériques (lumière, volet, etc.). Valeur temps réel via WebSocket, commit sur relâchement, min/max/step configurables.
- **Widget Thermostat** — modes Absent et Éco ajoutés (icônes Moon/Leaf), mis en surbrillance selon le mode actif. Correction complète : les données s'affichent et les actions fonctionnent.

### Nouvelles fonctionnalités
- **Sélecteur de période pour les graphiques** — onglets 24h / 7j / 30j + saisie de dates personnalisées.
- **Tags de scénarios** — possibilité de définir des paires `nom=valeur` transmises à Jeedom lors du déclenchement d'un scénario.
- **Error Boundary** — chaque widget est isolé dans un `WidgetErrorBoundary`. En cas de crash, une carte d'erreur s'affiche avec bouton "Réessayer" sans affecter le reste du tableau de bord.

### Performances
- **React.memo** appliqué sur `SortableWidget`, `InfoWidget`, `ActionWidget`, `WidgetCard` — les widgets ne se re-rendent que si leurs données propres changent (comparateur personnalisé sur les IDs de commandes).
- **Lazy loading caméra** — `CameraWidget` utilise `IntersectionObserver` pour ne démarrer le flux / l'intervalle de rafraîchissement que lorsque le widget est visible dans le viewport.

### SEO & PWA
- Balises meta complètes (`description`, `keywords`, Open Graph, Twitter Card) sur chaque page.
- `manifest.json` et `sitemap.xml` mis à jour.
- Intégration `react-helmet-async` pour la gestion dynamique des meta.

### Sécurité
- Correction de la CVE high sur `serialize-javascript` — forcé en `>=7.0.3` via `overrides` npm sans impacter `vite-plugin-pwa`.

### Documentation
- README entièrement reécrit pour la page GitHub : captures, liste des fonctionnalités, guide d'installation, FAQ.

### Corrections de bugs
- Thermostat : les IDs de commandes (`currentTempCmdId`, `setpointCmdId`, `stateCmdId`, `modeInfoCmdId`) sont maintenant inclus dans `refreshWidgetValues`.
- WidgetEditorModal : correction d'une erreur JSX (fragment manquant dans la branche ternaire du bloc scénario).
- TypeScript : correction du typage de `setChartPeriod` (`useState<string>` au lieu de l'union).

---

## [0.8.3] — 2026-03-15

### Corrections
- Hauteur minimale des lignes de la grille fixée à 140px (`auto-rows-[minmax(140px,auto)]`) pour corriger l'affichage des widgets larges (graphiques).

---

## [0.8.2] — 2026-03-10

### Fonctionnalités
- Support du layout React Grid Layout (glisser-déposer + redimensionnement libre).
- Widget météo.
- Gestion des favoris.

---

## [0.8.0] — 2026-02-20

### Fonctionnalités majeures
- Mode proxy intégré (serveur Express) pour contourner les restrictions CORS.
- Support WebSocket Jeedom pour les mises à jour temps réel.
- Cache service pour les données historiques (graphiques).
- Widget scénario avec bouton stop.
- Widget caméra (snapshot et flux MJPEG).
- Widget graphique (historique Recharts).
- Widget thermostat basique.

---

## [0.7.0] — 2026-01-15

### Version initiale publique
- Tableau de bord configurable avec widgets action, toggle, info.
- Connexion à l'API Jeedom (REST + JSON-RPC).
- Thème sombre, responsive, PWA.
