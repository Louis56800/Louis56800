# CREANYX – Contrats de cession

Application web (iPhone, iPad, PC) pour rédiger les contrats de cession du droit d'exploitation d'un spectacle, produire le PDF avec le logo et la signature de CREANYX, et faire signer le client en ligne grâce à un lien secret.

## Fonctions

- **Formulaire guidé** en 7 étapes : organisateur (entreprise, association ou collectivité publique), prestation, date/lieu/technique, prix, défraiements, annulation, clauses.
- **Calculs automatiques** : jour de la semaine, échéance de paiement (30 jours ou 30 jours fin de mois ; 30 jours imposés pour le public), dates limites d'annulation, prix en lettres.
- **Clauses adaptées au type de client** : Chorus Pro et intérêts moratoires pour le public, pénalités L. 441-10 + 40 € pour le privé, tribunal compétent.
- **Aperçu en direct** et **PDF** avec logo + signature CREANYX apposés automatiquement.
- **Catalogue** de prestations réutilisables et **carnet clients** (les coordonnées d'un ancien client sont reprises).
- **Signature électronique** façon DocuSign :
  - lien secret à envoyer vous-même (e-mail pré-rédigé, copie, partage iPhone) ;
  - le client lit, signe au doigt/à la souris, coche son consentement, télécharge le PDF signé ;
  - le client peut **demander une modification** depuis le lien → vous modifiez → nouvelle version, l'ancien lien est désactivé ;
  - dossier de preuve en dernière page du PDF : horodatage, adresse IP, navigateur, empreinte SHA-256 ;
  - une version signée est figée en base (impossible à modifier ou supprimer).
- Suivi : brouillon, envoyé, consulté par le client, modification demandée, signé.

## Structure

```
app/                 site statique (aucune compilation nécessaire)
  index.html         application de gestion (vous)
  sign.html          page de signature (vos clients)
  config.js          ← à compléter avec les clés Supabase
  js/contract.js     TEXTE DU CONTRAT (articles) et calculs
supabase/schema.sql  base de données + sécurité, à exécuter une fois
tests/e2e.mjs        test automatique du parcours complet
ANALYSE-JURIDIQUE.md analyse de vos anciens contrats et changements apportés
```

## Essayer tout de suite (mode local)

Sans configuration, l'application fonctionne en **mode local** : les données restent dans le navigateur et les liens de signature ne marchent que sur le même appareil. C'est idéal pour tester.

```
cd creanyx-contrats/app && python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Mise en ligne (≈ 20 minutes, gratuit)

### 1. Base de données – Supabase

1. Créez un compte sur <https://supabase.com> puis **New project** (région : *West EU (Paris)*), notez le mot de passe.
2. **SQL Editor → New query** : collez tout le contenu de `supabase/schema.sql` → **Run**.
3. **Authentication → Users → Add user → Create new user** : votre e-mail + un mot de passe solide, cochez *Auto Confirm User*.
4. **Authentication → Sign In / Providers** : désactivez **Allow new users to sign up** (vous serez le seul utilisateur).
5. **Project Settings → API** : copiez *Project URL* et la clé *anon public* dans `app/config.js` :

```js
window.CREANYX_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...',
};
```

> La clé « anon » est publique par conception ; la sécurité repose sur les règles de `schema.sql` (vérifiées : un visiteur anonyme ne peut lire aucune donnée, seulement le contrat correspondant à son lien secret).

### 2. Hébergement – Netlify

1. <https://app.netlify.com> → **Add new site → Import an existing project → GitHub** → choisissez ce dépôt.
2. **Base directory** : `creanyx-contrats` · **Publish directory** : `creanyx-contrats/app` · pas de commande de build.
3. Déployez. Chaque modification poussée sur GitHub est mise en ligne automatiquement.

(Alternative sans GitHub : glissez le dossier `app` sur <https://app.netlify.com/drop>.)

### 3. Sous-domaine `contrats.creanyx.fr`

1. Netlify → **Domain management → Add a domain** → `contrats.creanyx.fr`.
2. Chez le gestionnaire de `creanyx.fr` (OVH, Gandi, Wix…), ajoutez un enregistrement **CNAME** : `contrats` → `nom-du-site.netlify.app`.
3. Le HTTPS est activé automatiquement par Netlify (quelques minutes).

Votre site vitrine `www.creanyx.fr` n'est pas touché.

### 4. Éviter la mise en pause de Supabase

Un projet Supabase gratuit se met en pause après 7 jours sans activité : les liens clients ne fonctionneraient plus. Deux solutions :

- **GitHub** (déjà prêt) : dans le dépôt, *Settings → Secrets and variables → Actions*, créez `SUPABASE_URL` et `SUPABASE_ANON_KEY`. Le workflow `.github/workflows/supabase-keepalive.yml` contacte la base tous les 3 jours. GitHub suspend les tâches planifiées d'un dépôt resté 60 jours sans modification : relancez-le alors depuis l'onglet *Actions*.
- ou un service gratuit comme cron-job.org, qui appelle `https://xxxx.supabase.co/rest/v1/` tous les 3 jours avec l'en-tête `apikey`.

### 5. Installer sur iPhone / iPad

Ouvrez `https://contrats.creanyx.fr` dans **Safari** → bouton Partager → **Sur l'écran d'accueil**. Sur PC (Chrome/Edge) : icône « Installer » dans la barre d'adresse.

## Utilisation

1. **+ Nouveau contrat** → remplissez les étapes (tout est enregistré automatiquement).
2. **Aperçu** pour relire, **PDF** pour télécharger.
3. **Envoyer pour signature** → contrôles automatiques → lien créé → *Préparer l'e-mail* (ou Copier / Partager).
4. Le client signe → le statut passe à **Signé** → **PDF signé**.
5. Demande de modification du client → elle apparaît en haut du contrat → modifiez → renvoyez : version 2, ancien lien désactivé.
6. Après signature, une modification passe par **Créer une nouvelle version (avenant)** ; la version signée reste dans l'historique.

## Modifier le texte du contrat

Tous les articles sont dans `app/js/contract.js`, fonction `buildContract`. Chaque paragraphe est une ligne `{ p: '…' }` ; `**texte**` met en gras.

## Test automatique

```
cd creanyx-contrats/app && python3 -m http.server 8765 &
cd .. && node tests/e2e.mjs /tmp
```

Le test parcourt : création → PDF → lien → demande de modification → v2 → ancien lien refusé → signature → PDF signé.
