"""Découpe un fichier de conseil par zone géographique.

Garde les contacts situés dans un ou plusieurs départements, plus ceux à moins de N km
de leur bord (distance à la commune la plus proche de ces départements), ou à moins de N km d'une commune.
Sortie : un classeur Excel (un onglet « Tous les contacts » à importer, un « Résumé », puis un onglet par département, trié par distance)
et le CSV prêt à importer dans l'outil d'envoi.

  python3 zone.py $D --conseil pyro-14-juillet --departements 77 --rayon 30
  python3 zone.py $D --conseil mairie-ete --departements 77,91 --rayon 0 --un-par-structure
  python3 zone.py $D --conseil comite-saison --commune 77288 --rayon 50     # autour de Melun (code INSEE)
  python3 zone.py $D --conseil mairie-noel --departements 28,78 --un-par-structure --segments "Mairie" --sans liste1.csv --nom "4 – Mairies"
"""
import argparse
import json
import math
import re
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

from ciblage import score_contact
from export import REF, salutation

GEO_URL = ("https://geo.api.gouv.fr/communes?fields=code,nom,codesPostaux,centre,population,codeDepartement"
           "&format=json&geometry=centre")


def communes(data: Path) -> pd.DataFrame:
    """Communes et leur centre (geo.api.gouv.fr, Licence Ouverte), téléchargées une fois dans raw/open."""
    f = data / "raw" / "open" / "geo_communes.json"
    if not f.exists():
        f.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(GEO_URL, f)
    rows = [{"insee": x["code"], "nom": x["nom"], "cp": cp, "lon": x["centre"]["coordinates"][0],
             "lat": x["centre"]["coordinates"][1], "pop": x.get("population") or 0, "dep": x["codeDepartement"]}
            for x in json.loads(f.read_text()) if x.get("centre") for cp in (x.get("codesPostaux") or [""])]
    return pd.DataFrame(rows)


def dist_min(lat, lon, clat, clon) -> np.ndarray:
    """Distance (km) de chaque point (lat, lon) au plus proche des centres (clat, clon), à vol d'oiseau."""
    r = math.pi / 180
    la, lo = np.radians(lat)[:, None], np.radians(lon)[:, None]
    ca, co = np.radians(clat)[None, :], np.radians(clon)[None, :]
    h = np.sin((ca - la) / 2) ** 2 + np.cos(la) * np.cos(ca) * np.sin((co - lo) / 2) ** 2
    return (2 * 6371 * np.arcsin(np.sqrt(h))).min(axis=1) if len(clat) else np.full(len(lat), np.inf)


def propre(d: pd.DataFrame) -> pd.DataFrame:
    """Applique les règles actuelles à un export plus ancien : mauvais service écarté, formule d'appel, nom de la mairie."""
    cles = {v["label"]: k for k, v in json.loads((REF / "conseils.json").read_text())["segments"].items()}
    d = d[[not score_contact(cles.get(s, ""), e, t, "")[3] for s, e, t in zip(d["segment"], d["email"], d["title"])]].copy()
    d["salutation"] = [salutation(*x) for x in zip(d["title"], d["civilite"], d["firstName"], d["lastName"])]
    mairie = d["segment"] == "Mairie"
    anonyme = mairie & d["company"].str.fullmatch(r"(?i)mairie|marie|commune|h[oô]tel de ville")
    d.loc[anonyme, "company"] = "Mairie - " + d.loc[anonyme, "city"].str.title()
    # Sinon un service rattaché (crèche, salle, centre social), gardé seulement s'il s'occupe de culture ou de fêtes.
    return d[~mairie | d["company"].str.match(r"(?i)(mairie|commune|ville)\b") | d["email"].str.match(r"[^@]*(cultur|fete|evenement)")]


