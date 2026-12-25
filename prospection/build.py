"""Construit la base maître de prospection CREANYX.

Étapes : lecture de toutes les sources → corrections connues → nettoyage des emails → rattachement
à la commune (code INSEE, département, région, population) → maire en exercice (RNE) → vérification
(DNS + preuves) → ciblage (fonction, score) → archivage motivé → dédoublonnage → rang dans la structure
→ conseils concernés → exports.

Usage : python3 build.py DOSSIER_DONNEES
  DOSSIER_DONNEES/raw/drive : vos fichiers (Drive) ; DOSSIER_DONNEES/raw/open : données publiques ;
  DOSSIER_DONNEES/raw/osint : résultats de osint_sites.py (facultatif) ;
  DOSSIER_DONNEES/sortie : résultats.
Les données personnelles restent dans DOSSIER_DONNEES, jamais dans le dépôt Git.
"""
from __future__ import annotations

import asyncio
import json
import re
import sys
import time
from datetime import date
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))

from ciblage import is_webmail, plain, score_contact, type_adresse  # noqa: E402
from charger import COLONNES, SOURCES, charge_corrections, domaine_site  # noqa: E402
from structures import structures_annuaire  # noqa: E402
from verif_email import DnsCache, check_domains, load_disposable, normalize, verdict, STATUS_RANK  # noqa: E402

REF = Path(__file__).resolve().parent / "ref"
TODAY = date.today().isoformat()


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ───────────── Référentiel des communes ─────────────

def nom_commune_cle(s: str) -> str:
    s = plain(s)
    s = re.sub(r"[-'’]", " ", s)
    s = re.sub(r"\bst\b", "saint", s)
    s = re.sub(r"\bste\b", "sainte", s)
    s = re.sub(r"\b(cedex|arrondissement|\d+e|\d+er)\b.*$", "", s)
    s = re.sub(r"^(l |le |la |les )", "", s)
    return re.sub(r"\s+", " ", s).strip()


def referentiel_communes(raw: Path):
    pop = pd.read_csv(raw / "open" / "pop2021" / "donnees_communes.csv", sep=";", dtype=str)
    communes = {r.COM: {"nom": r.Commune, "dep": r.DEP, "region": r["Région"], "population": int(r.PMUN)}
                for _, r in pop.iterrows()}
    # (code postal, nom) → INSEE grâce aux adresses de l'annuaire de l'administration
    cp_nom = {}
    for x in json.load(open(raw / "open" / "annuaire_admin.json")):
        insee = x.get("code_insee_commune")
        if not insee:
            continue
        try:
            adr = (json.loads(x.get("adresse") or "[]") or [{}])[0]
        except Exception:
            continue
        cp, nom = adr.get("code_postal", ""), adr.get("nom_commune", "")
        if cp and nom:
            cp_nom.setdefault((cp, nom_commune_cle(nom)), insee)
    dep_nom = {}
    for code, c in communes.items():
        dep_nom.setdefault((c["dep"], nom_commune_cle(c["nom"])), code)
    return communes, cp_nom, dep_nom


def dep_de_cp(cp: str) -> str:
    if not cp or len(cp) != 5:
        return ""
    if cp.startswith("97"):
        return cp[:3]
    if cp.startswith("20"):
        return "2A" if int(cp) < 20200 else "2B"
    return cp[:2]


def maires(raw: Path) -> dict:
    """Maire en exercice par commune (Répertoire national des élus). La date de naissance n'est jamais lue."""
    use = ["Code de la commune", "Nom de l'élu", "Prénom de l'élu", "Code sexe", "Libellé de la fonction"]
    d = pd.read_csv(raw / "open" / "rne_cm.csv", sep=";", dtype=str, usecols=use)
    d = d[d["Libellé de la fonction"].fillna("").str.match(r"^Maire$|^Maire délégué")]
    out = {}
    for _, x in d.iterrows():
        if x["Libellé de la fonction"] == "Maire" or x["Code de la commune"] not in out:
            out[x["Code de la commune"]] = (x["Code sexe"], x["Prénom de l'élu"], x["Nom de l'élu"].title())
    return out


