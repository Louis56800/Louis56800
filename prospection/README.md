# Prospection CREANYX : bases ciblées par conseil

Ces scripts rassemblent vos bases de contacts et les données publiques. Ils vérifient les adresses, gardent les bonnes personnes et sortent un fichier prêt à envoyer pour chaque conseil de l'espace commercial (`creanyx-contrats/app/lib/conseils.php`).

**Aucune donnée personnelle n'est dans ce dépôt.** Les contacts restent dans un dossier de données à part (`DOSSIER_DONNEES`, hors Git). Les résultats sont déposés dans votre Google Drive.

## Chaîne de traitement

| Étape | Script | Ce qu'il fait |
|---|---|---|
| 1 | `sources/rna_filtre.py` | Sélectionne dans le Répertoire national des associations (2,3 M) celles qui sont actives et ciblées : comités des fêtes, APE, unions commerciales, associations historiques, MJC, festivals, offices de tourisme, culture geek. |
| 2 | `cibles_osint.py` | Liste les sites officiels à lire : mairies, intercommunalités, campings 3 à 5★, villages de vacances, hôtels 4 et 5★, musées, festivals, EHPAD, associations, universités. Un site n'est lu qu'une fois, et les sites de chaînes ou de plateformes sont écartés. |
| 3 | `osint_sites.py` | Lit l'accueil et jusqu'à 6 pages utiles de chaque site (contact, culture, fêtes, associations, élus…), dans le respect du fichier robots.txt. Relève les emails publiés et le texte qui les précède (« Comité des fêtes : … »). Sur les sites de mairies, relève aussi les élus chargés de la culture ou des fêtes. |
| 3 bis | `osint_elus.py` | Sur chaque site de mairie, lit la page « élus / équipe municipale ». Y repère les conseillers en exercice (Répertoire national des élus) et la délégation écrite à côté de leur nom (culture, fêtes, animation, vie associative, patrimoine, tourisme). |
| 4 | `osint_vers_contacts.py` | Garde les emails qui appartiennent à la structure ou à une autre structure ciblée présentée sur la page. Sur un site de mairie, une adresse de messagerie gratuite n'est celle de la mairie que si elle ne contient que le nom de la commune. Sinon, elle est reclassée d'après ses mots (fêtes, parents d'élèves, MJC, patrimoine, tourisme, commerce, autre mairie du département : listes `ASSOS` et `MOTS_MAIRIE`) ou écartée. Le script écarte aussi les webmasters, DPO, médiateurs, agences et modèles de site. Les élus repérés sont vérifiés dans le Répertoire national des élus. |
| 5 | `build.py` | Assemble la base maître (voir le détail ci-dessous). |
| 6 | `export.py` | Produit un fichier par conseil, un classeur par famille, les archives, la liste « à compléter » et les statistiques. |

Le détail de `build.py` :
- lecture de toutes les sources (`sources/charger.py`) ;
- prise en compte des adresses remplacées (feuille « Corrections ») ;
- nettoyage des emails, puis rattachement à la commune (INSEE, département, région, population) ;
- maire en exercice (RNE) pour les adresses génériques de mairie ;
- vérification (`verif_email.py`), puis ciblage (`ciblage.py`) ;
- archivage motivé, dédoublonnage et rang de chaque contact dans sa structure ;
- conseils concernés.

### Commandes (dans l'ordre, pour une mise à jour complète)

```bash
D=/chemin/vers/DOSSIER_DONNEES        # raw/drive (vos BDD), raw/open (données publiques), raw/osint, sortie
python3 sources/rna_filtre.py $D/raw/open/rna $D/raw/open/rna_cibles.csv
python3 cibles_osint.py $D
for i in 0 1 2 3; do python3 osint_sites.py $D/raw/osint/cibles.csv $D/raw/osint --part $i/4 & done; wait
for i in 0 1 2 3; do python3 osint_elus.py $D --part $i/4 & done; wait
python3 osint_elus.py $D --fusion
python3 osint_vers_contacts.py $D
python3 build.py $D
python3 export.py $D
```

`osint_sites.py` et `osint_elus.py` reprennent là où ils s'étaient arrêtés. Pour tout relire, supprimez `raw/osint/osint_brut_*.jsonl` et `raw/osint/elus_pages_*.jsonl`. Sur 4 cœurs, la lecture complète prend environ 1 h 30. Les vérifications DNS sont gardées 30 jours (`dns_cache.json`).

## Envois par zone géographique (`zone.py`)

Un conseil national peut compter des dizaines de milliers de contacts. `zone.py` en garde une zone : un ou plusieurs départements, plus les communes à moins de N km de leur bord, ou un rayon autour d'une commune (code INSEE). Les distances sont à vol d'oiseau, entre centres de communes (geo.api.gouv.fr, téléchargé une fois dans `raw/open/geo_communes.json`).

```bash
python3 zone.py $D --conseil pyro-14-juillet --departements 77 --rayon 40          # Seine-et-Marne + 40 km
python3 zone.py $D --conseil mairie-ete --departements 77,91 --un-par-structure    # 1 contact par structure
python3 zone.py $D --conseil comite-saison --commune 77284 --rayon 50              # 50 km autour de Meaux (code INSEE)
```

Sortie dans `sortie/export/zones/` : un classeur (1er onglet « Tous les contacts » à importer, résumé, puis un onglet par département trié par distance, avec la colonne `distance_km`) et le CSV à importer dans l'outil d'envoi. Lancez `export.py` avant : `zone.py` part du fichier du conseil.

`zone.py` retire aussi ce qui n'achète pas de spectacle : adresses du dossier `exclusion/`, services de mairie sans rapport (police, école), festivals de cinéma, de livres ou d'arts visuels. La colonne `commune` donne le nom officiel de la commune, seulement si la ville ou la structure le confirme. `python3 test_ciblage.py` contrôle ces règles.

Pour une mairie, l'adresse de l'annuaire de l'État remplace une vieille adresse, un mauvais service ou la boîte d'une autre commune. Le service culture ou fêtes et les élus gardent la leur. Un contact sans code postal est situé par sa ville si son nom est unique en France, sinon par un collègue de la même ville. Avec `--un-par-structure`, un théâtre et son festival (même domaine) ne reçoivent qu'un message.

`plan_envoi.sh` prépare d'un coup toutes les listes du semestre, une par date et par message (environ une minute) :

```bash
bash plan_envoi.sh $D communes_a_part.csv    # communes écrites une par une, retirées du 14 juillet
```

## Vérification des emails (`verif_email.py`)

Sans envoyer de message, chaque adresse reçoit un statut :

| Statut | Signification | Que faire |
|---|---|---|
| **valide** | Domaine qui reçoit du courrier, et adresse publiée par la structure elle-même (annuaire officiel, son propre site), ou déjà validée par votre outil payant. | Envoyer. |
| **probable** | Domaine qui reçoit du courrier, syntaxe correcte, mais aucune preuve que la boîte existe. | Envoyer. Surveiller les retours. |
| **risque** | Ancien fournisseur (Club-Internet, Alice, Numericable…), domaine sans serveur mail, ou adresse « accept all » ou inconnue pour votre outil payant. | Petit volume, ou faire vérifier. |
| **invalide** | Erreur de syntaxe, domaine inexistant, parqué ou qui refuse tout courrier, adresse jetable ou technique (noreply…), ou retour connu. | Archivée. |

Il corrige aussi les fautes de frappe courantes (gmial.com → gmail.com, hotmial.fr…) et note la messagerie du destinataire (Orange, Google, Microsoft, OVH, Hostinger…).

Le dernier contrôle, « la boîte existe-t-elle ? », demande d'interroger le serveur de messagerie. Ce n'est pas possible depuis cet environnement (le port 25 est fermé), et cela abîme la réputation de l'expéditeur quand on le fait en masse. La méthode la plus sûre reste le retour des campagnes. Déposez l'export des rebonds et des désinscriptions d'Emelia / Cybermailer (CSV, Excel ou texte, n'importe quel format qui contient les adresses) dans `DOSSIER_DONNEES/exclusion/`, puis relancez `build.py` et `export.py`. Ces adresses sont archivées et sortent de tous les envois.

