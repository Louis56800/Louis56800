"""Lecture de chaque source vers un format commun (une ligne = une adresse email d'une structure).

Chaque fonction `charge_*` renvoie une liste de dictionnaires avec les clés de COLONNES.
Pour ajouter une source : écrire une fonction ici et l'ajouter à SOURCES (en bas).
Les fichiers sont lus dans DATA/raw/drive (vos BDD) et DATA/raw/open (données publiques).
"""
from __future__ import annotations

import csv
import json
import re
import warnings
from bisect import bisect_right
from pathlib import Path

import pandas as pd

from ciblage import plain
from verif_email import FIND_EMAILS_RE, normalize

warnings.filterwarnings("ignore")

COLONNES = ["email", "civilite", "prenom", "nom", "fonction", "organisation", "segment", "sous_type",
            "adresse", "cp", "ville", "code_insee", "telephone", "site_web", "population", "capacite",
            "org_id", "source", "source_date", "officiel", "verif_payante", "linkedin", "note_source"]


SUITE = "[\x80-\xbf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]"  # octets de suite UTF-8, lus en latin-1 ou en cp1252
DOUBLE_UTF8 = re.compile(f"[ÂÃÅ]{SUITE}|â{SUITE}{{2}}")


def accents(s: str) -> str:
    """« GÃ©rante » → « Gérante » : plusieurs fichiers ont été enregistrés deux fois en UTF-8."""
    return DOUBLE_UTF8.sub(lambda m: b"".join(c.encode("latin-1" if ord(c) < 256 else "cp1252") for c in m[0]).decode("utf-8", "replace"), s)


def R(**kw) -> dict:
    r = {c: "" for c in COLONNES}
    for k, v in kw.items():
        if v is None or (isinstance(v, float) and pd.isna(v)):
            v = ""
        r[k] = accents(str(v)).strip() if not isinstance(v, bool) else v
    return r


def emails_in(text) -> list[str]:
    if text is None or (isinstance(text, float) and pd.isna(text)):
        return []
    out = []
    for m in FIND_EMAILS_RE.findall(str(text)):
        e, _ = normalize(m)
        if e and e not in out:
            out.append(e)
    return out


def domaine_site(url) -> str:
    u = plain(url)
    u = re.sub(r"^[a-z]+://", "", u).split("/")[0].split("?")[0]
    u = re.sub(r"^www\d?\.", "", u)
    return u if "." in u else ""


def cp_fmt(cp) -> str:
    s = re.sub(r"\D", "", str(cp or ""))
    if len(s) == 4:
        s = "0" + s
    return s[:5] if len(s) >= 5 else ""


def tel_fmt(t) -> str:
    s = re.sub(r"\D", "", str(t or ""))
    if s.startswith("33") and len(s) == 11:
        s = "0" + s[2:]
    if len(s) == 9 and not s.startswith("0"):
        s = "0" + s
    return " ".join(s[i:i + 2] for i in range(0, len(s), 2)) if len(s) == 10 else ""


def xl(path: Path, **kw) -> pd.DataFrame:
    return pd.read_excel(path, dtype=str, **kw).fillna("")


def rd_csv(*a, **kw) -> pd.DataFrame:
    return pd.read_csv(*a, **kw).fillna("")


# ───────────────────────────── Données publiques ─────────────────────────────

def _json_list(s):
    try:
        return json.loads(s) if s else []
    except Exception:
        return []