def elus_index(raw: Path) -> set:
    """(nom, prénom) de tous les conseillers municipaux en exercice, pour repérer les élus partis en 2026."""
    use = ["Nom de l'élu", "Prénom de l'élu"]
    d = pd.read_csv(raw / "open" / "rne_cm.csv", sep=";", dtype=str, usecols=use)
    return {(plain(a), plain(b)) for a, b in zip(d["Nom de l'élu"], d["Prénom de l'élu"])}


# ───────────── Conseils ─────────────

def conseils_par_segment() -> dict[str, list[str]]:
    d = json.loads((REF / "conseils.json").read_text())
    m: dict[str, list[str]] = {}
    for a in d["actions"]:
        for s in a["segments"]:
            m.setdefault(s, []).append(a["id"])
    return m


# ───────────── Programme principal ─────────────

def main(data_dir: str):
    DATA = Path(data_dir)
    raw = DATA / "raw"
    out = DATA / "sortie"
    out.mkdir(parents=True, exist_ok=True)

    log("Lecture des sources…")
    rows = []
    for f in SOURCES:
        r = f(raw)
        log(f"  {f.__name__}: {len(r)} lignes")
        rows += r
    osint = raw / "osint" / "contacts_osint.csv"
    if osint.exists():
        o = pd.read_csv(osint, dtype=str).fillna("")
        rows += [{c: x.get(c, "") for c in COLONNES} for x in o.to_dict("records")]
        log(f"  OSINT : {len(o)} lignes")
    df = pd.DataFrame(rows, columns=COLONNES).fillna("")
    df["officiel"] = df["officiel"].map(lambda v: v is True or str(v).strip().lower() in ("true", "1", "oui"))

    # Corrections connues (adresses remplacées)
    corr = charge_corrections(raw)
    df["remplacee_par"] = df["email"].map(corr).fillna("")
    if corr:
        repl = df[df["remplacee_par"] != ""].copy()
        repl["email"] = repl["remplacee_par"]
        repl["remplacee_par"] = ""
        repl["note_source"] = "nouvelle adresse signalée par le destinataire (feuille Corrections)"
        repl["verif_payante"] = ""
        df = pd.concat([df, repl], ignore_index=True)
    log(f"Total brut : {len(df)} lignes, corrections appliquées : {len(corr)}")

    # Normalisation
    notes = {}
    emails = []
    for e in df["email"]:
        n, nt = normalize(e)
        emails.append(n)
        if nt:
            notes[n] = "; ".join(nt)
    df["email"] = emails
    df["domaine"] = df["email"].str.split("@").str[-1]
    df["cp"] = df["cp"].fillna("")

    # Communes
    log("Rattachement aux communes…")
    communes, cp_nom, dep_nom = referentiel_communes(raw)
    insee = []
    for cp, ville, ci in zip(df["cp"], df["ville"], df["code_insee"]):
        if ci and ci in communes:
            insee.append(ci)
            continue
        k = nom_commune_cle(ville)
        code = cp_nom.get((cp, k)) or dep_nom.get((dep_de_cp(cp), k), "")
        insee.append(code)
    df["code_insee"] = insee
    # Mairies encore sans commune : même domaine qu'une mairie connue (email officiel ou site) → même commune
    annuaire = structures_annuaire(raw).assign(domaine="")  # sites des mairies, même quand elles ne publient pas d'adresse
    connues = pd.concat([df[(df["segment"] == "mairie") & (df["code_insee"] != "")], annuaire[annuaire["segment"] == "mairie"]])
    dom_insee: dict[str, set] = {}
    for dom, site, ci in zip(connues["domaine"], connues["site_web"], connues["code_insee"]):
        for k in (dom if not is_webmail(dom) else "", domaine_site(site)):
            if k:
                dom_insee.setdefault(k, set()).add(ci)
    dom_insee = {k: next(iter(v)) for k, v in dom_insee.items() if len(v) == 1}
    manque = (df["segment"] == "mairie") & (df["code_insee"] == "")
    df.loc[manque, "code_insee"] = df.loc[manque, "domaine"].map(dom_insee).fillna("")
    log(f"  mairies rattachées par leur domaine : {int((manque & (df['code_insee'] != '')).sum())}")
    df["departement"] = [communes[c]["dep"] if c in communes else dep_de_cp(cp) for c, cp in zip(df["code_insee"], df["cp"])]
    df["region"] = [communes[c]["region"] if c in communes else "" for c in df["code_insee"]]
    df["population"] = [str(communes[c]["population"]) if (c in communes and s in ("mairie", "interco", "comite_fetes", "union_commerciale")) else p
                        for c, s, p in zip(df["code_insee"], df["segment"], df["population"])]
    df.loc[(df["segment"] == "mairie") & (df["code_insee"] != "") & (df["org_id"] == ""), "org_id"] = "mairie:" + df["code_insee"]

    # Maire en exercice pour les adresses génériques de mairie
    mm = maires(raw)
    # adresse générale (mairie@, accueil@, commune.x@…) : pas une personne nommée, pas un service (culture@…)
    generale = df["email"].map(lambda e: type_adresse(e) in ("generique", "autre") or "mairie" in e.split("@")[0])
    is_mairie_gen = (df["segment"] == "mairie") & (df["prenom"] == "") & (df["code_insee"].isin(mm.keys())) & generale
    elu = df.loc[is_mairie_gen, "code_insee"].map(mm)
    df.loc[is_mairie_gen, "civilite"] = elu.map(lambda m: "Mme" if m[0] == "F" else "M.")
    df.loc[is_mairie_gen, "prenom"] = elu.str[1]
    df.loc[is_mairie_gen, "nom"] = elu.str[2]
    df.loc[is_mairie_gen, "fonction"] = "Maire (destinataire de l'adresse générique)"
    log(f"  maires rattachés : {int(is_mairie_gen.sum())}")

    # Vérification DNS
    log("Vérification des domaines (DNS)…")
    cache = DnsCache(DATA / "dns_cache.json")
    doms = sorted({d for d in df["domaine"] if d and "." in d})
    asyncio.run(check_domains(doms, cache, concurrency=32, progress=lambda a, b: log(f"  {a}/{b} domaines")))
    disp = load_disposable()
    bounced = set(corr.keys())
    exclus = liste_exclusion(DATA)
    log(f"  liste d'exclusion (rebonds, désinscriptions) : {len(exclus)} adresses")
    st, det, prov = [], [], []
    for e, off, paid in zip(df["email"], df["officiel"], df["verif_payante"]):
        dom = cache.get(e.split("@")[-1]) if "@" in e else None
        v = verdict(e, [notes[e]] if e in notes else [], dom, disp, official=bool(off),
                    paid=str(paid).split("/")[0], bounced=e in bounced)
        st.append(v.statut)
        det.append(v.detail)
        prov.append(v.fournisseur)
    df["verif_statut"], df["verif_detail"], df["fournisseur_mail"] = st, det, prov
    df["verif_date"] = TODAY

    # Ciblage
    log("Ciblage…")
    elus = elus_index(raw)
    sc, cat, typ, arch = [], [], [], []
    for r in df.itertuples():
        s, c, t, a = score_contact(r.segment, r.email, r.fonction, r.organisation, r.source)
        if not a:
            a = raison_archivage(r, t, elus)
        sc.append(s if not a else 0)
        cat.append(c)
        typ.append(t)
        arch.append(a)
    df["score_ciblage"], df["fonction_cat"], df["type_adresse"], df["archive_raison"] = sc, cat, typ, arch
    ex = df["email"].map(exclus).fillna("")
    df.loc[ex != "", "archive_raison"] = "liste d'exclusion : " + ex[ex != ""]
    df.loc[df["verif_statut"] == "invalide", "archive_raison"] = df["archive_raison"].where(
        df["archive_raison"] != "", "email invalide : " + df["verif_detail"])

    # Dédoublonnage par email : on garde la meilleure ligne, on fusionne les sources
    log("Dédoublonnage…")
    df["_off"] = df["officiel"].astype(int) * (1 + (df["segment"] == "mairie"))  # boîte partagée avec le CCAS : c'est la mairie qu'on garde
    df["_vr"] = df["verif_statut"].map(STATUS_RANK).fillna(0)
    df["_named"] = (df["prenom"] != "").astype(int)
    df = df.sort_values(["email", "_off", "_vr", "score_ciblage", "_named"], ascending=[True, False, False, False, False])
    sources = df.groupby("email")["source"].apply(lambda s: " + ".join(dict.fromkeys(x for x in s if x)))
    segs = df.groupby("email")["segment"].apply(lambda s: ", ".join(dict.fromkeys(x for x in s if x)))
    df = df.drop_duplicates("email", keep="first").copy()
    df["sources"] = df["email"].map(sources)
    df["segments_vus"] = df["email"].map(segs)
    df = df[df["email"].str.contains("@")]

    # Identifiant de structure, rang du contact dans la structure
    def org_key(r):
        if r.org_id:
            return r.org_id
        if r.domaine and not is_webmail(r.domaine):
            return f"dom:{r.domaine}"
        return f"nom:{plain(r.organisation)[:40]}|{r.cp}" if r.organisation else f"email:{r.email}"
    df["org_id"] = [org_key(r) for r in df.itertuples()]
    df["actif"] = df["archive_raison"] == ""
    df["_q"] = df["score_ciblage"] + df["verif_statut"].map({"valide": 8, "probable": 5, "risque": -15, "inconnu": -5, "invalide": -100}).fillna(0)
    df = df.sort_values(["org_id", "actif", "_q"], ascending=[True, False, False])
    df["rang_structure"] = df.groupby("org_id").cumcount() + 1

    # Conseils
    cps = conseils_par_segment()
    df["conseils"] = df["segment"].map(lambda s: " | ".join(cps.get(s, [])))

    # Élus chargés de la culture / des fêtes trouvés sur les sites des mairies (vérifiés dans le RNE)
    el = raw / "osint" / "elus_delegations.csv"
    df["elu_culture"] = ""
    if el.exists():
        e = pd.read_csv(el, dtype=str).fillna("")
        txt = e.assign(t=e["civilite"] + " " + e["prenom"] + " " + e["nom"] + " (" + e["delegation"] + ")")
        m = txt.groupby("org_id")["t"].apply(lambda s: " ; ".join(s.head(3)))
        df["elu_culture"] = df["org_id"].map(m).fillna("")
        log(f"  élus culture / fêtes rattachés : {df['elu_culture'].ne('').sum()} lignes")

    df["date_maj"] = TODAY
    df = df.drop(columns=[c for c in df.columns if c.startswith("_")])
    df.to_parquet(out / "base_maitre.parquet", index=False)
    log(f"Base : {len(df)} emails uniques, {int(df['actif'].sum())} actifs, {int((~df['actif']).sum())} archivés")
    return df