```bash
python3 verif_email.py fichier.csv --sortie fichier_verifie.csv --cache dns_cache.json   # vérifier n'importe quel fichier
```

## Ciblage (`ciblage.py`)

- **Fonction** (lue dans l'intitulé de poste) → score de 0 à 100. Les élus à la culture ou aux fêtes et les programmateurs ont 100. Événementiel, culture et CSE ont 95. Direction et élus ont 85. Communication a 65… Un bonus s'applique si la fonction décide pour ce type de structure (tableau `DECIDEURS`).
- **Sans intitulé**, c'est l'adresse qui compte. Une adresse de service ciblée (culture@, fetes@, animation@) vaut 85, une générique (contact@, mairie@) 70, une nominative 60.
- **Hors cible → archivé** : comptabilité, urbanisme, état civil, informatique, RH (« People & Culture »), stagiaires, technique, réservation pour les salles…
- **Archivage motivé** (`raison_archivage` dans `build.py`), par exemple :
  - liste achetée de particuliers ;
  - email d'une autre structure collecté par erreur par l'extracteur Google Maps ;
  - élu absent du Répertoire national des élus depuis mars 2026 ;
  - artistes et concurrents ;
  - fichier de personnes (LinkedIn) : poste ou secteur sans rapport avec l'offre ;
  - adresse devinée sur le domaine d'une plateforme (instagram.com) ;
  - activité hors cible.
- Dans les mairies et intercommunalités, on écarte aussi les boîtes finances, technique, CCAS, urbanisme, bibliothèque…
  et les élus délégués à un autre sujet (sport, travaux…). Contrôle des règles : `python3 test_ciblage.py`.

Pour ajuster : ajoutez un mot dans la bonne liste, puis relancez `build.py` et `export.py`.

## Ajouter une source

- **Une liste de contacts** (CSV ou Excel du Drive) : écrivez une fonction `charge_…` dans `sources/charger.py`. Les loaders existants s'adaptent aux formats LinkedIn, Emelia, Apollo, Google Maps et annuaires commerciaux. Si la colonne e-mail d'un export LinkedIn a glissé de quelques lignes, `remis_en_face` rend chaque adresse à sa personne. Ajoutez-la ensuite à `SOURCES`.
- **Un registre de structures sans email** (pour l'OSINT et « à compléter ») : écrivez une fonction `structures_…` dans `sources/structures.py`, puis ajoutez-la à `REGISTRES`.
- **Un nouveau conseil** : modifiez `conseils.php`, puis régénérez `ref/conseils.json` avec la commande en tête de ce fichier JSON (voir plus bas).

```bash
cd ../creanyx-contrats/app/lib && php -r 'require "conseils.php"; echo json_encode(["actions"=>array_map(fn($a)=>["id"=>$a["id"],"segments"=>$a["segments"],"mois"=>$a["mois"],"evenement"=>$a["evenement"]??""], conseils_actions()), "segments"=>array_map(fn($s)=>["label"=>$s["label"],"groupe"=>$s["groupe"],"decideur"=>$s["decideur"]], conseils_segments()), "limites"=>conseils_limites()], JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT);' > ../../../prospection/ref/conseils.json
```

## Données publiques utilisées (licence ouverte / ODbL)

- Annuaire de l'administration (service-public.fr) ;
- Annuaire de l'éducation ;
- Répertoire national des élus ;
- Répertoire national des associations (RNA) ;
- Liste des festivals (ministère de la Culture) ;
- Muséofile ;
- Basilic (lieux culturels) ;
- Hébergements classés (Atout France) ;
- FINESS (EHPAD, résidences autonomie) ;
- établissements d'enseignement supérieur ;
- populations légales (INSEE).

Les domaines jetables viennent de la liste CC0 `disposable-email-domains`.

## RGPD (prospection B2B)

- Les emails professionnels peuvent être prospectés sans consentement préalable (intérêt légitime, CNIL), à trois conditions :
  - le message doit concerner la fonction de la personne ;
  - la source et le droit d'opposition doivent être indiqués ;
  - un lien de désinscription doit être présent dans chaque envoi.
- Les adresses de **particuliers** (liste « New 30k ») exigent un consentement préalable. Elles sont archivées et ne doivent pas être envoyées.
- Mention à ajouter en bas des emails : « Vous recevez ce message car votre adresse professionnelle est publiée dans [source]. Pour ne plus rien recevoir de CREANYX, répondez STOP ou cliquez ici. » Déposez chaque opposition dans `exclusion/` : elle sera archivée à la prochaine mise à jour.
- Les dates de naissance du Répertoire des élus ne sont jamais lues.