def charge_annuaire_admin(raw: Path) -> list[dict]:
    """Annuaire de l'administration (service-public.fr) : mairies, intercommunalités, CCAS, bibliothèques."""
    keep = {"mairie": ("mairie", "Mairie"), "epci": ("interco", "Intercommunalité"),
            "ccas": ("ehpad", "CCAS (animations seniors)"), "bibli": ("mediatheque", "Bibliothèque départementale")}
    rows = []
    for x in json.load(open(raw / "open" / "annuaire_admin.json")):
        types = [p.get("type_service_local") for p in _json_list(x.get("pivot"))]
        t = next((t for t in types if t in keep), None)
        if not t:
            continue
        seg, st = keep[t]
        adr = (_json_list(x.get("adresse")) or [{}])[0]
        tel = (_json_list(x.get("telephone")) or [{}])[0].get("valeur", "")
        site = (_json_list(x.get("site_internet")) or [{}])[0].get("valeur", "")
        insee = x.get("code_insee_commune") or ""
        for e in emails_in(x.get("adresse_courriel")):
            rows.append(R(email=e, organisation=x.get("nom", ""), segment=seg, sous_type=st,
                          adresse=" ".join(filter(None, [adr.get("numero_voie"), adr.get("complement1")])),
                          cp=cp_fmt(adr.get("code_postal")), ville=adr.get("nom_commune", ""), code_insee=insee,
                          telephone=tel_fmt(tel), site_web=site,
                          org_id=f"{t}:{insee}" if t in ("mairie", "ccas") and insee else f"sp:{x.get('id')}",
                          source="Annuaire de l'administration (service-public.fr)",
                          source_date=(x.get("date_modification") or "")[:10], officiel=True))
    return rows


def charge_education(raw: Path) -> list[dict]:
    """Annuaire de l'éducation : écoles (maternelles, élémentaires), collèges et lycées."""
    d = rd_csv(raw / "open" / "annuaire_education.csv", sep=";", dtype=str)
    rows = []
    for _, x in d.iterrows():
        t = x.get("type_etablissement")
        if t == "Ecole":
            seg = "ecole"
            st = "École maternelle" if x.get("ecole_maternelle") == "1" and x.get("ecole_elementaire") != "1" else "École élémentaire" if x.get("ecole_elementaire") == "1" and x.get("ecole_maternelle") != "1" else "École primaire"
        elif t in ("Collège", "Lycée", "EREA"):
            seg, st = "college_lycee", t
        else:
            continue
        st += f" ({(x.get('statut_public_prive') or '').lower()})"
        for e in emails_in(x.get("mail")):
            rows.append(R(email=e, organisation=x.get("nom_etablissement"), segment=seg, sous_type=st,
                          adresse=x.get("adresse_1"), cp=cp_fmt(x.get("code_postal")), ville=x.get("nom_commune"),
                          code_insee=x.get("code_commune"), telephone=tel_fmt(x.get("telephone")), site_web=x.get("web"),
                          org_id=f"uai:{x.get('identifiant_de_l_etablissement')}",
                          source="Annuaire de l'éducation (education.gouv.fr)", source_date="2026-12", officiel=True))
    return rows


def charge_festivals(raw: Path) -> list[dict]:
    d = rd_csv(raw / "open" / "festivals.csv", sep=";", dtype=str, encoding="utf-8-sig")
    d.columns = [c.replace("﻿", "") for c in d.columns]
    rows = []
    for _, x in d.iterrows():
        for e in emails_in(x.get("Adresse e-mail")):
            rows.append(R(email=e, organisation=x.get("Nom du festival"), segment="festival",
                          sous_type=x.get("Discipline dominante"), adresse=x.get("Adresse postale"),
                          cp=cp_fmt(x.get("Code postal (de la commune principale de déroulement)")),
                          ville=x.get("Commune principale de déroulement"), code_insee=x.get("Code Insee commune"),
                          site_web=x.get("Site internet du festival"), org_id=f"fest:{x.get('Identifiant')}",
                          note_source=f"période : {x.get('Période principale de déroulement du festival') or '?'}",
                          source="Liste des festivals en France (ministère de la Culture)", source_date="2025-08", officiel=True))
    return rows


# ───────────────────────────── Vos BDD (Drive) ─────────────────────────────

