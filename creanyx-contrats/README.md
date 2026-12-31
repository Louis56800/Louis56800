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

## Aujourd'hui, affaires en cours, devis

- **Aujourd'hui** (page d'accueil) : une carte par affaire qui attend une action, la plus urgente en premier, avec le bouton qui la fait avancer. « Plus tard » la fait revenir un autre jour. En dessous : ce qui avance tout seul (« À suivre »), puis les chiffres, les prochaines représentations, les échéances et l'activité récente. Les règles sont dans `aFaire()` (`assets/js/affaires.js`) :
  - contrat non signé à moins de 14 jours de la représentation, à renvoyer, à envoyer après l'accord du client, modification demandée, lien de signature qui expire, règlement en retard ;
  - question sur un devis, devis accepté, à terminer, expiré, ou sans réponse après la dernière relance ;
  - demandes du site et des programmateurs, contacts ajoutés à la main ;
  - documents administratifs, tirs, tâche automatique arrêtée, conseils de la semaine.
- **Affaires en cours** : quatre étapes (contact, devis, accepté, contrat) avec le montant de chacune, et l'ajout d'un contact reçu par téléphone ou par e-mail. La loupe cherche un client, un spectacle, un lieu ou un numéro.
- **Devis** : rempli depuis la demande du site, numéroté `D-AAAA-NNN`, envoyé par e-mail avec un lien secret. Le client le lit, le télécharge en PDF, pose une question, l'accepte ou ne donne pas suite (`/contrat/devis/#<jeton-secret>`).
  - Total calculé par le serveur ; chaque envoi a sa version ; l'accord est figé avec sa preuve (nom, qualité, date, empreinte).
  - Relances 3 et 10 jours après l'envoi, entre 8 h et 20 h, arrêtées dès que le client répond ou que vous cliquez « Il a répondu ».
  - Un devis accepté remplit le contrat, sans rien recopier.
- Sur téléphone, le menu est en bas de l'écran ; « Plus » ouvre Commercial, Site, Outils et Réglages.

## Contrats de test, archives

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
  - l'archivage se déclenche une fois par jour à l'ouverture d'« Aujourd'hui », ou à la main dans **Contrats → Archives** ;
  - depuis les archives, vous pouvez consulter un contrat, retélécharger le PDF signé ou télécharger le ZIP de l'année.

## Commercial, catalogue, documents

- **Conseils du mois** (**Commercial**) : quoi proposer, à qui et quand, d'après une étude du marché par type de client (38 types : mairies, collèges et lycées, comités des fêtes, CSE, châteaux, campings, EHPAD, wedding planners…).
  - Chaque conseil indique sa fiabilité : **sourcé** (texte officiel ou étude citée), **usage du secteur**, **estimation à confirmer**.
  - **Cette semaine** (premier onglet) : clients de l'an dernier à rappeler, marchés publics qui se terminent, envois prévus au calendrier avec leur liste et leur date limite, structures prêtes à contacter. Un envoi se coche tout seul dès que ses liens reçoivent assez de visites (0,5 % de la liste, 3 au moins) ; « C'est envoyé » le note à la main, et les résultats se complètent alors dans Chances. **Ce que vos courriers ont rapporté** : sur un an, les visites, demandes, devis et contrats signés de chaque courrier (code `?c=` de ses liens, espace programmateur créé depuis le conseil, ou courrier choisi en ajoutant un contact).
  - **Qui contacter** : compagnies dont la licence se termine, est refusée ou en attente, nouveaux organisateurs, communes qui refont une fête. L'outil relit les registres publics, trouve l'adresse e-mail publiée par chaque structure, dit à quel point elle est sûre, puis prépare le message et le fichier pour CyberMailer (code dans `app/lib/radar.php`).
  - « Préparer le mailing et la relance » : texte du mailing et de la relance (J+N) prêts à copier dans votre outil d'envoi (CyberMailer). Le lien mène à la page du site qui correspond au conseil, ou à un espace programmateur créé en un clic.
  - **Calendrier** sur 12 mois et fiches **Types de clients** (qui décide, budget, délai, temps forts, quoi proposer).
  - **Vos chiffres par type de client** : délai médian signature → représentation, hors contrats de dernière minute (indicatif : certaines mairies signent tard même quand elles décident tôt).
  - **Clients à recontacter** : représentation il y a environ un an, pas encore reprogrammée.
