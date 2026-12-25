# Audit de sécurité et test d'intrusion – outil de contrats CREANYX

Date : 5 décembre 2026. Version auditée : contrats v5 (chances de réussite, e-mails, relances, agenda, avenants, signataires multiples, export CSV, coffre-fort, espaces programmateurs, import du site).

## Méthode

1. **Revue du code** de chaque point d'entrée (`api.php`, `agenda.php`, `cron.php`, `doc.php`), des modules internes (`lib/`) et du code exécuté dans le navigateur.
2. **Test d'intrusion automatisé** (`tests/pentest.mjs`, 69 contrôles) contre une installation **Apache + PHP 8.3 avec les règles `.htaccess` actives**, dans la même configuration que chez Hostinger : site dans `public_html/contrat`, base de données à côté de `public_html`.
3. **Test fonctionnel complet** (`tests/e2e.mjs`) rejoué sous Apache avec la politique de sécurité du contenu (CSP) stricte, pour vérifier qu'elle ne casse rien (PDF, Face ID, signature, espace programmateur, photos et vidéos importées).

## Résultat : 69/69 contrôles réussis

| Domaine | Contrôles |
|---|---|
| Fichiers sensibles | code PHP interne, empreinte du code d'installation, base SQLite, clé de chiffrement, `.htaccess`, listings de dossiers : tous inaccessibles (403/404) |
| En-têtes | CSP stricte (aucun script externe ni inline), anti-iframe, nosniff, no-referrer, noindex, HSTS en HTTPS |
| Authentification | 52 actions de gestion refusées sans session ; mot de passe seul insuffisant (Face ID / Windows Hello obligatoire) ; assertion WebAuthn forgée refusée ; réinstallation impossible |
| Session | identifiant régénéré à la connexion (pas de fixation) ; cookie HttpOnly, SameSite=Strict, limité à `/contrat/` |
| CSRF | requêtes d'un autre site bloquées (en-tête personnalisé + SameSite=Strict) |
| Force brute | blocage après 5 échecs par IP (15 min), y compris pour le bon mot de passe pendant le blocage ; blocage global après 30 échecs/heure |
| XSS | balises piégées dans tous les champs du contrat, des signataires, de la signature et des demandes de modification : rien exécuté (gestion, page client, aperçu) |
| Signature | empreinte SHA-256 vérifiée ; images SVG, faux PNG, images trop lourdes refusées ; double signature refusée ; jetons invalides / injection SQL sans effet |
| Confidentialité | aucun jeton divulgué ; preuves (IP, navigateur, image) d'un signataire invisibles des autres avant signature complète ; e-mail privé de notification jamais transmis au client ; mot de passe SMTP jamais renvoyé |
| E-mails | injection d'en-têtes impossible (objet, adresses) ; demandes de modification limitées à 20 par lien |
| Agenda / tâche planifiée | inaccessibles sans clé ; clé renouvelable (l'ancienne cesse de fonctionner) ; injection iCalendar neutralisée |
| Archives | traversée de répertoire impossible |
| Coffre-fort | fichiers inaccessibles directement (dossier hors `public_html`, `.htaccess`) ; `doc.php` ne sert rien sans session ni jeton valide ; un client ne reçoit que les documents partagés avec son contrat, jamais un document expiré ; contenu vérifié (PDF, JPEG, PNG, WebP seulement : faux PDF et SVG refusés) ; nom de fichier piégé neutralisé ; envoi trop lourd refusé ; nosniff et aucune mise en cache |
| Espace programmateur | jeton aléatoire de 192 bits ; seules les fiches techniques des prestations présentées sont téléchargeables ; notes internes et réglages jamais transmis ; lien désactivable (page et fiches aussitôt inaccessibles) ; XSS dans titres, textes, catégories et demandes : rien exécuté |
| Demandes | champ piège à robots ; 10 demandes par heure au plus ; injection d'en-tête e-mail refusée ; prestation hors de l'espace ignorée |
| Import du site | seules les adresses http(s) sont acceptées (pas de `file://`, `gopher://`…) ; scripts et attributs du site retirés ; photos et vidéos du même domaine servies sous la CSP `'self'` |

## Failles trouvées et corrigées pendant l'audit

| # | Gravité | Constat | Correction |
|---|---|---|---|
| 1 | Moyenne | Pas de politique de sécurité du contenu (CSP) : une éventuelle faille XSS future n'aurait pas été bloquée par le navigateur. | CSP stricte ajoutée (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`…), ainsi que COOP et HSTS. Le seul gestionnaire inline (`onsubmit`) a été retiré. |
| 2 | Faible | L'adresse e-mail privée de notification était copiée dans le document figé envoyé au client (lisible par un client technicien). | Exclue du contenu envoyé. |
| 3 | Faible | Les erreurs serveur inattendues renvoyaient le message technique (chemins, types PHP). | Message générique ; détail uniquement dans le journal du serveur. Données mal formées : « Requête invalide ». |
| 4 | Faible | L'en-tête `Host` envoyé par le visiteur servait à l'adresse d'expédition de secours et pouvait être mémorisé. | L'adresse publique n'est mémorisée que depuis l'espace de gestion connecté ; expéditeur de secours tiré de la configuration. |
| 5 | Faible | Sous Apache, la règle de cache générale remplaçait le `no-store` des documents du coffre-fort par `no-cache` (en-têtes doublés). | Règle dédiée à `doc.php` dans `.htaccess` : `private, no-store`, en-têtes uniques. |

## Risques résiduels (acceptés, à connaître)

- **Lien de signature = clé** : toute personne en possession d'un lien peut signer à la place du destinataire (comme chez la plupart des services de signature simple). Les liens sont personnels, longs (192 bits), expirent après 60 jours, et l'adresse IP et le navigateur sont enregistrés. Une évolution possible : un code envoyé par e-mail ou SMS avant de signer (signature « avancée »).
- **Lien d'espace programmateur = accès à la sélection** : quiconque reçoit le lien (mailing transféré) voit la sélection, les prix « à partir de » et les fiches techniques, mais aucune donnée client. Désactivez le lien ou fixez une date d'expiration si besoin.
- **Base de conseils** : le dépôt de code étant public, l'étude de marché (`lib/conseils.php`) est lisible par tous. Rendez le dépôt privé si vous voulez la garder pour vous.
- **Blocage global** : 30 échecs de connexion en une heure, depuis n'importe où, bloquent aussi votre propre connexion pendant une heure. C'est un choix volontaire (protection contre une attaque distribuée).
- **Mot de passe de la boîte e-mail** : chiffré (AES-256-GCM) avec une clé stockée à part, dans le dossier de données. Cela protège contre la fuite de la base seule, pas contre une prise de contrôle complète de l'hébergement. Utilisez un mot de passe propre à cette boîte.
- **Sécurité de l'hébergement** : les mises à jour de PHP et du serveur, ainsi que le HTTPS, relèvent de Hostinger. Gardez PHP 8.2 ou 8.3 et le SSL actifs. Pensez aussi à WordPress : un WordPress compromis sur le même hébergement donnerait accès aux fichiers.
- **Option « Aucune » pour la sécurité SMTP** : à n'utiliser que pour des tests ; chez Hostinger, gardez SSL (465).

## Module Signatures (documents PDF)

- **Identité du signataire** : lien personnel (192 bits) **et** code à 6 chiffres envoyé par e-mail, valable 10 minutes, 5 essais, 45 s entre deux envois, 10 envois au plus. Le code est stocké haché (HMAC). Une fois validé, il donne une preuve valable 2 heures pour signer. Vous signez depuis votre session de gestion, sans code.
- **Intégrité** : l'empreinte SHA-256 de chaque PDF est calculée à l'envoi, vérifiée dans le navigateur du signataire et au moment de la signature, et reprise dans le certificat.
- **Gel en base** (déclencheurs SQLite) : documents figés dès l'envoi, signature enregistrée non modifiable, envoi signé non supprimable (sauf envoi test).
- **Fichiers** : stockés dans le dossier de données (accès web refusé), servis par `esign-file.php` seulement à la session de gestion ou au détenteur du lien, envoi en cours ou signé, `no-store`. Seuls les vrais PDF sont acceptés.
- **Limite connue** : le PDF signé est reconstruit dans le navigateur à partir de l'original et des preuves conservées ; il n'est pas scellé par un certificat numérique (signature électronique « simple » au sens d'eIDAS, renforcée par le code e-mail). Les envois de signatures ne sont pas encore inclus dans l'archivage annuel ZIP.

## Onglet Outils

- **Veille des marchés publics** : lecture de l'API publique du BOAMP (aucune donnée envoyée hormis les mots-clés). Réservée à la session de gestion et à la tâche planifiée.
- **Qui contacter** (`lib/radar.php`) : lecture de registres publics (licences, entreprises, annuaire des mairies, agenda des fêtes), puis des pages contact et mentions légales des sites trouvés. Rien d'autre que le nom ou le numéro cherché n'est envoyé.
  - Lecture d'un site : http ou https, port habituel, adresse IP publique seulement (contrôlée puis imposée à la connexion, à chaque redirection), 1,5 Mo et 8 s au plus. Les règles `robots.txt` du site sont respectées.
  - Données personnelles : uniquement des adresses professionnelles publiées, avec leur page d'origine. Les structures opposées à la prospection au répertoire de l'État sont écartées. « Ne plus contacter » efface l'adresse ; tout est effacé 3 ans après le dernier fichier.
- **Pyrotechnie** : le Cerfa est rempli dans le navigateur à partir du formulaire officiel stocké avec l'outil ; les dossiers restent dans la base, accessibles seulement depuis la gestion.

## Rejouer les tests

```
# Apache (ou php -S pour le test fonctionnel seul), base vierge
ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/srv/crx/build ./build.sh
BASE=http://localhost:8780/contrat/ DATA=/srv/crx/creanyx-contrats-data node tests/pentest.mjs
```