ACTIVITE_SEGMENT = [  # libellé d'activité des annuaires commerciaux → segment
    (r"MAIRIE", "mairie"), (r"BIBLIOTHEQUE|MEDIATHEQUE", "mediatheque"), (r"ECOLES? (MATERNELLE|PRIMAIRE|ELEMENTAIRE)", "ecole"),
    (r"CRECHE|GARDERIE", "creche"), (r"CENTRES? DE LOISIRS POUR ENFANTS", "alsh"),
    (r"PARCS? (D'ATTRACTION|ANIMALIER|ZOOLOGIQUE)|PAINT BALL|BOWLING|LASER", "parc_loisirs"),
    (r"THEATRE|CABARET|MUSIC-HALL|SALLES? DE SPECTACLE", "theatre"),
    (r"SEMINAIRE|CONGRES", "seminaire"), (r"FOIRES|SALONS|EXPOSITION", "salon_foire"),
    (r"LOCATION DE SALLES", "lieu_reception"), (r"HOTEL", "hotel_luxe"), (r"CAMPING|VILLAGE DE VACANCES", "camping"),
    (r"CAFES?, BARS|BARS?\b", "bar_pub"), (r"RESTAURANT", "restaurant"),
    (r"OFFICE DE TOURISME|SYNDICAT D'INITIATIVE|CULTURE, TOURISME", "office_tourisme"),
    (r"ADMINISTRATION DE LA CULTURE", "mairie"),
    (r"ASSOCIATIONS CULTURELLES", "comite_fetes"),
]
ACTIVITE_HORS = re.compile(r"SERVICES A DOMICILE|ENVOI, DISTRIBUTION|AGENCES DE VOYAGES|CHAMBRES D'HOTES|GITES|"
                           r"ENTREPRENEURS ET PRODUCTEURS DE SPECTACLES|ARTISTES DU SPECTACLE|ENSEIGNEMENT|"
                           r"ANIMATION ARTISTIQUE|CASINO")


def segment_activite(*libelles) -> tuple[str, str]:
    lib = " | ".join(str(l) for l in libelles if l and str(l) != "nan")
    if not lib:
        return "", ""
    first = str(libelles[0]) if libelles and libelles[0] and str(libelles[0]) != "nan" else lib
    for rx, seg in ACTIVITE_SEGMENT:
        if re.search(rx, first):
            return seg, first.title()
    if ACTIVITE_HORS.search(first):
        return "hors_cible", first.title()
    for rx, seg in ACTIVITE_SEGMENT:
        if re.search(rx, lib):
            return seg, first.title()
    return "autre", first.title()


def _annuaire_commercial(path: Path, source: str, paid_col="email_status", force_segment=None, sheet=None,
                         date="") -> list[dict]:
    """Format « nom, adresse1, adresse2, codepostal, ville, tel1, tel2, email, activite… » (annuaires achetés)."""
    if path.suffix == ".csv":
        d = rd_csv(path, dtype=str)
    else:
        d = xl(path, sheet_name=sheet) if sheet else xl(path)
    d.columns = [str(c).strip().lower() for c in d.columns]
    rows = []
    for _, x in d.iterrows():
        seg, st = segment_activite(x.get("activite"), x.get("activite1"), x.get("activite2"), x.get("activite3"))
        if force_segment and seg in ("", "autre", force_segment):
            seg = force_segment
        nom = x.get("nom") or ""
        if str(x.get("adresse1") or "") not in ("", "nan") and not re.match(r"^\d", str(x.get("adresse1"))):
            nom = f"{nom} {x.get('adresse1')}".strip()
        for e in emails_in(x.get("email") or x.get("mail")):
            rows.append(R(email=e, organisation=nom, segment=seg, sous_type=st, adresse=x.get("adresse2"),
                          cp=cp_fmt(x.get("codepostal") or x.get("code postal")), ville=x.get("ville"),
                          telephone=tel_fmt(x.get("tel1")), source=source, source_date=date,
                          verif_payante=x.get(paid_col, "") if paid_col else ""))
    return rows