def liste_exclusion(DATA: Path) -> dict[str, str]:
    """Toutes les adresses des fichiers déposés dans DATA/exclusion (CSV, Excel ou texte : rebonds exportés
    d'Emelia / Cybermailer, désinscriptions, « ne plus contacter »…) → archivées avec le nom du fichier."""
    from charger import emails_in
    out = {}
    d = DATA / "exclusion"
    if not d.exists():
        return out
    for f in sorted(d.iterdir()):
        try:
            if f.suffix.lower() in (".xlsx", ".xls"):
                txt = pd.read_excel(f, dtype=str, header=None, sheet_name=None)
                txt = "\n".join(x.to_csv(index=False) for x in txt.values())
            else:
                txt = f.read_text(errors="replace")
        except Exception:
            continue
        for e in emails_in(txt):
            out.setdefault(e, f.stem)
    return out


TITRE_ELU = re.compile(r"\b(maire|adjoint|adjointe|conseill)", re.I)


# Services d'une mairie sans lien avec les spectacles (lus dans le nom de la structure des listes « mairie »)
SERVICE_HORS = re.compile(r"gens du voyage|maison d.arret|\bsdis\b|pompiers|incendie|\bcio\b|orientation|cantine|"
                          r"restauration scolaire|securite des pistes|\bcaf\b|allocations|finances publiques|tresor public|"
                          r"emploi|guichet|caisse des ecoles|medico|\bcms\b|relais assistan|\bram\b|gymnase|piscine|"
                          r"aire d.accueil|dechet|assainissement|eau potable|cimetiere|police|gendarmerie|tribunal|impots|"
                          r"mission locale|transport|voirie|services? techniques?|urbanisme|etat civil|cadastre|logement|"
                          r"habitat|maison de sante|hopital|dentaire|prison")
