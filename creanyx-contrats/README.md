# CREANYX – Contrats de cession

Outil web (iPhone, iPad, PC) hébergé directement sur **creanyx.fr** (Hostinger) : rédaction des contrats de cession, PDF avec logo et signature CREANYX, signature en ligne par le client via un lien secret.

- **Espace de gestion** (vous seul) : `https://creanyx.fr/contrat/<nom-secret>/`, protégé par **mot de passe + Face ID / Touch ID / Windows Hello**.
- **Page client** : `https://creanyx.fr/contrat/#<jeton-secret>`.
- Aucun compte externe : PHP + une base SQLite (un seul fichier) sur votre hébergement.

## Fonctions

- Formulaire guidé en 7 étapes : organisateur (entreprise, association ou collectivité publique), prestation, date/lieu/technique, prix, défraiements, annulation, clauses.
- Calculs automatiques : jour de la semaine, échéance (30 jours ou 30 jours fin de mois ; 30 jours imposés pour le public), dates d'annulation, prix en lettres.
- Clauses adaptées au type de client : Chorus Pro, pénalités légales, tribunal compétent.
- Aperçu en direct, PDF avec logo et signature CREANYX apposés automatiquement.
- Catalogue de prestations et carnet clients.
- Signature électronique :
  - lien secret ;
  - le client signe au doigt ou à la souris ;
  - certificat de preuve dans le PDF (horodatage, IP, navigateur, empreinte SHA-256) ;
  - le client peut demander une modification depuis le lien ; vous renvoyez une nouvelle version et l'ancien lien est désactivé.
- **Plusieurs signataires** : représentant de l'organisateur + 2e signataire (ex. maire et régisseur) ou partie intervenante (contrat tripartite avec un partenaire). Chacun reçoit son propre lien ; le document est signé quand tous ont signé. Le PDF comporte un bloc de signature et une section de certificat par signataire.
- **Avenants** : une fois le contrat signé, « Rédiger un avenant » ; vous modifiez les éléments concernés et l'avenant n°1, 2… est rédigé automatiquement (« nouveau » au lieu de « ancien », échéance et dates d'annulation recalculées). Le contrat signé reste intact ; chaque document signé a son PDF.
- **Envoi automatique par e-mail** depuis votre adresse @creanyx.fr (SMTP Hostinger), avec copie cachée à vous-même, et **relances automatiques** des signataires (délai, intervalle et nombre réglables ; texte différent si le lien a déjà été ouvert ; arrêt à la signature, à l'expiration ou à la date de représentation).
- **Agenda** : abonnement .ics (Calendrier iPhone/iPad/Mac, Outlook, Google) de toutes les représentations envoyées ou signées, mis à jour automatiquement.
- **Export CSV** pour la comptabilité (Time, Excel, Numbers) : contrats signés par année, montants, échéances, signataires.
- E-mail de notification quand un signataire signe ou demande une modification.

## Vue d'ensemble, contrats de test, archives

- **Vue d'ensemble** (page d'accueil) :
  - indicateurs : contrats signés dans l'année, en attente de signature, représentations à 30 jours, délai moyen de signature ;
  - liste **À traiter**, triée par urgence ;
  - histogramme des montants signés par mois ;
  - prochaines représentations, échéances de paiement, activité récente.
- **Alertes automatiques** :
  - représentation dans moins de 14 jours alors que le contrat n'est pas signé ;
  - modification demandée par le client ;
  - contrat à renvoyer ;
  - lien qui expire bientôt ;
  - lien jamais ouvert après 3 jours, ou ouvert mais non signé après 5 jours ;
  - brouillon proche de la date ;
  - échéance de paiement dépassée.
- **Contrats de test** (bouton 🧪) :
  - référence `TEST-AAAA-NNN` ;
  - filigrane « SPÉCIMEN » sur l'aperçu, le PDF et la page client ;
  - exclus des statistiques ;
  - supprimables même signés, et supprimés automatiquement après un an ;
  - un contrat réel ne peut plus passer en test une fois envoyé.
- **Archivage annuel** :
  - un contrat dont la dernière représentation date de plus d'un an est déplacé dans `contrats-AAAA.zip`, une archive par année de représentation, rangée à côté de la base ;
  - chaque archive contient le JSON complet de chaque contrat : données, versions envoyées, preuves de signature, demandes de modification ;
  - l'archive est relue et vérifiée avant que le contrat soit retiré de la base active ;
  - l'archivage se déclenche une fois par jour à l'ouverture de la vue d'ensemble, ou à la main dans **Contrats → Archives** ;
  - depuis les archives, vous pouvez consulter un contrat, retélécharger le PDF signé ou télécharger le ZIP de l'année.

## Sécurité