def charge_mairies_drive(raw: Path) -> list[dict]:
    rows = []
    for p in sorted((raw / "drive").glob("valid_mairie_*.csv")):
        dep = p.stem.split("_")[-1]
        if dep == "28":  # format différent
            d = rd_csv(p, dtype=str)
            for _, x in d.iterrows():
                for e in emails_in(x.get("Mail")):
                    rows.append(R(email=e, organisation=" ".join(filter(lambda v: v and v != "nan", [str(x.get("Nom")), str(x.get("Nom bis"))])),
                                  segment="mairie" if "MAIRIE" in str(x.get("Type", "MAIRIE")).upper() or True else "",
                                  sous_type=str(x.get("Type") or ""), adresse=x.get("Adresse "), cp=cp_fmt(x.get("Code postal")),
                                  ville=x.get("Ville"), telephone=tel_fmt(x.get("Telephone")),
                                  source=f"Drive : BDD mairie {dep} (validée)", verif_payante=x.get("email_status")))
        else:
            rows += _annuaire_commercial(p, f"Drive : BDD mairie {dep} (validée)", force_segment="mairie")
    rows += _annuaire_commercial(raw / "drive" / "mairies_modifie.xlsx", "Drive : MAIRIES-MODIFIE (MAIRIE ALL)",
                                 paid_col=None, force_segment="mairie", sheet="MAIRIE ALL", date="2021")
    rows += _annuaire_commercial(raw / "drive" / "mairies_modifie.xlsx", "Drive : MAIRIES-MODIFIE (export)",
                                 paid_col=None, sheet="export", date="2021")
    for dep in ("24", "46", "47", "87"):
        rows += _annuaire_commercial(raw / "drive" / f"mairies_{dep}.xlsx", f"Drive : mairies {dep}", paid_col=None,
                                     force_segment="mairie")
    return rows


def remis_en_face(d: pd.DataFrame, col: str) -> pd.DataFrame:
    """Dans certains fichiers, des adresses ont été supprimées et les suivantes sont remontées de quelques lignes, sans la personne.
    Le nom contenu dans l'adresse (c.dupont@) donne le décalage. Là où il reste incertain, l'adresse perd son nom et sa société."""
    lettres = lambda s: re.sub(r"[^a-z]", "", plain(accents(str(s))))
    gens = [(lettres(p), lettres(n)) for p, n in zip(d["firstName"], d["lastName"])]
    lignes = [i for i, e in enumerate(d[col]) if "@" in str(e)]
    reperes = []  # (ligne de l'adresse, décalage possible) ; le décalage ne peut que grandir de haut en bas
    for i in lignes:
        local = lettres(str(d[col].iat[i]).split("@")[0])
        for j in reversed(range(i, min(i + 100, len(gens)))):
            prenom, nom = gens[j]
            if (len(nom) > 2 and nom in local and (prenom in local or local[0] == prenom[:1])) or (len(prenom) > 2 and prenom == local):
                reperes.append((i, j - i))
    fins, avant = [], {}  # plus longue suite de décalages croissants : écarte les homonymes
    for r in reperes:
        k = bisect_right([x[1] for x in fins], r[1])
        avant[r] = fins[k - 1] if k else None
        fins[k:k + 1] = [r]
    suite, r = {}, fins[-1] if fins else None
    while r:
        suite[r[0]], r = r[1], avant[r]
    ancres = sorted(suite)
    personne = [c for c in d.columns if c not in (col, "email", "domain", "qualification", "qualification_emelia", "email_status")]
    cibles = []
    for i in lignes:
        k = bisect_right(ancres, i)
        haut, bas = (suite[ancres[x]] if 0 <= x < len(ancres) else 0 for x in (k - 1, k - (i in suite)))
        cibles.append(i + haut if haut == bas and len(suite) * 2 > len(lignes) else -1)
    out = d.iloc[lignes].copy()
    out[personne] = d[personne].reset_index(drop=True).reindex(cibles).fillna("").to_numpy()
    return out


def _linkedin(path: Path, source: str, segment: str, date="2024-2026") -> list[dict]:
    """Exports LinkedIn / Emelia (id, email|email_emelia, qualification…, firstName, lastName, title, company…)."""
    d = rd_csv(path, dtype=str) if path.suffix == ".csv" else xl(path)
    d = remis_en_face(d, "email_emelia" if "email_emelia" in d.columns else "email")
    rows = []
    for _, x in d.iterrows():
        e_raw = x.get("email_emelia") if "email_emelia" in d.columns else x.get("email")
        qual = x.get("qualification_emelia") if "qualification_emelia" in d.columns else x.get("qualification")
        if "email_status" in d.columns and str(x.get("email_status")) == "valid":
            qual = "valid"
        for e in emails_in(e_raw)[:1]:
            rows.append(R(email=e, civilite={"male": "M.", "female": "Mme"}.get(str(x.get("gender")).lower(), ""),
                          prenom=x.get("firstName"), nom=x.get("lastName"), fonction=x.get("title"),
                          organisation=x.get("company"), segment=segment,
                          sous_type=x.get("industry"), ville=str(x.get("companyLocation") or x.get("location") or "").split(",")[0],
                          site_web=x.get("companyWebsite"), linkedin=x.get("url"), source=source, source_date=date,
                          verif_payante=qual, note_source=f"secteur LinkedIn : {x.get('industry') or '?'}"))
    return rows