PUBLIC = re.compile(r"mairie|\bville|commun|municip|metropol|agglo|\bcc\b|hotel de ville|conseil|departement|region|"
                    r"prefecture|syndic|sivom|sivu|territoire|\bpays\b|collectivit|epci|interco|\bmaire\b|\belue?s?\b|"
                    r"adjoint|cabinet|ccas|centre social|socio|culturel|bibliotheque|mediatheque|jeunesse|animation|"
                    r"festivit|sport|loisirs|enfance|ecole|office de tourisme|salle|foyer|maison")
CULTURE_AGRICOLE = re.compile(r"vegetal|maraich|agricol|agronom|legum|cellulaire|grandes cultures|viticul|horticul|semence")
ETRANGER = {"it", "be", "uk", "ch", "nl", "dk", "au", "ca", "de", "es", "pt", "pl", "se", "no", "fi", "at", "cz", "ru",
            "cn", "jp", "us", "br", "ma", "tn", "dz", "sn", "lu", "mc", "ie", "gr", "hu", "ro", "il", "in", "za", "mx",
            "ar", "nz", "sg", "hk", "tr", "ua", "edu", "ci", "cm", "mg", "mu", "qc"}


# Fichiers de personnes trouvées par leur poste : la société doit avoir un rapport avec l'offre (un joaillier n'est pas un musée).
SCENE = (r"festival|theatr|performing|\bscenes?\b|spectacle|entertainment|compagnie|\bcie\b|cabaret|concert|music|jazz|gaite|"
         r"opera.(comique|national|de )")
