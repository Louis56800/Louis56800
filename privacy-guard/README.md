# privacy-guard

Outil local « façon Incogni » : veille sur vos données exposées + demandes d'effacement RGPD/CCPA envoyées automatiquement par email, avec suivi des délais (1 mois).

```bash
pip install -e .
privacy-guard init                 # profil local (~/.privacy-guard, chmod 600)
export HIBP_API_KEY=...            # https://haveibeenpwned.com/API/Key (~4 $/mois)
privacy-guard scan [--probe]       # rapport de veille (fuites + présence chez les courtiers)
privacy-guard brokers --verify     # liste + test MX des contacts
export PG_SMTP_HOST=smtp.gmail.com PG_SMTP_PORT=587 PG_SMTP_USER=vous@gmail.com PG_SMTP_PASS=<mdp application>
privacy-guard request              # DRY-RUN : affiche ce qui serait envoyé
privacy-guard request --send       # envoie réellement
privacy-guard status               # suivi, relances > 30 jours
privacy-guard mark 3 done
privacy-guard password             # test d'un mot de passe (k-anonymat)
```

## Limites honnêtes
- **Email/mot de passe** : fuites vérifiées via HIBP. **Téléphone/adresse** : pas d'API publique, la veille passe par les pages de recherche des courtiers (`--probe` est heuristique, beaucoup de sites bloquent les robots).
- **`brokers.json`** : contacts « best-effort », tous `verified: false`. Vérifiez-les (`brokers --verify`, puis les pages vie privée officielles) et complétez la liste ; il existe des centaines de courtiers.
- **Formulaires web** (captcha, vérification par lien) : listés mais à remplir à la main.
- Les demandes sont signées de votre nom, depuis votre email : relisez le dry-run avant `--send`. Aucune pièce d'identité n'est jointe.
- Sans réponse après 1 mois : relance puis plainte CNIL (https://www.cnil.fr/fr/plaintes). Pour la prospection téléphonique : Bloctel.

## v0.2 — 100 % gratuit + anti-démarchage
- `scan` : sans clé HIBP, bascule sur XposedOrNot (gratuit). `password` : HIBP Pwned Passwords (gratuit).
- `discover` : outil maison qui explore les pages vie privée de chaque courtier et remplace les contacts « best-effort » par les vrais (email DPO, formulaires). Lancez-le **chez vous** (réseau requis), puis `brokers --verify` (MX via DNS-over-HTTPS).
- `forms` : remplit/soumet les formulaires d'opt-out via Playwright (`pip install playwright && playwright install chromium`). Il s'arrête aux CAPTCHA et aux emails de confirmation : ce sont des étapes humaines, l'outil ne les contourne pas.
- `calls [journal.csv]` : guide Bloctel / 33700 / SignalConso, analyse de votre journal d'appels (colonnes `numéro,date ISO,durée_s`), génère `spam-blocklist.vcf` à importer dans vos contacts pour bloquer.
- `company-request <email-dpo> --number N` : opposition + demande d'origine du numéro à l'entreprise qui vous a appelé.
- `followup [--send]` : relance + mise en demeure après 30 jours, puis plainte CNIL.

## v0.3 — Web app
```bash
privacy-guard serve        # http://127.0.0.1:8765 (local uniquement, jeton aléatoire)
PG_DEMO=1 privacy-guard serve   # essai avec données fictives
```
Tableau de bord (réussites / échecs / à traiter / sans réponse > 30 j), santé de chaque source, résultats classés, brouillon avant tout envoi (case « Envoi réel » pour envoyer).
Garde-fous côté serveur : sites légitimes/protégés et sociétés victimes de fuites ne reçoivent jamais de demande de suppression.
Note : Bloctel a fermé le 11/08/2026 (opt-in désormais) ; voir `privacy-guard calls`.

## v0.4 — Moteur « façon Incogni » (voir ANALYSE.md)
```bash
privacy-guard protect-import export-mots-de-passe.csv   # vos comptes existants : jamais touchés
privacy-guard registry-import registre-courtiers.csv    # registre public (ex. CalPrivacy)
privacy-guard run --hours 5                  # recherche web reprenable, vérification de contenu ; AUCUN envoi
privacy-guard review                         # sites à valider ; --approve <domaine> / --protect <domaine>
privacy-guard run --auto                     # prépare les demandes aux courtiers confirmés (dossier outbox/ à relire)
privacy-guard run --auto --send              # envoi réel (SMTP configuré)
privacy-guard report --out REPORT.md
python tests/e2e_fake_web.py                 # test de bout en bout sur faux web local
```
Automatisation sans PC : `.github/workflows/privacy-guard.yml` (dépôt **privé** + secrets).
