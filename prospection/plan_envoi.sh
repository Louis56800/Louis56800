#!/usr/bin/env bash
# Listes du plan d'envoi (calendrier dans creanyx-contrats/app/lib/conseils.php) : une liste, un message, une date.
# Au moins cinq semaines entre deux messages à la même structure, et deux messages au plus avant l'été.
#   bash plan_envoi.sh DOSSIER_DONNEES [communes_a_part.csv]     (communes_a_part : écrites une par une, retirées du 14 juillet)
# À relancer avant chaque semestre, après build.py et export.py : les adresses vieillissent.
set -euo pipefail
D=$1; Z="$D/sortie/export/zones"; DEPS=28,45,56,75,77,78,91,92,93,94,95
liste() { local nom=$1 conseil=$2; shift 2; python3 "$(dirname "$0")/zone.py" "$D" --nom "$nom" --conseil "$conseil" "$@" | tail -1; }
en_cours=()
de_front() { while (( $(jobs -rp | wc -l) >= 3 )); do sleep .2; done; liste "$@" & en_cours+=($!); }  # trois à la fois
ici=(--departements "$DEPS" --un-par-structure)
liste "2027-01-05 – 14 juillet" pyro-14-juillet --departements 77 --rayon 40 --un-par-structure ${2:+--sans "$2"}
J="$Z/2027-01-05 – 14 juillet.csv"
de_front "2027-01-25 – Parcs de loisirs" parc-saison "${ici[@]}"
de_front "2027-01-25 – Campings" camping-saison "${ici[@]}" --segments "Centre de vacances / camping"
de_front "2027-01-25 – Comités des fêtes" comite-saison "${ici[@]}" --segments "Comité des fêtes" --sans "$J"
de_front "2027-01-25 – Agences événementielles" agences-catalogue "${ici[@]}"
de_front "2027-02-01 – Mairies, reste de la zone" mairie-ete "${ici[@]}" --segments "Mairie|Communauté de communes / agglomération" --sans "$J" ${2:+--sans "$2"}
de_front "2027-02-10 – Châteaux et fêtes historiques" chateau-saison "${ici[@]}"
de_front "2027-02-10 – Musées" patrimoine-nuit-musees "${ici[@]}" --segments "Musée"
de_front "2027-02-15 – Productions audiovisuelles" audiovisuel "${ici[@]}" --segments "Production audiovisuelle"
de_front "2027-03-01 – Organisateurs de séminaires" family-day "${ici[@]}" --segments "Organisateur de séminaires"
de_front "2027-03-01 – Événements sportifs" sport "${ici[@]}"
# Noël en deux listes : CyberMailer ne garantit pas l'ordre d'un fichier, et les mairies écrites en février ont besoin de cinq semaines.
de_front "2027-03-08 – Noël, mairies écrites en janvier" mairie-noel "${ici[@]}" --segments "Mairie" --avec "$J" ${2:+--sans "$2"}
de_front "2027-03-17 – Noël, autres mairies" mairie-noel "${ici[@]}" --segments "Mairie" --sans "$J" ${2:+--sans "$2"}
de_front "2027-04-26 – Halloween, parcs de loisirs" halloween "${ici[@]}" --segments "Centre / parc de loisirs"
de_front "2027-05-10 – Journées du patrimoine" patrimoine-jep "${ici[@]}" --segments "Château / site patrimonial|Musée|Office de tourisme"
de_front "2027-05-10 – Centres commerciaux et commerçants" cc-noel "${ici[@]}"
de_front "2027-06-07 – Festivals et théâtres" ete-reperage "${ici[@]}" --segments "Festival|Théâtre / salle de spectacle"
for p in "${en_cours[@]}"; do wait "$p"; done  # une liste en échec arrête le script