METIER = {
    "musee": r"museum|musee|\bzoo|aquarium|parc de|chateau|domaine|monument|memorial|palais|fondation|cite de l|tourisme",
    "prod_av": r"media|movie|film|sound|audio|video|broadcast|animation|photograph|advertis|marketing|entertainment|performing|event|"
               r"design|music|artist|public relation|prod|studio|\btv\b|tele|image|picture|agence|agency",
    "entreprise_evenementielle": r"event|evenement|agence|agency|advertis|public relation|wedding|mariage|travel|entertainment|"
                                 r"performing|spectacle|prod|congres|seminaire",
    "festival": SCENE, "theatre": SCENE}


PLATEFORME = re.compile(r"(instagram|facebook|linkedin|youtube|spotify|pinterest|eventbrite|mariages|adobe|google)\.")


def raison_archivage(r, type_adr: str, elus: set) -> str:
    """Archivage des contacts qui ne visent pas la bonne personne. Chaque raison est écrite en clair."""
    seg = r.segment
    if seg == "particulier_achete":
        return "liste achetée d'adresses de particuliers : prospection interdite sans consentement (RGPD), risque de pièges à spam"
    if seg == "hors_cible":
        return f"activité hors cible : {r.sous_type}"
    if seg in ("", "autre", "cinema"):
        return f"structure sans lien avec un conseil ({r.sous_type or r.organisation or 'type inconnu'})"
    if r.source.startswith("Drive : export LinkedIn 2nd"):
        return "graphistes / artistes de jeux vidéo : ne programment pas de spectacles"
    org = plain(r.organisation)
    if r.domaine.rsplit(".", 1)[-1] in ETRANGER:
        return "adresse à l'étranger (hors France)"
    if PLATEFORME.match(r.domaine):
        return f"adresse devinée sur le domaine d'une plateforme ({r.domaine})"
    if re.search(r"\bcultur", plain(r.fonction)) and CULTURE_AGRICOLE.search(plain(r.fonction)):
        return "« culture » au sens agricole ou scientifique, pas culturel"
    if seg == "mairie" and not r.source.startswith(("OSINT", "Annuaire")):
        elu_ou_mairie = re.search(r"\bmairie\b|hotel de ville|\bville de\b|commune de|\bmaire\b|adjoint|\belue?\b",
                                  org + " " + plain(r.fonction))
        if SERVICE_HORS.search(org) and not elu_ou_mairie:
            return f"service municipal sans lien avec les spectacles ({r.organisation})"
        if r.fonction and not PUBLIC.search(org + " " + plain(r.fonction)):
            return f"travaille dans une entreprise privée, pas en mairie ({r.organisation})"
    if r.source.startswith("Drive : Bdd responsable culture") and not re.search(r"mairie|ville|commune|agglo|communaute|metropole|departement|region|theatre|festival|musee|mediatheque|culture", org):
        return "« People & Culture » = ressources humaines en entreprise, pas un service culturel"
    if r.source.startswith("Drive : BDD | Mairie@") and not re.search(r"mairie|ville|commune|agglo|communaute|metropole", org):
        return f"ne travaille pas dans une collectivité ({r.organisation})"
    if r.source.startswith("Drive : Mairie 2") and TITRE_ELU.search(r.fonction or "") and r.nom:
        if (plain(r.nom), plain(r.prenom)) not in elus:
            return "n'est plus élu(e) depuis les municipales de mars 2026 (absent du Répertoire national des élus)"
    if "Google Maps" in (r.note_source or "") and r.site_web:
        ds = domaine_site(r.site_web)
        dom = r.domaine
        if ds and not is_webmail(dom) and dom != ds and not dom.endswith("." + ds) and not ds.endswith("." + dom):
            name_tokens = {t for t in re.findall(r"[a-z]{4,}", plain(r.organisation))}
            if not any(t in dom for t in name_tokens):
                return f"email d'une autre structure, collecté par erreur ({dom} ≠ site {ds})"
    if "Google Maps" in (r.note_source or "") and is_webmail(r.domaine):
        local = r.email.split("@")[0]
        name_tokens = {t for t in re.findall(r"[a-z]{4,}", plain(r.organisation))} - {"chateau", "domaine", "restaurant", "parc"}
        if r.site_web and name_tokens and not any(t in local for t in name_tokens):
            return "adresse personnelle sans lien visible avec le lieu (collectée par erreur ?)"
    ind = plain(r.note_source)
    if re.search(r"secteur linkedin : (musicians|artists and writers|performing arts)", ind) and seg == "festival":
        if not re.search(r"festival|programm|direct|president|fondat", plain(r.fonction)):
            return "artiste / musicien (concurrent ou fournisseur, pas organisateur)"
    if ind.startswith("secteur linkedin") and seg in METIER and not re.search(METIER[seg], f"{ind} {org} {plain(r.fonction)}"):
        return f"structure sans rapport avec l'offre ({r.organisation})"
    return ""


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