- **Catalogue → Prestations du site** : import des spectacles, de la pyrotechnie et de la location de costumes depuis creanyx.fr (texte, photos, vidéos). Vous complétez le prix « à partir de », la durée, les besoins techniques et la fiche technique ; ces informations sont conservées à chaque mise à jour. Les créations sur mesure s'ajoutent à la main. Une prestation importée remplit le contrat en un clic.
- **Site → Prestations → « Changer plusieurs prix »** : collez une liste « Nom ; prix » ; l'ancien et le nouveau prix s'affichent avant d'enregistrer.
- **Espaces programmateurs** : page privée (lien secret) présentant une sélection de prestations, avec prix « à partir de » (mention VHR et nombre de jours), vidéos, photos et fiches techniques, et un bouton « Je suis intéressé(e) ». Vous voyez le nombre de consultations ; chaque demande vous est notifiée par e-mail et devient un contrat pré-rempli en un clic.
- **Réglages → Documents administratifs** (coffre-fort) : licences, assurance, attestation de vigilance URSSAF, Kbis, fiches techniques, RIB. Alerte avant échéance dans « Aujourd'hui ». Les documents partagés sont proposés au client sur sa page de signature : l'assurance avec tous les contrats, la vigilance et le Kbis à partir de 5 000 € HT, la fiche technique avec sa prestation. Un document expiré n'est jamais transmis.
- Champ **Type de client** sur chaque contrat (deviné d'après le nom de l'organisateur).

## Outils

- **Tarifs minimum** : salaires minimaux bruts de la convention collective du spectacle vivant privé (IDCC 3090, annexe 4 « spectacles en tournée », grille au 1er septembre 2026), avec liens vers le texte officiel. Techniciens : journée de 8 h ; artistes : cachet par représentation (un cachet = 12 h pour France Travail). Le net et le coût employeur sont estimés, puis **calés sur un vrai bulletin Movinmotion** (bouton « Caler… » : brut, net, coût total). Alerte 13 mois après la date d'effet : la grille est dans `app/lib/tarifs.php` (à mettre à jour à chaque avenant « salaires »).
- **Marchés publics** : recherche quotidienne dans le BOAMP (données ouvertes de la DILA) sur vos mots-clés et départements, mots à exclure, e-mail quand il y a de nouveaux avis, statuts Nouveau / Intéressant / Ignoré. Réglages dans l'onglet ; code dans `app/lib/veille.php`.
- **Pyrotechnie** : un dossier par tir (créé en un clic depuis un contrat de feu d'artifice), échéancier (volet 1 à l'organisateur, mairie et préfecture 1 mois avant, équipe et certificats 5 jours avant), alertes dans « Aujourd'hui » et rappel par e-mail, **Cerfa 14098*02 officiel pré-rempli** (PDF), liste de l'équipe de tir, message prêt pour l'organisateur. Vos informations de prestataire (volet 2 : fournisseurs, dépôts, assurance, équipe) sont saisies une fois. Le coffre-fort accepte les certificats F4/T2, agréments préfectoraux et certificat de conseiller sécurité transport, avec alerte avant échéance.

## Signatures (Outils → Signatures : documents autres que les contrats)

Module à part, en plus des contrats (rien ne change pour eux) : contrat Moving Motion, documents pour les salariés, feuilles de présence…