def zone(data: Path, conseil: str, deps: list[str], commune: str, rayon: float, un_par_structure: bool,
         segments: list[str] = (), sans: list[str] = (), avec: list[str] = (), nom: str = "") -> Path:
    src = data / "sortie" / "export" / "conseils" / "csv" / f"{conseil}.csv"
    d = propre(pd.read_csv(src, dtype=str).fillna(""))
    if segments:
        d = d[d["segment"].isin(segments)]
    for f in sans:  # structures d'une autre liste : on ne leur écrit pas deux fois
        x = pd.read_csv(f, dtype=str).fillna("")
        d = d[~d["structure_id"].isin(x["structure_id"]) & ~d["email"].isin(x["email"])]
    for f in avec:  # seulement les structures d'une autre liste
        d = d[d["structure_id"].isin(pd.read_csv(f, dtype=str)["structure_id"])]
    base = pd.read_parquet(data / "sortie" / "base_maitre.parquet", columns=["email", "code_insee", "cp", "rang_structure"])
    d = d.merge(base.drop_duplicates("email"), on="email", how="left").fillna({"code_insee": "", "cp": ""})
    c = communes(data)
    # Localisation : code INSEE, sinon code postal + ville, sinon code postal seul
    pos = c.drop_duplicates("insee").set_index("insee")[["lat", "lon", "dep"]]
    d = d.join(pos, on="code_insee")
    plain = lambda s: re.sub(r"[^a-z]", "", s.lower().translate(str.maketrans("éèêëàâäîïôöûüùç", "eeeeaaaiioouuuc")))
    par_cp_ville = c.assign(k=c["cp"] + c["nom"].map(plain)).drop_duplicates("k").set_index("k")[["lat", "lon", "dep"]]
    par_cp = c.sort_values("pop", ascending=False).drop_duplicates("cp").set_index("cp")[["lat", "lon", "dep"]]
    for cle, table in ((d["cp"].where(d["cp"] != "", d["zipCode"]) + d["city"].map(plain), par_cp_ville),
                       (d["cp"].where(d["cp"] != "", d["zipCode"]), par_cp)):
        manque = d["lat"].isna()
        d.loc[manque, ["lat", "lon", "dep"]] = table.reindex(cle[manque]).to_numpy()

    if commune:
        centres = c[c["insee"] == commune]
        titre = f"{centres['nom'].iloc[0]} ({commune})" if len(centres) else commune
    else:
        centres = c[c["dep"].isin(deps)]
        titre = "département" + ("s " if len(deps) > 1 else " ") + ", ".join(deps)
    if not len(centres):
        raise SystemExit(f"Zone inconnue : {commune or deps}")
    loc = d["lat"].notna()
    d["distance_km"] = np.nan
    d.loc[loc, "distance_km"] = dist_min(d.loc[loc, "lat"].to_numpy(float), d.loc[loc, "lon"].to_numpy(float),
                                         centres["lat"].to_numpy(), centres["lon"].to_numpy()).round(0)
    if not commune:
        d.loc[d["dep"].isin(deps), "distance_km"] = 0
    z = d[d["distance_km"] <= rayon].copy()
    if un_par_structure:
        z = z.sort_values("rang_structure").drop_duplicates("structure_id")
    z["department"] = z["dep"]
    z = z.sort_values(["dep", "distance_km", "city", "structure_id"])
    cols = [k for k in pd.read_csv(src, nrows=0).columns] + ["distance_km"]

    nom = nom or f"{conseil} – {titre} – {int(rayon)} km" + (" – 1 par structure" if un_par_structure else "")
    out = data / "sortie" / "export" / "zones"
    out.mkdir(parents=True, exist_ok=True)
    resume = z.groupby("dep").agg(Contacts=("email", "size"), Structures=("structure_id", "nunique"),
                                  **{"Distance max (km)": ("distance_km", "max")}).reset_index() \
        .rename(columns={"dep": "Département"})
    resume.loc[len(resume)] = ["Total", len(z), z["structure_id"].nunique(), z["distance_km"].max()]
    note = pd.DataFrame({"Zone": [titre], "Rayon autour (km)": [rayon], "Conseil": [conseil],
                         "Contacts du conseil (France)": [len(d)], "Non localisés (exclus)": [int((~loc).sum())]})
    tous = z.sort_values("distance_km", kind="stable")[cols]
    with pd.ExcelWriter(out / f"{nom}.xlsx") as w:
        # 1er onglet : tous les contacts, en-têtes en ligne 1 (les outils de mailing ne lisent que celui-là)
        tous.to_excel(w, sheet_name="Tous les contacts", index=False)
        note.to_excel(w, sheet_name="Résumé", index=False)
        resume.to_excel(w, sheet_name="Résumé", index=False, startrow=3)
        for dep, x in z.groupby("dep"):
            x[cols].to_excel(w, sheet_name=str(dep)[:31], index=False)
    tous.to_csv(out / f"{nom}.csv", index=False, encoding="utf-8")
    print(resume.to_string(index=False))
    return out / f"{nom}.xlsx"


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("data_dir")
    p.add_argument("--conseil", required=True, help="identifiant du conseil, ex. pyro-14-juillet")
    p.add_argument("--departements", default="", help="codes séparés par des virgules, ex. 77,91")
    p.add_argument("--commune", default="", help="code INSEE d'une commune centre (à la place des départements)")
    p.add_argument("--rayon", type=float, default=0, help="km autour de la zone (0 : la zone seule)")
    p.add_argument("--un-par-structure", action="store_true", help="garde le meilleur contact de chaque structure")
    p.add_argument("--segments", default="", help="types de structure à garder, séparés par |")
    p.add_argument("--sans", action="append", default=[], help="CSV dont on retire les structures (répétable)")
    p.add_argument("--avec", action="append", default=[], help="CSV dont on garde seulement les structures (répétable)")
    p.add_argument("--nom", default="", help="nom du fichier de sortie")
    a = p.parse_args()
    deps = [x.strip().zfill(2) for x in a.departements.split(",") if x.strip()]
    if not deps and not a.commune:
        p.error("indiquez --departements ou --commune")
    print(zone(Path(a.data_dir), a.conseil, deps, a.commune, a.rayon, a.un_par_structure,
               [x for x in a.segments.split("|") if x], a.sans, a.avec, a.nom))
