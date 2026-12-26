#!/usr/bin/env bash
# Prépare le dossier à envoyer sur Hostinger (public_html/contrat) et son archive ZIP.
# Génère un nom secret pour l'espace de gestion et un code d'installation à usage unique.
#   ./build.sh            -> dist/creanyx-contrat.zip
# Variables facultatives : ADMIN_SLUG, SETUP_CODE, OUT
set -euo pipefail
cd "$(dirname "$0")"
OUT=${OUT:-dist}
# Refuse de construire si un fichier PHP ne se compile pas (une erreur de syntaxe casse tout l'outil).
for f in $(find app site -name '*.php'); do php -l "$f" >/dev/null || { echo "Erreur de syntaxe : $f" >&2; exit 1; }; done
SLUG=${ADMIN_SLUG:-espace-$(php -r 'echo bin2hex(random_bytes(6));')}
CODE=${SETUP_CODE:-$(php -r '$a="ABCDEFGHJKMNPQRSTUVWXYZ23456789";$s="";for($i=0;$i<12;$i++)$s.=$a[random_int(0,strlen($a)-1)];echo substr($s,0,4)."-".substr($s,4,4)."-".substr($s,8);')}

rm -rf "$OUT"; mkdir -p "$OUT/contrat"
cp -r app/. "$OUT/contrat/"
mv "$OUT/contrat/gestion" "$OUT/contrat/$SLUG"
# Photos d'illustration de l'espace programmateur (prestations sans photo).
mkdir -p "$OUT/contrat/assets/img/illustrations"; cp site/assets/img/photos/feu-florence.jpg site/assets/img/photos/feu-lugano.jpg "$OUT/contrat/assets/img/illustrations/"
php -r 'echo "<?php\n// Empreinte du code d installation (usage unique).\nreturn " . var_export(password_hash($argv[1], PASSWORD_DEFAULT), true) . ";\n";' "$CODE" > "$OUT/contrat/lib/setup-code.php"
rm -f "$OUT/contrat/lib/setup-code.example.php"
# Numéro de version : force le rechargement de tous les fichiers après une mise à jour (caches navigateur / LiteSpeed).
VER=$(date -u +%Y%m%d-%H%M)
find "$OUT/contrat" -type f \( -name '*.js' -o -name '*.html' \) -exec sed -i "s/?v=dev/?v=$VER/g; s/CRX_BUILD = 'dev'/CRX_BUILD = '$VER'/; s/crx-contrats-dev/crx-contrats-$VER/" {} +
printf "<?php\nreturn '%s';\n" "$VER" > "$OUT/contrat/lib/version.php"
(cd "$OUT" && rm -f creanyx-contrat.zip && zip -qr creanyx-contrat.zip contrat)

# Site public (racine de public_html, ou dossier du sous-domaine de préproduction) : site/ + l'outil dans contrat/.
mkdir -p "$OUT/www"
cp -r site/. "$OUT/www/"
rm -f "$OUT/www/config.php"
# Affichage rangé par version : index.php est le seul fichier qui fait basculer le site, ou revenir à la version d'avant.
# Sans cela, le serveur mélange anciens et nouveaux fichiers pendant l'envoi (cache PHP de 60 s) et des pages tombent en erreur.
mkdir "$OUT/www/inc/$VER" "$OUT/www/assets/$VER"
mv "$OUT"/www/inc/*.php "$OUT/www/inc/$VER/"
mv "$OUT"/www/assets/css/* "$OUT"/www/assets/js/* "$OUT/www/assets/$VER/"
rmdir "$OUT/www/assets/css" "$OUT/www/assets/js"
sed -i "s#'/inc/#'/inc/$VER/#" "$OUT/www/index.php"
sed -i -E "s#asset\('(css|js)/#asset('$VER/#g" "$OUT/www/inc/$VER/"*.php
# Version installée, lisible sur /version.txt : permet de vérifier qu'une mise à jour est bien en place.
echo "$(date +%Y-%m-%d) $(git rev-parse --short HEAD 2>/dev/null || echo inconnu)" > "$OUT/www/version.txt"
cp -r "$OUT/contrat" "$OUT/www/contrat"
(cd "$OUT/www" && rm -f ../creanyx-site.zip && zip -qr ../creanyx-site.zip . -x 'contrat/*')

cat <<INFO
Archive outil : $OUT/creanyx-contrat.zip (version $VER)
Archive site  : $OUT/creanyx-site.zip (à décompresser à la racine du site, à côté de contrat/)
Espace de gestion : https://creanyx.fr/contrat/$SLUG/
Lien client type  : https://creanyx.fr/contrat/#<jeton>
Code d'installation : $CODE
INFO
