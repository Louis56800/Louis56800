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

from build import liste_exclusion, nom_commune_cle
from ciblage import is_webmail, plain, score_contact, type_adresse
from export import REF, STATUTS_ENVOI, ligne_envoi, salutation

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


# Dans une mairie, les boîtes et les personnes qui s'occupent de spectacles ; et celles qui n'en décident pas.
UTILE = re.compile(r"cultur|fete|festiv|animation|evenement|spectacle|associa|communication|cabinet|(direction-?generale|dgs|(^|-)com)$")
ELU = re.compile(r"\b(maire|adjointe?|conseillere?)\b")
PAS_UTILE = re.compile(r"enfance|jeunesse|alsh|scolaire|environnement|destinataire")


def adresses_officielles(d: pd.DataFrame, base: pd.DataFrame) -> pd.DataFrame:
    """Une bonne adresse par mairie ou intercommunalité : celle de l'annuaire de l'État remplace une vieille adresse, la piscine,
    les archives ou la boîte d'une autre commune, et complète l'export. Le service culture ou fêtes, le maire et ses adjoints gardent la leur."""
    labels = json.loads((REF / "conseils.json").read_text())["segments"]
    d = d[(d["segment"] != labels["mairie"]["label"]) | d["structure_id"].str.startswith("mairie:")]  # sinon commune fusionnée : déjà dans l'annuaire
    b = base[base["actif"] & base["segment"].isin(["mairie", "interco"]) & base["verif_statut"].isin(STATUTS_ENVOI)]
    b = b[[not score_contact(s, e, f, "")[3] for s, e, f in zip(b["segment"], b["email"], b["fonction"])]]
    officiel = b["sources"].str.contains("Annuaire de l'administration", regex=False)
    domaine = b["email"].str.split("@").str[1][officiel]
    proprietaire = b["org_id"][officiel].set_axis(domaine)[~(domaine.map(is_webmail) | domaine.duplicated(keep=False)).to_numpy()]

    def utile(email, titre, structure):
        local, dom = re.sub(r"[._]", "-", email.split("@")[0]), email.split("@")[1]
        titre = plain(titre)
        return proprietaire.get(dom, structure) == structure and not PAS_UTILE.search(f"{local} {titre}") and bool(
            UTILE.search(local) or UTILE.search(titre) or ELU.search(titre))
    bons = pd.Series([utile(*x) for x in zip(b["email"], b["fonction"], b["org_id"])], index=b.index)
    b = b.assign(officiel=officiel)[officiel | bons].sort_values(["officiel", "rang_structure"], ascending=[False, True]).drop_duplicates("org_id")
    b = ligne_envoi(b, {"id": d["conseil"].iat[0], "evenement": d["evenement"].iat[0]}, labels)
    b = b[b["segment"].isin(d["segment"])]
    bons = pd.Series([utile(*x) for x in zip(d["email"], d["title"], d["structure_id"])], index=d.index)
    d = d[bons | d["email"].isin(b["email"]) | ~d["structure_id"].isin(b["structure_id"])]
    return pd.concat([d, b[~b["structure_id"].isin(d["structure_id"]) & ~b["email"].isin(d["email"])]], ignore_index=True).fillna("")


def propre(d: pd.DataFrame) -> pd.DataFrame:
    """Applique les règles actuelles à un export plus ancien : mauvais service écarté, formule d'appel, nom de la mairie."""
    cles = {v["label"]: k for k, v in json.loads((REF / "conseils.json").read_text())["segments"].items()}
    d = d[[not score_contact(cles.get(s, ""), e, t, "")[3] for s, e, t in zip(d["segment"], d["email"], d["title"])]].copy()
    d["salutation"] = [salutation(*x) for x in zip(d["title"], d["civilite"], d["firstName"], d["lastName"])]
    mairie = d["segment"] == "Mairie"
    anonyme = mairie & d["company"].str.fullmatch(r"(?i)mairie|marie|commune|h[oô]tel de ville")
    d.loc[anonyme, "company"] = "Mairie - " + d.loc[anonyme, "city"].str.title()
    # Sinon un service rattaché (crèche, salle, centre social), gardé seulement s'il s'occupe de culture ou de fêtes.
    d = d[~mairie | d["company"].str.match(r"(?i)(mairie|commune|ville)\b") | d["email"].str.match(r"[^@]*(cultur|fete|evenement)")]
    # Le registre des associations range aussi des théâtres et des entreprises parmi les comités des fêtes.
    fete = d["company"].map(plain).str.contains(r"fete|animation|loisir|rural|amicale|carnaval|comite|festi|associa|club|mairie|commune")
    return d[(d["segment"] != "Comité des fêtes") | fete]


