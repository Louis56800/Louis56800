"""Prépare la liste des sites officiels à lire par osint_sites.py.

Usage : python3 cibles_osint.py DOSSIER_DONNEES  →  DOSSIER_DONNEES/raw/osint/cibles.csv

Une ligne par site (le même site n'est lu qu'une fois). Les sites partagés par plus de 3 structures
(chaînes d'hôtels, groupes d'EHPAD, plateformes) sont écartés : on n'y trouverait pas le contact local.
Ordre : les segments sont mélangés pour qu'un passage partiel couvre déjà tous les conseils.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))
from charger import domaine_site  # noqa: E402
from structures import toutes_structures  # noqa: E402

PLATEFORMES = ("facebook.", "instagram.", "linkedin.", "twitter.", "youtube.", "google.", "wix.com", "jimdo.com",
               "helloasso.com", "pagesjaunes.", "tripadvisor.", "booking.com", "free.fr", "orange.fr",
               "wanadoo.fr", "over-blog.com", "canalblog.com", "blogspot.", "wordpress.com", "e-monsite.com",
               "net1901.org", "assoconnect.com", "sportsregions.fr")


def main(data_dir: str):
    raw = Path(data_dir) / "raw"
    s = toutes_structures(raw)
    s = s[s["site_web"].str.len() > 4].copy()
    s["hote"] = s["site_web"].map(domaine_site)
    s = s[s["hote"] != ""]
    # Un site partagé par plus de 3 structures = chaîne ou plateforme
    n = s.groupby("hote")["org_id"].transform("count")
    plateforme = s["hote"].map(lambda h: any(p in h for p in PLATEFORMES) and h.count(".") < 2)
    s = s[(n <= 3) & ~plateforme].drop_duplicates("hote")
    s["_ordre"] = s.groupby("segment").cumcount()
    s = s.sort_values(["_ordre", "segment"]).drop(columns=["_ordre"])
    out = raw / "osint"
    out.mkdir(parents=True, exist_ok=True)
    s.to_csv(out / "cibles.csv", index=False)
    print(f"{len(s)} sites à lire → {out / 'cibles.csv'}")
    print(s["segment"].value_counts().to_string())


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