def _apollo(path: Path, source: str, segment: str, header=0) -> list[dict]:
    """Exports « First name, Last name, Title, Email, Person Linkedin URL, Location, Company Name… »."""
    d = rd_csv(path, dtype=str) if path.suffix == ".csv" else xl(path)
    rows = []
    for _, x in d.iterrows():
        for e in emails_in(x.get("Email"))[:1]:
            rows.append(R(email=e, prenom=x.get("First name"), nom=x.get("Last name"), fonction=x.get("Title"),
                          organisation=x.get("Company Name"), segment=segment, ville=str(x.get("Location") or "").split(",")[0],
                          site_web=x.get("Website"), linkedin=x.get("Person Linkedin URL"), source=source,
                          source_date="2024-2026", verif_payante=x.get("email_status", "")))
    return rows


def _google_maps(path: Path, source: str, segment: str) -> list[dict]:
    """Extractions Google Maps (name, website, emails…). L'outil d'extraction mélange parfois les emails
    de commerces voisins : on note le domaine du site pour vérifier ensuite que l'email appartient bien au lieu."""
    d = rd_csv(path, dtype=str) if path.suffix == ".csv" else xl(path)
    rows = []
    seen = set()
    for _, x in d.iterrows():
        key = (x.get("place_id") or x.get("name"))
        if key in seen:
            continue
        seen.add(key)
        cat = str(x.get("main_category") or "")
        seg = segment
        if segment == "restaurant" and re.search(r"bar|pub|cocktail|brasserie", cat, re.I):
            seg = "bar_pub"
        adr = str(x.get("address") or "")
        cp = re.search(r"\b(\d{5})\b", adr)
        for e in emails_in(x.get("emails")):
            rows.append(R(email=e, organisation=x.get("name"), segment=seg, sous_type=cat, adresse=adr,
                          cp=cp.group(1) if cp else "", telephone=tel_fmt(x.get("phone") or x.get("phones")),
                          site_web=x.get("website"), source=source, source_date="2024-2026",
                          verif_payante=x.get("email_status", ""), note_source="extraction Google Maps"))
    return rows


def charge_chateaux(raw: Path) -> list[dict]:
    rows = []
    for p in sorted((raw / "drive").glob("valid_chateau_*.csv")):
        if p.stem in ("valid_chateau_responsable", "valid_chateau_2"):
            continue
        rows += _google_maps(p, f"Drive : châteaux {p.stem.replace('valid_chateau_', '')} (validée)", "chateau")
    for f in ("chateau_normandie.xlsx", "chateau_languedoc_roussillon.xlsx", "chateau_maine_loire_atl_sarthe.xlsx"):
        rows += _google_maps(raw / "drive" / f, f"Drive : {f[:-5].replace('_', ' ')}", "chateau")
    rows += _linkedin(raw / "drive" / "valid_chateau_responsable.csv", "Drive : Château responsable (validée)", "chateau")
    rows += _apollo(raw / "drive" / "valid_chateau_2.csv", "Drive : Château 2 (validée)", "chateau")
    return rows


