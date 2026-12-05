# Audit de sécurité et test d'intrusion – outil de contrats CREANYX

Date : 5 décembre 2026. Version auditée : contrats v3 (e-mails, relances, agenda, avenants, signataires multiples, export CSV).

## Méthode

1. **Revue du code** de chaque point d'entrée (`api.php`, `agenda.php`, `cron.php`), des modules internes (`lib/`) et du code exécuté dans le navigateur.
2. **Test d'intrusion automatisé** (`tests/pentest.mjs`, 50 contrôles) contre une installation **Apache + PHP 8.3 avec les règles `.htaccess` actives**, dans la même configuration que chez Hostinger : site dans `public_html/contrat`, base de données à côté de `public_html`.
3. **Test fonctionnel complet** (`tests/e2e.mjs`) rejoué sous Apache avec la politique de sécurité du contenu (CSP) stricte, pour vérifier qu'elle ne casse rien (PDF, Face ID, signature).

## Résultat : 50/50 contrôles réussis

| Domaine | Contrôles |
|---|---|
| Fichiers sensibles | code PHP interne, empreinte du code d'installation, base SQLite, clé de chiffrement, `.htaccess`, listings de dossiers : tous inaccessibles (403/404) |
| En-têtes | CSP stricte (aucun script externe ni inline), anti-iframe, nosniff, no-referrer, noindex, HSTS en HTTPS |
| Authentification | 34 actions de gestion refusées sans session ; mot de passe seul insuffisant (Face ID / Windows Hello obligatoire) ; assertion WebAuthn forgée refusée ; réinstallation impossible |
| Session | identifiant régénéré à la connexion (pas de fixation) ; cookie HttpOnly, SameSite=Strict, limité à `/contrat/` |
| CSRF | requêtes d'un autre site bloquées (en-tête personnalisé + SameSite=Strict) |
| Force brute | blocage après 5 échecs par IP (15 min), y compris pour le bon mot de passe pendant le blocage ; blocage global après 30 échecs/heure |
| XSS | balises piégées dans tous les champs du contrat, des signataires, de la signature et des demandes de modification : rien exécuté (gestion, page client, aperçu) |
| Signature | empreinte SHA-256 vérifiée ; images SVG, faux PNG, images trop lourdes refusées ; double signature refusée ; jetons invalides / injection SQL sans effet |
| Confidentialité | aucun jeton divulgué ; preuves (IP, navigateur, image) d'un signataire invisibles des autres avant signature complète ; e-mail privé de notification jamais transmis au client ; mot de passe SMTP jamais renvoyé |
| E-mails | injection d'en-têtes impossible (objet, adresses) ; demandes de modification limitées à 20 par lien |
| Agenda / tâche planifiée | inaccessibles sans clé ; clé renouvelable (l'ancienne cesse de fonctionner) ; injection iCalendar neutralisée |
| Archives | traversée de répertoire impossible |

## Failles trouvées et corrigées pendant l'audit

| # | Gravité | Constat | Correction |
|---|---|---|---|
| 1 | Moyenne | Pas de politique de sécurité du contenu (CSP) : une éventuelle faille XSS future n'aurait pas été bloquée par le navigateur. | CSP stricte ajoutée (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`…), ainsi que COOP et HSTS. Le seul gestionnaire inline (`onsubmit`) a été retiré. |
| 2 | Faible | L'adresse e-mail privée de notification était copiée dans le document figé envoyé au client (lisible par un client technicien). | Exclue du contenu envoyé. |
| 3 | Faible | Les erreurs serveur inattendues renvoyaient le message technique (chemins, types PHP). | Message générique ; détail uniquement dans le journal du serveur. Données mal formées : « Requête invalide ». |
| 4 | Faible | L'en-tête `Host` envoyé par le visiteur servait à l'adresse d'expédition de secours et pouvait être mémorisé. | L'adresse publique n'est mémorisée que depuis l'espace de gestion connecté ; expéditeur de secours tiré de la configuration. |

## Risques résiduels (acceptés, à connaître)

- **Lien de signature = clé** : toute personne en possession d'un lien peut signer à la place du destinataire (comme chez la plupart des services de signature simple). Les liens sont personnels, longs (192 bits), expirent après 60 jours, et l'adresse IP et le navigateur sont enregistrés. Une évolution possible : un code envoyé par e-mail ou SMS avant de signer (signature « avancée »).
- **Blocage global** : 30 échecs de connexion en une heure, depuis n'importe où, bloquent aussi votre propre connexion pendant une heure. C'est un choix volontaire (protection contre une attaque distribuée).
- **Mot de passe de la boîte e-mail** : chiffré (AES-256-GCM) avec une clé stockée à part, dans le dossier de données. Cela protège contre la fuite de la base seule, pas contre une prise de contrôle complète de l'hébergement. Utilisez un mot de passe propre à cette boîte.
- **Sécurité de l'hébergement** : les mises à jour de PHP et du serveur, ainsi que le HTTPS, relèvent de Hostinger. Gardez PHP 8.2 ou 8.3 et le SSL actifs. Pensez aussi à WordPress : un WordPress compromis sur le même hébergement donnerait accès aux fichiers.
- **Option « Aucune » pour la sécurité SMTP** : à n'utiliser que pour des tests ; chez Hostinger, gardez SSL (465).

## Rejouer les tests

```
# Apache (ou php -S pour le test fonctionnel seul), base vierge
ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/srv/crx/build ./build.sh
BASE=http://localhost:8780/contrat/ DATA=/srv/crx/creanyx-contrats-data node tests/pentest.mjs
```