def commune_sure(officiel: str, societe: str, ville: str) -> str:
    """Nom officiel de la commune, à écrire dans l'objet du message ; vide si ni la ville ni la structure ne le confirment."""
    nom = nom_commune_cle(officiel)
    return officiel if nom and any(f" {nom} " in f" {nom_commune_cle(x)} " for x in (societe, ville)) else ""


def une_par_structure(z: pd.DataFrame) -> pd.DataFrame:
    """La meilleure adresse de chaque structure. Un même lieu a parfois deux identifiants : son nom et son code postal le trahissent.
    On garde alors la structure dont l'adresse porte ce nom, pas celle de son prestataire.
    Un théâtre et son festival ont le même domaine : un seul message, au meilleur des deux contacts."""
    a_son_nom = pd.Series([any(len(mot) > 3 and mot in e.split("@")[1] for mot in re.findall(r"[a-z0-9]+", plain(c)))
                           for e, c in zip(z["email"], z["company"])], index=z.index)
    z = z.assign(a_son_nom=a_son_nom.groupby(z["structure_id"]).transform("any"))
    z = z.sort_values(["a_son_nom", "rang_structure"], ascending=[False, True])
    z = z[z["company"].eq("") | ~z.duplicated(["company", "city", "zipCode"])]
    z = z.sort_values("rang_structure").drop_duplicates("structure_id")
    z = z.sort_values("score", key=pd.to_numeric, ascending=False, kind="stable")
    domaine = z["email"].str.split("@").str[1]
    partage = domaine.map(is_webmail) | domaine.eq("paris.fr") | z["segment"].str.match("Mairie|Communauté")  # plusieurs musées, plusieurs communes
    return z[partage | ~domaine.duplicated()]


# Fichiers achetés à des vendeurs de bases entre 2021 et 2024. L'adresse d'une société (contact@…) reste utilisable.
# L'adresse d'une personne, non : la CNIL limite à 3 ans les données d'un prospect et demande de nommer le vendeur dès le premier message.
SANS_ORIGINE = re.compile(r"Drive : (export-34265|organisation de séminaires|théâtres|BDD (Parc|cinéma|bar))")


def sans_origine(sources: str) -> bool:
    return all(SANS_ORIGINE.match(x) for x in sources.split(" + "))


def origine_inconnue(d: pd.DataFrame) -> pd.Series:
    """Vrai pour une adresse de personne connue seulement par ces fichiers (ni contact@, ni service, ni nom de la société)."""
    def a_part(email, societe, dirigeant, sources):
        if not sans_origine(sources) or type_adresse(email) in ("generique", "service"):
            return False
        if "34265" in sources and not dirigeant:  # « société » sans dirigeant : c'est une personne (« ALDO MOREAU »)
            return True
        local, nom = (re.sub(r"[^a-z0-9]", "", plain(x)) for x in (email.split("@")[0], societe))
        return min(len(local), len(nom)) < 4 or not (local in nom or nom in local)
    return pd.Series([a_part(*x) for x in zip(d["email"], d["company"], d["firstName"] + d["lastName"], d["sources"])], index=d.index)


def situe(d: pd.DataFrame, c: pd.DataFrame) -> pd.DataFrame:
    """Ajoute lat, lon, dep et nom de la commune : code INSEE, sinon code postal + ville, sinon code postal seul,
    sinon la ville seule quand son nom est unique en France, sinon le code postal d'un collègue
    de la même structure, si la ville est la même (« Bagneux ») ou vague (« Greater Paris »)."""
    pos = c.drop_duplicates("insee").set_index("insee")[["lat", "lon", "dep", "nom"]]
    d = d.join(pos, on="code_insee")
    lettres = lambda s: re.sub(r"[^a-z]", "", s.lower().translate(str.maketrans("éèêëàâäîïôöûüùç", "eeeeaaaiioouuuc")))
    c = c[c["cp"] != ""]  # terres australes, sans code postal : tout contact sans code postal y tombait
    par_cp_ville = c.assign(k=c["cp"] + c["nom"].map(lettres)).drop_duplicates("k").set_index("k")[["lat", "lon", "dep", "nom"]]
    par_cp = c.sort_values("pop", ascending=False).drop_duplicates("cp").set_index("cp")[["lat", "lon", "dep", "nom"]]
    par_ville = c.drop_duplicates("insee").assign(k=lambda x: x["nom"].map(nom_commune_cle)).drop_duplicates("k", keep=False).set_index("k")[["lat", "lon", "dep", "nom"]]
    cp = d["cp"].where(d["cp"] != "", d["zipCode"])
    # La ville d'un agent peut être celle où il habite : une mairie se situe par son propre nom.
    ville = d["city"].where(d["segment"] != "Mairie", d["company"].str.replace(r"(?i)^(mairie|ville|commune)\b[ –-]*(de |du |des |d['’])?", "", regex=True))
    vague = d["city"].str.fullmatch(r"(?i)|france|.*(paris|[iî]le-de-france).*")
    for cle, table in ((cp + d["city"].map(lettres), par_cp_ville), (cp, par_cp), (ville.map(nom_commune_cle), par_ville),
                       (d["cp_structure"] + d["city"].map(lettres), par_cp_ville), (d["cp_structure"].where(vague, ""), par_cp)):
        manque = d["lat"].isna()
        d.loc[manque, ["lat", "lon", "dep", "nom"]] = table.reindex(cle[manque]).to_numpy()
    return d