def charge_personnes(raw: Path) -> list[dict]:
    """Listes de personnes nommées (LinkedIn / Emelia / Apollo)."""
    D = raw / "drive"
    rows = []
    rows += _linkedin(D / "festival_directeur.xlsx", "Drive : Festival directeur", "festival")
    rows += _linkedin(D / "musee_directeur.xlsx", "Drive : Musée directeur", "musee")
    rows += _linkedin(D / "theatre_opera_france.xlsx", "Drive : Théâtre opéra France", "theatre")
    rows += _linkedin(D / "wedding_planner.xlsx", "Drive : Wedding planner", "wedding")
    rows += _linkedin(D / "responsable_evenementiel.xlsx", "Drive : Responsable événementiel", "entreprise_evenementielle")
    rows += _linkedin(D / "responsable_event_2_2.xlsx", "Drive : Responsable event 2 2", "seminaire")
    rows += _linkedin(D / "valid_responsable_event_2_1.csv", "Drive : Responsable event 2 1 (validée)", "seminaire")
    rows += _linkedin(D / "valid_pdg_prod_audiovisuel.csv", "Drive : PDG prod audiovisuel (validée)", "prod_av")
    rows += _linkedin(D / "valid_prod_audiovisuelle.csv", "Drive : Prod audiovisuelle (validée)", "prod_av")
    rows += _apollo(D / "responsable_culture_400.xlsx", "Drive : Bdd responsable culture (400)", "mairie")
    rows += _apollo(D / "export_linkedin_2nd.xlsx", "Drive : export LinkedIn 2nd (artistes jeux vidéo)", "prod_av")
    # Élus et agents de mairie issus de LinkedIn (avant les municipales de mars 2026).
    d = xl(D / "mairie_2.xlsx")
    for _, x in d.iterrows():
        for e in emails_in(x.get("email"))[:1]:
            rows.append(R(email=e, prenom=x.get("firstName"), nom=x.get("lastName"), fonction=x.get("title"),
                          organisation=x.get("company"), segment="mairie", ville=str(x.get("companyLocation") or x.get("location") or "").split(",")[0],
                          source="Drive : Mairie 2 (LinkedIn)", source_date="avant 2026"))
    d = xl(D / "bdd_mairie_arobase.xlsx", header=None)
    for _, x in d.iterrows():
        for e in emails_in(x.get(3))[:1]:
            rows.append(R(email=e, civilite={"Madame": "Mme", "Monsieur": "M."}.get(str(x.get(0)), ""),
                          prenom=x.get(1), nom=x.get(2), fonction=x.get(7), organisation=x.get(9), segment="mairie",
                          site_web=x.get(10), linkedin=x.get(8), ville=str(x.get(12) or "").split(",")[0],
                          verif_payante=f"{x.get(4)}/{x.get(5)}", source="Drive : BDD | Mairie@", source_date="2024"))
    return rows