1. **Outils → Signatures → + Faire signer des documents**. Donnez un titre et ajoutez un ou plusieurs PDF (jusqu'à 10 par envoi, 15 Mo chacun). Pour un document Word : Fichier → Enregistrer sous → PDF.
2. Ajoutez les signataires (nom, e-mail, qualité). Cochez « Je signe aussi (CREANYX) » si vous devez signer.
3. Placez les zones : choisissez le signataire, puis le type de zone (signature, paraphe, date, nom, texte, case à cocher), et cliquez sur la page. Faites glisser une zone pour la déplacer, tirez son coin pour l'agrandir. **Parapher toutes les pages** ajoute un paraphe en bas à droite de chaque page de chaque document.
4. **Envoyer pour signature** : chaque signataire reçoit un lien par e-mail (vous en recevez une copie cachée, case cochée par défaut). Il lit les documents, remplit ses zones (une seule signature et un seul paraphe, reportés partout ; il peut les **dessiner** ou choisir une **signature toute faite** à partir de son nom, en 3 styles), puis confirme avec un **code à 6 chiffres reçu par e-mail**.
5. Vous signez depuis le suivi (« ✍︎ Signer maintenant »), sans code puisque vous êtes connecté.
6. Quand tout le monde a signé, chacun reçoit les PDF signés ; vous les téléchargez depuis le suivi. Chaque PDF signé porte une mention en bas de page et un **certificat** en dernière page (empreinte SHA-256 de l'original, e-mail, heure de validation du code, adresse IP, navigateur, signatures).

Relances automatiques comme pour les contrats ; liens valables 60 jours. Les documents envoyés ne peuvent plus être modifiés, et un envoi signé ne peut pas être supprimé (sauf envoi test).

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
9. **Tâche planifiée** (copie de la base, relances, marchés publics, structures à contacter et leurs adresses) : hPanel → Avancé → **Tâches Cron** → type **Personnalisé**, toutes les heures, avec la commande affichée dans Réglages (`/usr/bin/php …/contrat/cron.php`, ou `wget` sur l'adresse secrète). Le type « PHP » ajoute lui-même `/usr/bin/php` et le dossier du compte : la commande complète y serait fausse.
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
- Toutes les heures, la tâche planifiée copie la base dans `creanyx-contrats-data/copies/`, à côté de `public_html` : une copie par jour et par version des tables, gardée 7 jours. Pour en remettre une : supprimer `contrats.sqlite`, `contrats.sqlite-wal` et `contrats.sqlite-shm`, puis mettre la copie à leur place sous le nom `contrats.sqlite`.
- Les sauvegardes Hostinger incluent aussi le dossier `creanyx-contrats-data`.

## Mise en ligne du site public

Le site WordPress reste en place et intact tant que la bascule (étape 3) n'est pas décidée.

**1. Préproduction (sans risque)** : hPanel → Domaines → **Sous-domaines** → créer `preprod.creanyx.fr` avec le dossier proposé (`public_html/preprod`), puis activer son SSL (hPanel → Sécurité → SSL). Dans ce dossier, importer et extraire `creanyx-site.zip`. Ne copiez pas de dossier `contrat` dans `preprod` : il y aurait une seconde base, vide. Si la préproduction affiche « Site en maintenance », l'outil de `public_html/contrat` est d'une version sans le module site : mettez-le à jour (ci-dessus). Le site trouve seul l'outil dans `public_html/contrat` et n'est jamais indexé par Google (adresse en `preprod.`). `config.php` (modèle `config.example.php`) ne sert que si le dossier du sous-domaine est ailleurs.

**2. Vérifications sur la préproduction** :
- créer un devis de test et un message de contact : l'e-mail arrive et la demande apparaît dans **Affaires → Contact** ;
- relire les pages légales et remplir chaque mention surlignée « à compléter » (**Site → Réglages**) ;
- ouvrir quelques anciennes adresses (`/category/…`, ancienne fiche de spectacle) : elles doivent mener à la nouvelle page.

**3. Bascule (le jour choisi)** :
1. hPanel → Fichiers → **Sauvegardes** : créer une sauvegarde complète.
2. Dans `public_html`, créer un dossier `ancien-wordpress` et y **déplacer** (sans supprimer) les fichiers WordPress, `.htaccess` et `index.php` compris. Ne pas toucher au dossier `contrat`.
3. Importer `creanyx-site.zip` dans `public_html` et l'extraire. Ne pas créer de `config.php` en production.
4. Ouvrir https://creanyx.fr, faire un devis de test, puis déclarer `https://creanyx.fr/sitemap.xml` dans Google Search Console.
5. Refermer la préproduction : elle garde l'ancien code et lit la vraie base. Dans `public_html/preprod/.htaccess`, ne laisser que ces trois lignes (pour la rouvrir, remettre `site/.htaccess`) :
   ```
   Options -Indexes
   RewriteEngine On
   RewriteRule ^(.*)$ https://creanyx.fr/$1 [L,R=302]
   ```

**Retour arrière (moins de 5 minutes)** : supprimer les fichiers du nouveau site dans `public_html` (sauf `contrat`), puis remettre ceux de `ancien-wordpress` à leur place. L'outil et ses données ne bougent pas. En dernier recours : restaurer la sauvegarde de l'étape 3.1.

**Mettre à jour le site public** : `build.sh` range l'affichage dans `inc/<version>/` et `assets/<version>/`. Le serveur garde chaque fichier PHP 60 s en mémoire : attendre 65 s et ouvrir une page entre chaque étape.
1. Les deux dossiers de la version, les nouvelles images et polices, puis `contrat/lib/site.php`. Rien ne change encore à l'écran.
2. `contrat/lib/db.php` : la base se met à jour à la première visite.
3. `index.php` : le site bascule.
4. `contrat/lib/site-content.php`, puis le reste de `contrat/`.

Pour revenir en arrière : remettre l'ancien `index.php`, puis l'ancien `site-content.php`. Ne supprimer un ancien dossier de version qu'une fois la nouvelle jugée bonne.

**Après la bascule** : pendant la première semaine, regarder chaque jour **Site → Statistiques** (pages vues, étapes du créateur de devis, demandes) et les e-mails de demande. Une page en erreur affiche un message sobre ; le détail est noté dans le journal d'erreurs PHP de l'hébergement.

## Structure

```
app/                        → devient public_html/contrat
  index.html                page de signature (clients)
  gestion/                  espace de gestion (renommé avec un nom secret par build.sh)
  api.php                   API (authentification, données, signatures, e-mails)
  agenda.php                abonnement agenda (.ics), protégé par clé
  cron.php                  tâche planifiée : copie de la base, relances et archivage
  doc.php                   téléchargement des documents du coffre-fort (session, lien client ou espace)
  programmation/            espace programmateur (page publique, lien secret)
  devis/                    page du devis, côté client (lien secret)
  lib/conseils.php          BASE DE CONSEILS : types de clients, calendrier, mailings et relances, sources
  lib/chances.php           CHANCES DE RÉUSSITE : données de marché, facteurs notés, calcul et recalage par vos résultats
  lib/catalog.php           import des prestations depuis le site WordPress
  lib/vault.php             coffre-fort : types de documents, échéances, partage
  lib/tarifs.php            TARIFS MINIMUM (grille IDCC 3090 annexe 4, à mettre à jour chaque année)
  lib/veille.php            veille des marchés publics (BOAMP)
  lib/radar.php             QUI CONTACTER : registres publics, recherche des adresses, messages et fichier pour CyberMailer
  lib/pyro.php              dossiers de tir pyrotechnique : échéancier, alertes
  lib/devis.php             devis : numéro, total, envoi, relances, accord du client ; dossier interne d'une date
  lib/suite.php             gagner plus avec une date signée : communes autour, remerciement, espace privé d'une compagnie
  compagnie/                page à lien privé d'une compagnie (assets/js/compagnie.js) ; côté gestion : assets/js/suite.js
  assets/js/affaires.js     « Aujourd'hui » et « Affaires en cours »
  assets/js/devis*.js       calcul du devis, saisie, page du client, PDF
  assets/js/outils.js       onglet Outils (tarifs, marchés, pyrotechnie, remplissage du Cerfa)
  assets/cerfa/             Cerfa 14098*02 officiel (formulaire remplissable)
  lib/esign.php             signatures de documents PDF : envois, signataires, codes par e-mail, relances
  esign-file.php            téléchargement des PDF originaux (session ou lien du signataire)
  signer/                   page de signature des documents (lien secret)
  assets/js/esign-*.js      éditeur de zones, page du signataire, PDF signé et certificat
  assets/fonts/             polices des signatures toutes faites (licence OFL)
  assets/vendor/            pdf.js (Apache-2.0) et pdf-lib (MIT), licences jointes
  lib/                      code PHP interne (inaccessible depuis le web)
  assets/js/contract.js     TEXTE DU CONTRAT (articles) et calculs
build.sh                    fabrique l'archive à installer
tests/contrat.mjs           texte du contrat et contrôles avant envoi (sans navigateur, moins d'une seconde)
tests/affaires.mjs, devis.mjs, dossier.mjs  actions du jour, devis, coût d'une date et facture (sans navigateur)
tests/base.mjs              copie horaire de la base (sans navigateur)
tests/affiche.mjs           couleur des affiches, typographie, mise à jour des fiches (sans navigateur)
tests/guides.mjs            pages de référencement : liens, tableaux, tests à questions, articles programmés (sans navigateur)
tests/suite.mjs             communes autour d'une date, après le spectacle, espace d'une compagnie (sans navigateur)
tests/e2e.mjs               test complet (installation, Face ID virtuel, contrat, signature, e-mails, avenants, import, coffre-fort, espaces)
tests/e2e-esign.mjs        test du module Signatures (2 PDF, zones, iPhone, code par e-mail, PDF signés)
tests/e2e-outils.mjs        test de l'onglet Outils (faux BOAMP, Cerfa rempli vérifié champ par champ)
tests/e2e-radar.mjs         test de « Qui contacter » et « Cette semaine » (faux registres, faux sites)
tests/e2e-devis.mjs         test des devis, d'« Aujourd'hui », des affaires en cours et du menu sur téléphone
tests/pentest.mjs           test d'intrusion (69 contrôles, voir SECURITE.md)
ANALYSE-JURIDIQUE.md        analyse des anciens contrats et améliorations
```

## Modifier le texte du contrat

Tous les articles sont dans `app/assets/js/contract.js`, fonction `buildContract`. Chaque paragraphe est une ligne `{ p: '…' }` ; `**texte**` met en gras.

## Mettre à jour la base de conseils

Tout est dans `app/lib/conseils.php` : `conseils_segments()` (types de clients), `conseils_actions()` (quand agir, quoi proposer, mailing et relance ; `{annee}`, `{lien}` et `{signature}` sont remplacés automatiquement ; `page` = page du site où mène `{lien}`, par défaut `/spectacles/`) et `conseils_sources()`. Changez `CONSEILS_VERSION` après une révision.

### Calendrier d'envoi

`conseils_calendrier()` dans `app/lib/conseils.php` : quoi envoyer, à qui, quand (étapes de l'onglet « Cette semaine »). Les listes correspondantes sont fabriquées par `prospection/plan_envoi.sh` et rangées dans le Drive privé ; à refaire avant chaque semestre, en mettant à jour le nombre de contacts de chaque étape.

À l'import dans CyberMailer : `salutation` va dans Prénom, `commune` dans Nom et `company` dans Entreprise. Les messages aux mairies et aux comités commencent alors par le nom officiel de la commune (`{{nom|…}}` dans l'objet). N'utilisez jamais `{{entreprise}}` : beaucoup de noms sont en majuscules ou mal écrits.

Chaque liste a une colonne `origine` : le RGPD oblige à pouvoir dire d'où vient une adresse. Les adresses de personnes connues seulement par un fichier du Drive dont l'origine est inconnue (`SANS_ORIGINE` dans `prospection/zone.py`) vont dans l'onglet « À part (ne pas envoyer) ».

### Dates limites

Chaque conseil indique « ⏰ À envoyer avant le … » : `conseils_limites()` dans `app/lib/conseils.php` (mois et jour, ou fin du mois d'envoi), avec la raison, la fiabilité et les sources. À revoir chaque année (dates de la Nuit des musées, des Journées du patrimoine, des Nuits de la lecture).

### Chances de réussite

Chaque conseil affiche « 🎯 X % » : la probabilité d'obtenir au moins un contrat en contactant N structures (N réglable dans Commercial → Chances, 100 par défaut).
Calcul (`app/lib/chances.php`) : taux de réponse (3,4 %, benchmarks de prospection B2B) × demande de devis (50 %, estimation) × signature (22 %, repère PME),
chaque étape étant ajustée par cinq notes de 1 à 5 par type de client (besoin récurrent, accès au décideur, adéquation, budget, concurrence) justifiées et sourcées dans `chances_marche()`.
Les résultats réels saisis dans l'onglet Chances (table `campaigns`) recalent le modèle : globalement par étape, puis conseil par conseil (mise à jour bayésienne).

## Tests

```
ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
node tests/e2e.mjs /tmp/crx/out
# sans serveur ni navigateur : texte du contrat, calcul des devis, actions du jour
node tests/contrat.mjs && node tests/devis.mjs && node tests/affaires.mjs && node tests/dossier.mjs && node tests/base.mjs && node tests/affiche.mjs
# module Signatures (base vierge ; PDFLIB = chemin de pdf-lib.esm.js pour fabriquer les PDF de test)
PDFLIB=…/pdf-lib.esm.js node tests/e2e-esign.mjs /tmp/crx/out
```