def zone(data: Path, conseil: str, deps: list[str], commune: str, rayon: float, un_par_structure: bool,
         segments: list[str] = (), sans: list[str] = (), avec: list[str] = (), nom: str = "") -> Path:
    src = data / "sortie" / "export" / "conseils" / "csv" / f"{conseil}.csv"
    base = pd.read_parquet(data / "sortie" / "base_maitre.parquet")
    d = propre(adresses_officielles(pd.read_csv(src, dtype=str).fillna(""), base))
    if segments:
        d = d[d["segment"].isin(segments)]
    for f in sans:  # structures d'une autre liste : on ne leur écrit pas deux fois
        x = pd.read_csv(f, dtype=str).fillna("")
        d = d[~d["structure_id"].isin(x["structure_id"]) & ~d["email"].isin(x["email"])]
    for f in avec:  # seulement les structures d'une autre liste
        d = d[d["structure_id"].isin(pd.read_csv(f, dtype=str)["structure_id"])]
    d["cp_structure"] = d["structure_id"].map(base[base["cp"] != ""].drop_duplicates("org_id").set_index("org_id")["cp"]).fillna("")
    base = base[["email", "code_insee", "cp", "rang_structure", "sources", "sous_type"]]
    d = d.merge(base.drop_duplicates("email"), on="email", how="left").fillna({"code_insee": "", "cp": "", "sources": "", "sous_type": ""})
    # Festivals de cinéma, de livres ou d'art : ils n'achètent pas de spectacle.
    d = d[~d["email"].isin(liste_exclusion(data)) & ~((d["segment"] == "Festival") & d["sous_type"].str.match("Cinéma|Livre|Arts visuels"))].copy()
    d["a_part"] = origine_inconnue(d)
    # Pas de nom de personne non plus : ce sont souvent des dirigeants de 2021.
    d.loc[d["sources"].map(sans_origine), ["civilite", "firstName", "lastName", "salutation"]] = ["", "", "", "Madame, Monsieur"]
    d["origine"] = d["sources"].str.replace("OSINT : site ", "site ", regex=False).str.replace("Drive : ", "votre fichier ", regex=False)
    c = communes(data)
    d = situe(d, c)
    interco = d["segment"].str.startswith("Communauté")  # la ville du siège n'est pas son nom
    d["commune"] = ["" if i else commune_sure(*x) for i, *x in zip(interco, d["nom"].fillna(""), d["company"], d["city"])]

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
    a_part, z = z[z["a_part"]], z[~z["a_part"]].copy()
    if un_par_structure:
        z = une_par_structure(z).copy()
    z["department"] = z["dep"]
    z = z.sort_values(["dep", "distance_km", "city", "structure_id"])
    cols = [k for k in pd.read_csv(src, nrows=0).columns] + ["commune", "distance_km", "origine"]

    nom = nom or f"{conseil} – {titre} – {int(rayon)} km" + (" – 1 par structure" if un_par_structure else "")
    out = data / "sortie" / "export" / "zones"
    out.mkdir(parents=True, exist_ok=True)
    resume = z.groupby("dep").agg(Contacts=("email", "size"), Structures=("structure_id", "nunique"),
                                  **{"Distance max (km)": ("distance_km", "max")}).reset_index() \
        .rename(columns={"dep": "Département"})
    resume.loc[len(resume)] = ["Total", len(z), z["structure_id"].nunique(), z["distance_km"].max()]
    note = pd.DataFrame({"Zone": [titre], "Rayon autour (km)": [rayon], "Conseil": [conseil],
                         "Contacts du conseil (France)": [len(d)], "Non localisés (exclus)": [int((~loc).sum())],
                         "À part : adresse d'une personne, fichier acheté": [len(a_part)]})
    tous = z.sort_values("distance_km", kind="stable")[cols]
    with pd.ExcelWriter(out / f"{nom}.xlsx") as w:
        # 1er onglet : tous les contacts, en-têtes en ligne 1 (les outils de mailing ne lisent que celui-là)
        tous.to_excel(w, sheet_name="Tous les contacts", index=False)
        note.to_excel(w, sheet_name="Résumé", index=False)
        resume.to_excel(w, sheet_name="Résumé", index=False, startrow=3)
        if len(a_part):
            a_part[cols].to_excel(w, sheet_name="À part (ne pas envoyer)", index=False)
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