def charge_divers(raw: Path) -> list[dict]:
    D = raw / "drive"
    rows = []
    for f, src in (("valid_alsh_9dep.csv", "Drive : ALSH 28,41,45,60,72,77,78,91,95 (validée)"),
                   ("valid_centre_loisirs_vacances.csv", "Drive : Centres de loisirs et vacances (validée)")):
        d = rd_csv(D / f, dtype=str)
        for _, x in d.iterrows():
            for e in emails_in(x.get("ADRESSE E-MAIL")):
                rows.append(R(email=e, organisation=x.get("NOM"), segment="alsh", adresse=x.get("ADRESSE"),
                              cp=cp_fmt(x.get("CODE POSTAL")), ville=x.get("VILLE"), telephone=tel_fmt(x.get("TELEPHONE")),
                              source=src, verif_payante=x.get("email_status")))
    d = rd_csv(D / "valid_convention_2.csv", dtype=str)
    for _, x in d.iterrows():
        for col in ("mail", "mail secondaire"):
            for e in emails_in(x.get(col)):
                rows.append(R(email=e, organisation=x.get("Nom"), nom=x.get("Nom.1"), fonction=x.get("Fonction"),
                              segment="convention_geek", ville=x.get("Ville"), telephone=tel_fmt(x.get("téléphone")),
                              note_source=f"date : {x.get('Date')} ; réponse : {x.get('Réponse')}",
                              source="Drive : mail liste convention 2 (validée)", verif_payante=x.get("email_status")))
    d = xl(D / "fous_histoire_orga.xlsx", header=None)
    for v in d[0].tolist():
        for e in emails_in(v):
            rows.append(R(email=e, segment="assoc_historique", source="Drive : adresses orga Fous d'histoire 2023-2024"))
    rows += _annuaire_commercial(D / "parc_attraction_zoo_animation.xlsx", "Drive : BDD Parc attraction, zoo, animation",
                                 paid_col=None, force_segment="parc_loisirs")
    rows += _annuaire_commercial(D / "organisation_seminaires_congres.xls", "Drive : organisation de séminaires, congrès", paid_col=None)
    rows += _annuaire_commercial(D / "theatres.xls", "Drive : théâtres", paid_col=None, force_segment="theatre")
    rows += _google_maps(D / "bar_restaurant_paris.xlsx", "Drive : BDD bar restaurant Paris", "restaurant")
    d = xl(D / "bar_restaurant_77.xlsx", sheet_name="Sheet1")
    d.to_csv("/tmp/_br77.csv", index=False)
    rows += _google_maps(Path("/tmp/_br77.csv"), "Drive : BDD bar restaurant Seine-et-Marne", "restaurant")
    rows += _google_maps(D / "cinema_paris.xlsx", "Drive : BDD cinéma Paris", "cinema")
    d = rd_csv(D / "capfun_cote_azur.csv", dtype=str)
    for _, x in d.iterrows():
        for e in emails_in(" ".join(str(v) for v in x.values[3:12])):
            rows.append(R(email=e, organisation=x.get("name"), segment="camping", site_web=x.get("website"),
                          telephone=tel_fmt(x.get("phone")), source="Drive : BDD CAPFUN Côte d'Azur"))
    # Fichier d'entreprises (2021) avec dirigeants : le code d'activité (NAF) donne le segment.
    naf_seg = {"93.21Z": "parc_loisirs", "82.30Z": "salon_foire", "88.91A": "creche", "87.10A": "ehpad",
               "87.30A": "ehpad", "59.11A": "prod_av", "59.11B": "prod_av", "59.11C": "prod_av", "59.12Z": "prod_av",
               "93.29Z": "entreprise_evenementielle", "93.11Z": "sport", "93.12Z": "sport", "93.19Z": "sport",
               "90.04Z": "theatre", "55.30Z": "camping", "55.20Z": "camping", "56.30Z": "bar_pub", "56.10A": "restaurant",
               "91.02Z": "musee", "91.03Z": "chateau", "94.99Z": "comite_fetes", "85.59B": "hors_cible",
               "85.51Z": "hors_cible", "93.13Z": "hors_cible", "88.10A": "hors_cible", "59.20Z": "hors_cible",
               "90.01Z": "hors_cible", "90.02Z": "hors_cible", "59.14Z": "cinema",
               "85.10Z": "ecole", "85.20Z": "ecole", "85.31Z": "college_lycee", "85.32Z": "college_lycee",
               "85.41Z": "college_lycee", "85.42Z": "universite", "91.04Z": "parc_loisirs", "91.01Z": "mediatheque",
               "88.99B": "mjc", "88.91B": "alsh", "85.52Z": "hors_cible", "88.10B": "hors_cible", "88.10C": "hors_cible",
               "87.90A": "hors_cible", "87.90B": "hors_cible", "87.20A": "hors_cible", "87.30B": "hors_cible",
               "84.13Z": "hors_cible", "94.11Z": "hors_cible", "94.12Z": "hors_cible", "59.13A": "hors_cible",
               "59.13B": "hors_cible", "84.11Z": "mairie"}
    d = xl(D / "export_34265.xlsx")
    for _, x in d.iterrows():
        code = str(x.get("Code activité") or "")
        code = code[:2] + "." + code[2:] if re.match(r"^\d{4}[A-Z]$", code) else code
        seg = naf_seg.get(code, "autre")
        for e in emails_in(x.get("Email")):
            rows.append(R(email=e, civilite=x.get("Civilité dirigeant principal"), prenom=x.get("Prénom dirigeant principal"),
                          nom=x.get("Nom dirigeant principal"), fonction=x.get("Fonction dirigeant principal"),
                          organisation=x.get("Raison sociale"), segment=seg, sous_type=x.get("Libellé activité"),
                          adresse=x.get("Adresse normée ligne 4") or x.get("Adresse normée ligne 3"), cp=cp_fmt(x.get("Code postal")),
                          ville=x.get("Ville"), code_insee=x.get("Code commune"), telephone=tel_fmt(x.get("Tel")),
                          source="Drive : export-34265 (fichier entreprises 2021)", source_date="2021",
                          note_source=f"effectif : {x.get('Tranche Effectif établissement') or '?'}"))
    # Liste achetée « New 30k list » : adresses de particuliers sans structure → archivées d'office.
    d = xl(D / "new_30k_list.xlsx")
    for v in d["Email List"].dropna().tolist():
        for e in emails_in(v):
            rows.append(R(email=e, segment="particulier_achete", source="Drive : New 30k list (liste achetée)"))
    return rows


