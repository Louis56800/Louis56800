"""Écrit le mode d'emploi (HTML → Google Doc) avec les chiffres de la dernière mise à jour."""
from __future__ import annotations

import html
from datetime import date
from pathlib import Path

import pandas as pd


def _table(df: pd.DataFrame) -> str:
    th = "".join(f"<th>{html.escape(str(c))}</th>" for c in df.columns)
    rows = "".join("<tr>" + "".join(f"<td>{html.escape(str(v))}</td>" for v in r) + "</tr>"
                   for r in df.itertuples(index=False))
    return f"<table border='1' cellpadding='4' style='border-collapse:collapse'><tr>{th}</tr>{rows}</table>"


def n(x) -> str:
    return f"{int(x):,}".replace(",", " ")


def ecrire(out: Path, base: pd.DataFrame, resume: pd.DataFrame, conseils: pd.DataFrame, archivage: pd.DataFrame,
           nb_a_completer: int, osint: dict) -> Path:
    actifs = base[base["actif"]]
    d = date.today().strftime("%d/%m/%Y")
    vides = conseils[conseils["Contacts à envoyer"] == 0]["Conseil"].tolist()
    seg = resume[["Segment", "Famille", "Actifs", "Structures couvertes", "Valides", "Probables", "Contacts nommés",
                  "Structures sans email (à compléter)"]]
    cons = conseils[["Conseil", "Événement", "Mois d'envoi", "Date limite", "Contacts à envoyer",
                     "Structures couvertes", "Dont nommés", "À vérifier (risque)"]]
    arch = archivage.head(15)
    corps = f"""
<h1>Bases de prospection CREANYX : mode d'emploi</h1>
<p><i>Mise à jour du {d}.</i></p>

<h2>En bref</h2>
<ul>
<li><b>{n(len(actifs))} contacts actifs</b>, dans <b>{n(actifs['org_id'].nunique())} structures</b> en France entière.
{n((actifs['verif_statut'] == 'valide').sum())} sont vérifiés <i>valides</i>, {n((actifs['verif_statut'] == 'probable').sum())} <i>probables</i>, {n((actifs['verif_statut'] == 'risque').sum())} <i>à risque</i>.</li>
<li><b>{n((~base['actif']).sum())} adresses archivées</b>, chacune avec sa raison écrite. Elles ne sont dans aucun fichier d'envoi.</li>
<li><b>{n(osint.get('sites', 0))} sites officiels lus</b> (mairies, campings, hôtels, musées, festivals, EHPAD, associations…), qui ont apporté <b>{n(osint.get('contacts', 0))} adresses publiées par les structures elles-mêmes</b> : services culture et fêtes, comités des fêtes, associations de parents, clubs…</li>
<li><b>{n(nb_a_completer)} structures ciblées sans email</b> (comités des fêtes, salles, bibliothèques, campings…) sont listées avec leur adresse, et leur téléphone ou site quand on les a, dans « À compléter ».</li>
</ul>

<h2>Ce que contient ce dossier</h2>
<ol>
<li><b>1. Envois par conseil</b> : un classeur par conseil de votre espace commercial, avec deux onglets.
  <ul>
  <li><b>À envoyer</b> : adresses valides ou probables. Vous y trouvez le meilleur contact de chaque structure, plus un 2<sup>e</sup> s'il vise exactement le bon service (culture@, fetes@, élu à la culture…).</li>
  <li><b>À vérifier (risque)</b> : vieux fournisseurs, domaines douteux. À envoyer en petit volume, ou à faire vérifier par votre outil payant.</li>
  </ul>
  <b>Pour Emelia ou Cybermailer</b> : ouvrez le classeur, puis <i>Fichier → Télécharger → Valeurs séparées par des virgules (.csv)</i>. Le CSV contient l'onglet affiché. Dans Emelia, associez les colonnes <code>email</code>, <code>firstName</code>, <code>lastName</code> et <code>company</code>. Les autres colonnes deviennent des variables : <code>salutation</code> (« Madame la Maire », « Monsieur Dupont », « Madame, Monsieur »), <code>city</code>, <code>evenement</code>, <code>elu_culture</code>…</li>
<li><b>2. Base complète par famille</b> : toute la base active, un fichier par type de structure (Collectivités, Culture et patrimoine, Éducation et social…). Les mairies et les écoles sont découpées par région. Les colonnes clés :
  <ul>
  <li><b>Vérification</b> : statut de l'adresse (voir plus bas).</li>
  <li><b>Score ciblage</b> : de 0 à 100. 100 = élu(e) à la culture ou aux fêtes, programmateur. 85 = adresse de service ciblée ou direction. 70 = adresse générique (contact@, mairie@).</li>
  <li><b>Rang dans la structure</b> : 1 = le meilleur contact de la structure.</li>
  <li><b>Élu(e) culture / fêtes</b> : adjoint(e) trouvé(e) sur le site de la mairie et vérifié(e) dans le Répertoire national des élus. Écrivez-lui à l'adresse de la mairie (« à l'attention de… »).</li>
  <li><b>Sources</b> : d'où vient l'adresse. Il peut y en avoir plusieurs si elle était dans plusieurs fichiers.</li>
  </ul></li>
<li><b>3. À compléter</b> : structures ciblées pour lesquelles aucune adresse n'est connue. Pistes : appel, formulaire du site, LinkedIn, courrier.</li>
<li><b>4. Exclusion</b> : déposez-y après chaque campagne l'export des rebonds et des désinscriptions (CSV ou Excel, n'importe quel format qui contient les adresses).</li>
<li><b>Archives</b> (fichier) : les adresses écartées et pourquoi. Rien n'est supprimé, tout est vérifiable.</li>
<li><b>Statistiques</b> (fichier) : chiffres par segment, par conseil et par source, avec la qualité de chacun de vos fichiers.</li>
</ol>

<h2>La vérification des adresses</h2>
<p>Un outil de vérification a été construit à la place de l'outil payant. Il contrôle, pour chaque adresse :</p>
<ul>
<li>la syntaxe, et les fautes de frappe (gmial.com → gmail.com…) ;</li>
<li>que le domaine existe et possède un serveur de messagerie ;</li>
<li>que le domaine n'est pas parqué (à vendre) ;</li>
<li>que ce n'est pas une adresse jetable ou technique (noreply…) ;</li>
<li>les rebonds déjà connus et les anciens fournisseurs.</li>
</ul>
<p>Il réutilise aussi les résultats de vos vérifications payantes quand vos fichiers les contenaient.</p>
<table border='1' cellpadding='4' style='border-collapse:collapse'>
<tr><th>Statut</th><th>Signification</th><th>Conseil</th></tr>
<tr><td><b>valide</b></td><td>Domaine actif, et adresse publiée par la structure elle-même (annuaire officiel, son propre site) ou validée par votre outil payant.</td><td>Envoyer.</td></tr>
<tr><td><b>probable</b></td><td>Domaine actif et syntaxe correcte, mais aucune preuve que la boîte existe.</td><td>Envoyer, en surveillant les rebonds.</td></tr>
<tr><td><b>risque</b></td><td>Ancien fournisseur (Club-Internet, Alice, Numericable…), domaine sans serveur mail, ou « accept all ».</td><td>Petit volume, ou faire vérifier.</td></tr>
<tr><td><b>invalide</b></td><td>Domaine inexistant, parqué ou qui refuse le courrier, adresse jetable ou technique, ou rebond connu.</td><td>Archivée.</td></tr>
</table>
<p>Le contrôle ultime (« la boîte existe-t-elle ? ») demande d'interroger le serveur de chaque destinataire. Fait en masse, cela abîme la réputation de votre domaine d'envoi. Le meilleur juge reste donc le retour de vos campagnes. <b>Après chaque envoi, exportez les rebonds et les désinscriptions d'Emelia</b> et déposez-les dans le dossier « 4. Exclusion » : à la mise à jour suivante, ces adresses sont archivées partout.</p>

<h2>Les conseils et leurs fichiers</h2>
{_table(cons)}
{"<p><b>Conseils sans contacts pour l'instant</b> : " + ", ".join(vides) + ". Aucune base publique ne publie d'adresses de CSE, de centres commerciaux ou de BDE. Voir « Limites et suites » plus bas.</p>" if vides else ""}

<h2>Les types de structures</h2>
{_table(seg)}

<h2>Ce qui a été archivé, et pourquoi</h2>
<ul>
<li><b>La « New 30k list » (liste achetée)</b> contient des adresses de particuliers sans structure. La prospection de particuliers exige leur consentement préalable (RGPD). Ces listes contiennent aussi souvent des pièges à spam qui font bloquer le domaine d'envoi. Elle est archivée en entier : <b>ne l'utilisez pas</b>.</li>
<li><b>Les extractions Google Maps des châteaux</b> mélangent les emails de commerces voisins ou d'inconnus : adresses étrangères, particuliers, autres entreprises. Seules les adresses liées au lieu (même domaine que son site, ou nom du lieu dans l'adresse) sont gardées.</li>
<li><b>« Bdd responsable culture »</b> : une partie de ces « People &amp; Culture » sont des ressources humaines en entreprise, pas des services culturels. Elles sont archivées.</li>
<li><b>La liste « export LinkedIn 2nd »</b> contient surtout des graphistes et artistes de jeux vidéo. Archivée.</li>
<li><b>« Mairie 2 » (LinkedIn)</b> : les élus qui ne figurent plus au Répertoire national des élus depuis les municipales de mars 2026 sont archivés. Les autres adresses génériques de mairie sont adressées au maire en exercice.</li>
<li><b>Les adresses lues sur les sites des mairies</b> : les sites de mairies publient aussi les emails des associations de la commune. Une adresse gmail, orange ou wanadoo n'est prise pour celle de la mairie que si elle ne contient que le nom de la commune (ex. « commune-de-warlus@orange.fr »). Sinon, elle est rangée dans le bon segment quand ses mots le disent (comité des fêtes, parents d'élèves, MJC, patrimoine, office de tourisme, union commerciale, ou une autre mairie du département). Les autres (clubs de sport, chasse, jumelage…) sont écartées.</li>
<li><b>Les fonctions hors cible</b> (comptabilité, urbanisme, état civil, technique, informatique, RH, stagiaires…) et les adresses de service hors cible (compta@, urbanisme@, billetterie@ des théâtres…) sont archivées.</li>
</ul>
{_table(arch)}

<h2>Limites et suites</h2>
<ul>
<li><b>CSE, centres commerciaux, BDE, croisières, transport</b> : leurs adresses ne sont dans aucun registre public. Pistes :
  <ul>
  <li>recherche LinkedIn (« secrétaire CSE », « responsable marketing centre commercial ») puis enrichissement Emelia ;</li>
  <li>salons (Salon des CE, SIEC) ;</li>
  <li>appel des structures de « À compléter ».</li>
  </ul></li>
<li><b>Fichiers lus en partie ou pas du tout</b> :
  <ul>
  <li>« Prospectacles » (12,5 Mo) dépasse la taille lisible depuis ici (10 Mo). Seul un extrait a été intégré : environ 750 lieux, festivals et comités.</li>
  <li>« Opéra ballet monde » (22 Mo) n'a pas pu être lu du tout.</li>
  <li>« cinéma 77 » est illisible (ancien format Excel abîmé), mais les cinémas ne sont pas une cible.</li>
  </ul>
  Pour les deux premiers : déposez-les dans le dossier BDD en CSV, coupés en morceaux de moins de 10 Mo. Ils seront intégrés en entier à la prochaine mise à jour.</li>
<li><b>Sites non lus</b> : sites en panne, protégés contre les robots, ou uniquement en HTTP. Leurs structures restent dans « À compléter ».</li>
</ul>

<h2>Mettre à jour la base</h2>
<p>Tout est automatisé par des scripts, dans le dossier <code>prospection/</code> du dépôt GitHub (branche de travail). Leur README détaille chaque étape. Une mise à jour complète enchaîne : lecture de vos BDD et des registres publics, lecture des sites, vérification, ciblage, puis production de ces fichiers.</p>
<p>Les règles sont faciles à changer : mots-clés de fonctions, adresses hors cible, raisons d'archivage, nombre de contacts par structure. Pour ajouter une nouvelle BDD, il suffit de la déposer dans le dossier BDD et de demander son intégration.</p>

<h2>RGPD : la règle pour la prospection B2B</h2>
<p>Écrire à une adresse professionnelle sans consentement préalable est permis (intérêt légitime, CNIL), à trois conditions :</p>
<ul>
<li>le message concerne la fonction de la personne ;</li>
<li>la source et le droit d'opposition sont indiqués ;</li>
<li>chaque email contient un lien de désinscription.</li>
</ul>
<p>Mention conseillée en pied d'email : <i>« Vous recevez ce message car votre adresse professionnelle est publiée sur le site de votre structure ou dans un annuaire public. Pour ne plus recevoir de messages de CREANYX, répondez STOP. »</i></p>
<p>Chaque opposition va dans le dossier « 4. Exclusion ».</p>
"""
    p = out / "Mode d'emploi.html"
    p.write_text(f"<html><head><meta charset='utf-8'></head><body>{corps}</body></html>", encoding="utf-8")
    return p