| Protection | Détail |
|---|---|
| Adresse cachée | L'espace de gestion est dans un dossier au nom aléatoire, non indexé (noindex) |
| 1er facteur | Mot de passe (12 caractères minimum), chiffré (bcrypt) |
| 2e facteur | Clé d'accès WebAuthn : Face ID / Touch ID (iPhone, iPad, Mac), Windows Hello (PC), ou iPhone utilisé à côté du PC en scannant un QR code |
| Secours | 8 codes à usage unique, si tous les appareils sont perdus |
| Anti-intrusion | Blocage 15 min après 5 échecs ; blocage global après 30 échecs/heure |
| Session | Cookie sécurisé (HttpOnly, SameSite=Strict) ; déconnexion après 4 h d'inactivité, 24 h maximum |
| Installation | Protégée par un code d'installation à usage unique |
| Données | Base SQLite stockée **hors de `public_html`** quand c'est possible ; sinon dossier protégé |
| Contrats signés | Figés en base par des déclencheurs : ni modification, ni suppression |
| Clients | Chaque signataire n'accède qu'à son document, via un jeton personnel aléatoire de 192 bits ; lien valable 60 jours ; les preuves des autres signataires ne sont visibles qu'une fois le document entièrement signé |
| Boîte e-mail | Mot de passe SMTP chiffré (AES-256-GCM, clé stockée à part dans le dossier de données), jamais renvoyé au navigateur |
| Agenda, tâche planifiée | Accessibles uniquement avec une clé secrète (renouvelable dans Réglages) |

## Installation sur Hostinger (≈ 10 minutes)

Prérequis : l'archive `creanyx-contrat.zip` et le **code d'installation** (fournis séparément, générés par `./build.sh`).

1. **hPanel → Sites web → creanyx.fr → Gestionnaire de fichiers**, ouvrez `public_html` (vous y voyez les fichiers WordPress : `wp-admin`, `wp-content`…).
2. **Importer** `creanyx-contrat.zip`, puis clic droit → **Extraire** dans `public_html`. Un dossier `contrat` apparaît. Supprimez ensuite le fichier zip.
3. Vérifiez que **PHP 8.1 ou plus** est actif (hPanel → Avancé → Configuration PHP). PHP 8.2 ou 8.3 est recommandé.
4. Vérifiez que le **SSL** est actif (hPanel → Sécurité → SSL) : Face ID exige le HTTPS.
5. Ouvrez l'adresse de l'espace de gestion, de préférence **sur votre iPhone** :
   - saisissez le code d'installation et choisissez votre mot de passe ;
   - **notez les 8 codes de secours** ;
   - touchez « Activer Face ID ».
6. Sur l'iPad (s'il n'est pas sur le même compte iCloud) et sur le PC, connectez-vous puis allez dans **Réglages → Sécurité → Ajouter cet appareil**.
7. Dans **Réglages**, vérifiez l'adresse de CREANYX et indiquez un **e-mail de notification**.
8. **Réglages → E-mails et relances** : adresse @creanyx.fr et mot de passe de la boîte (serveur `smtp.hostinger.com`, port 465, SSL), puis « Envoyer un e-mail de test ».
9. **Tâche planifiée** (pour les relances même sans ouvrir l'outil) : hPanel → Avancé → **Tâches Cron** → toutes les heures, avec la commande affichée dans Réglages (`/usr/bin/php …/contrat/cron.php`, ou `wget` sur l'adresse secrète).
10. **Réglages → Agenda** : « S'abonner sur cet appareil » sur l'iPhone.

WordPress n'est pas modifié : un dossier réel dans `public_html` est servi directement, avant WordPress.

### Installer comme une application

- iPhone/iPad : Safari → Partager → **Sur l'écran d'accueil**.
- PC : Chrome/Edge → icône « Installer » dans la barre d'adresse.

### Mettre à jour l'outil

1. Régénérez l'archive avec le même nom de dossier : `ADMIN_SLUG=espace-xxxx ./build.sh`.
2. Importez le ZIP dans `public_html`, puis extrayez-le en **remplaçant** les fichiers existants.
3. Ne supprimez jamais un éventuel dossier `contrat/data/`.

La base de données et les archives sont conservées, car elles se trouvent hors du dossier. Le schéma de la base est mis à jour automatiquement.

### Sauvegarde

- **Réglages → Sauvegarde → Exporter** télécharge toutes les données (JSON).
- Les sauvegardes Hostinger incluent aussi le fichier `creanyx-contrats-data/contrats.sqlite`, situé à côté de `public_html`.

## Structure

```
app/                        → devient public_html/contrat
  index.html                page de signature (clients)
  gestion/                  espace de gestion (renommé avec un nom secret par build.sh)
  api.php                   API (authentification, données, signatures, e-mails)
  agenda.php                abonnement agenda (.ics), protégé par clé
  cron.php                  tâche planifiée : relances et archivage
  lib/                      code PHP interne (inaccessible depuis le web)
  assets/js/contract.js     TEXTE DU CONTRAT (articles) et calculs
build.sh                    fabrique l'archive à installer
tests/e2e.mjs               test complet (installation, Face ID virtuel, contrat, signature, e-mails, avenants)
tests/pentest.mjs           test d'intrusion (50 contrôles, voir SECURITE.md)
ANALYSE-JURIDIQUE.md        analyse des anciens contrats et améliorations
```

## Modifier le texte du contrat

Tous les articles sont dans `app/assets/js/contract.js`, fonction `buildContract`. Chaque paragraphe est une ligne `{ p: '…' }` ; `**texte**` met en gras.

## Tests

```
ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
node tests/e2e.mjs /tmp/crx
```