def charge_prospectacles(raw: Path) -> list[dict]:
    """Extrait de l'annuaire Prospectacles (lieux, festivals, programmations). Le fichier complet dépasse la taille
    lisible depuis le Drive : seule la partie lue (texte, retours à la ligne perdus) est disponible ici. Chaque fiche
    est retrouvée grâce à la colonne PAYS (« France ») ; l'email, la ville et les types sont à position fixe."""
    p = raw / "drive" / "prospectacles_text.txt"
    complet = raw / "drive" / "prospectacles.csv"  # si vous déposez l'export complet en CSV, il est lu à la place
    rows = []
    if complet.exists():
        d = rd_csv(complet, dtype=str)
        recs = [(x.get("STRUCTURES NOM"), x.get("RÉGION"), x.get("CODE POSTAL"), x.get("VILLE"), x.get("EMAIL"),
                 x.get("TÉLÉPHONE"), x.get("SITE WEB"), x.get("TYPES"), x.get("SOUS-TYPES"), x.get("CAPACITÉ"))
                for _, x in d.iterrows()]
    elif p.exists():
        f = list(csv.reader([p.read_text(encoding="utf-8")]))[0]
        recs = []
        for i in range(1, len(f) - 16):
            if f[i] != "France" or not re.match(r"^\d{5}$", f[i + 4] or "") :
                continue
            nom = re.split(r"(?<=[.!?»)])\s+(?=[A-ZÉÈÀÂÎ0-9«\"'])", f[i - 1])[-1].replace("A-PROPOS ", "")
            recs.append((nom, f[i + 1], f[i + 4], f[i + 5], f[i + 6], f[i + 7], f[i + 8], f[i + 10], f[i + 11], f[i + 15]))
    else:
        return rows
    for nom, reg, cp, ville, mail, tel, site, types, stypes, cap in recs:
        t, n = plain(f"{types} {stypes}"), plain(nom)
        seg = ("comite_fetes" if re.search(r"comite (des fetes|d.animation|de coordination)|foyer rural|animation", n) else
               "camping" if "camping" in n else "restaurant" if re.search(r"restaurant|bistro|brasserie", n) else
               "bar_pub" if re.search(r"\bbar\b|\bpub\b|cafe", n) else
               "mediatheque" if re.search(r"bibliotheque|mediatheque", n) else
               "musee" if "musee" in n else "chateau" if "chateau" in n else
               "festival" if re.search(r"festival", t) or re.search(r"festival", plain(nom)) else
               "theatre" if re.search(r"salle|scene|theatre|lieu|cabaret|tiers-lieu|spectacle|opera", t) else
               "mediatheque" if "bibliotheque" in t or "mediatheque" in t else
               "musee" if "musee" in t else "theatre")
        for e in emails_in(mail):
            rows.append(R(email=e, organisation=nom, segment=seg, sous_type=stypes[:120] or types[:120],
                          cp=cp_fmt(cp), ville=ville, telephone=tel_fmt(tel), site_web=site, capacite=cap,
                          source="Drive : Prospectacles (extrait)", source_date="2025-2026"))
    return rows


def charge_corrections(raw: Path) -> dict[str, str]:
    """Feuille « Corrections boîtes mail » : ancienne adresse → nouvelle (confiance haute uniquement)."""
    d = rd_csv(raw / "drive" / "corrections_boites_mail.csv", dtype=str)
    m = {}
    for _, x in d.iterrows():
        old = emails_in(x.get("ancien_email_probable"))
        new = emails_in(x.get("nouvel_email_detecte"))
        if old and len(new) == 1 and str(x.get("confiance")).lower() == "haute" and \
                not re.search(r"noreply|no-reply|notification|google|movinmotion|mypos|tiime|joko|dematis|creanyx",
                              old[0] + new[0]):
            m[old[0]] = new[0]
    return m


SOURCES = [charge_annuaire_admin, charge_education, charge_festivals, charge_mairies_drive, charge_chateaux,
           charge_personnes, charge_divers, charge_prospectacles]
