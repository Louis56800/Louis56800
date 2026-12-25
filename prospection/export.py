"""Exports de la base maître, prêts à l'emploi.

Usage : python3 export.py DOSSIER_DONNEES  →  DOSSIER_DONNEES/sortie/export/
  conseils/Conseil <id>.xlsx       un classeur par conseil (onglets « À envoyer » et « À vérifier ») ;
  conseils/csv/<conseil>.csv       le même, en CSV prêt à importer dans Emelia / Cybermailer :
                                   adresses valides ou probables, meilleur contact de chaque structure
                                   (+ un 2e contact s'il vise précisément le bon service) ;
  conseils/csv/a_verifier/<id>.csv adresses « risque » (vieux fournisseurs, domaines sans serveur mail…) :
                                   à envoyer en petit volume, ou à faire vérifier ;
  familles/<famille>.xlsx          la base active, un onglet par type de structure ; mairies et écoles à part,
                                   en classeurs par groupes de régions (un onglet par région) ;
  archives.xlsx                    contacts écartés et la raison de chaque archivage ;
  a_completer/<famille>.xlsx       structures ciblées pour lesquelles on n'a encore aucun email ;
  statistiques.xlsx                chiffres par segment, conseil, source, raison d'archivage, vérification.

Les règles de sélection sont en haut du fichier (SCORE_2E_CONTACT, STATUTS_ENVOI…).
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))
from charger import domaine_site  # noqa: E402
from structures import toutes_structures  # noqa: E402
import mode_emploi  # noqa: E402

REF = Path(__file__).resolve().parent / "ref"
STATUTS_ENVOI = ("valide", "probable")
SCORE_2E_CONTACT = 85      # un 2e contact par structure s'il vise le bon service (culture@, fetes@, élu…)
MAX_PAR_STRUCTURE = 2
MAX_LIGNES_FICHIER = 25000  # au-delà, plusieurs classeurs par groupes de régions (limite de taille pour le Drive)
MAX_LIGNES_CONSEIL = 60000  # au-delà, un classeur par type de structure


def fichier(nom: str) -> str:
    return re.sub(r'[/\\:*?"<>|]', "-", nom)

COLONNES_FAMILLE = {
    "email": "Email", "verif_statut": "Vérification", "verif_detail": "Détail vérification",
    "score_ciblage": "Score ciblage", "rang_structure": "Rang dans la structure", "civilite": "Civilité",
    "prenom": "Prénom", "nom": "Nom", "fonction": "Fonction", "fonction_cat": "Catégorie de fonction",
    "organisation": "Structure", "sous_type": "Type", "adresse": "Adresse", "cp": "Code postal", "ville": "Ville",
    "departement": "Département", "region": "Région", "population": "Population", "capacite": "Capacité",
    "telephone": "Téléphone", "site_web": "Site web", "linkedin": "LinkedIn", "elu_culture": "Élu(e) culture / fêtes",
    "conseils": "Conseils", "fournisseur_mail": "Messagerie", "sources": "Sources", "source_date": "Date de la source",
    "note_source": "Note", "org_id": "ID structure", "date_maj": "Mis à jour le",
}


def salutation(fonction: str, civilite: str, prenom: str, nom: str) -> str:
    """Début du message. Sans prénom, le « nom » est souvent celui d'une société : on n'écrit pas « Monsieur GROUPE RECREA »."""
    if fonction.startswith("Maire (destinataire"):
        return "Madame la Maire" if civilite == "Mme" else "Monsieur le Maire"
    if not (prenom and nom):
        return "Madame, Monsieur"
    if civilite not in ("M.", "Mme"):
        return "Bonjour"
    return f"{'Madame' if civilite == 'Mme' else 'Monsieur'} {nom.title() if nom.isupper() else nom}"


def nom_propre(o) -> str:
    """Nom de structure tel qu'il apparaîtra dans l'email : sans reste de code HTML ni guillemets orphelins."""
    o = re.split(r'"\s*>|<|>', str(o or ""))[0]
    o = o.replace('""', '"').strip()
    if len(o) > 1 and o[0] == o[-1] == '"':
        o = o[1:-1]
    if o.count('"') % 2:
        o = o.replace('"', "")
    return re.sub(r"\s+", " ", o).strip(" -–:,;")


def ligne_envoi(d: pd.DataFrame, action: dict, labels: dict) -> pd.DataFrame:
    out = pd.DataFrame({
        "email": d["email"], "firstName": d["prenom"], "lastName": d["nom"], "civilite": d["civilite"],
        "salutation": [salutation(*x) for x in zip(d["fonction"], d["civilite"], d["prenom"], d["nom"])], "company": d["organisation"].map(nom_propre),
        "title": d["fonction"], "city": d["ville"], "zipCode": d["cp"], "department": d["departement"],
        "region": d["region"], "phone": d["telephone"], "website": d["site_web"],
        "segment": d["segment"].map(lambda s: labels.get(s, {}).get("label", s)),
        "conseil": action["id"], "evenement": action.get("evenement", ""), "population": d["population"],
        "elu_culture": d["elu_culture"], "verification": d["verif_statut"], "score": d["score_ciblage"],
        "structure_id": d["org_id"],
    })
    return out


def selection(base: pd.DataFrame, segments: list[str], statuts) -> pd.DataFrame:
    d = base[base["actif"] & base["segment"].isin(segments) & base["verif_statut"].isin(statuts)]
    # 2e contact seulement s'il vise une personne ou un service précis : jamais une 2e boîte générique de la même mairie.
    precis = ~d["type_adresse"].isin(["generique", "autre"]) & ~d["fonction"].str.startswith("Maire (destinataire")
    d = d[(d["rang_structure"] == 1) | ((d["score_ciblage"] >= SCORE_2E_CONTACT) & (d["rang_structure"] <= 3) & precis)]
    d = d.sort_values(["org_id", "rang_structure"]).groupby("org_id").head(MAX_PAR_STRUCTURE)
    return d.sort_values(["departement", "ville", "organisation", "rang_structure"])


CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def ecrire_xlsx(path: Path, onglets: dict[str, pd.DataFrame]):
    with pd.ExcelWriter(path, engine="openpyxl") as w:
        for nom, df in onglets.items():
            df = df.apply(lambda c: c.map(lambda v: CTRL.sub(" ", v) if isinstance(v, str) else v))
            df.to_excel(w, sheet_name=re.sub(r"[\[\]:*?/\\]", "-", nom)[:31], index=False)
            ws = w.sheets[re.sub(r"[\[\]:*?/\\]", "-", nom)[:31]]
            ws.freeze_panes = "B2"
            ws.auto_filter.ref = ws.dimensions
            for col in ws.columns:
                largeur = max([len(str(col[0].value or ""))] + [len(str(c.value or "")) for c in col[1:200]])
                ws.column_dimensions[col[0].column_letter].width = min(45, max(9, largeur + 2))


# L'écriture des classeurs prend l'essentiel du temps : trois à la fois.
POOL = ProcessPoolExecutor(3)
ECRITURES = []


def xlsx(path: Path, onglets: dict[str, pd.DataFrame]):
    ECRITURES.append(POOL.submit(ecrire_xlsx, path, onglets))


def main(data_dir: str):
    DATA = Path(data_dir)
    base = pd.read_parquet(DATA / "sortie" / "base_maitre.parquet")
    if "elu_culture" not in base.columns:
        base["elu_culture"] = ""
    ref = json.loads((REF / "conseils.json").read_text())
    labels = ref["segments"]
    out = DATA / "sortie" / "export"
    if out.exists():
        shutil.rmtree(out)
    for sous in ("conseils/csv", "conseils/csv/a_verifier", "familles", "a_completer"):
        (out / sous).mkdir(parents=True, exist_ok=True)

    # 1. Un fichier par conseil
    mois_nom = ["", "janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
    resume_conseils = []
    for a in ref["actions"]:
        ok = selection(base, a["segments"], STATUTS_ENVOI)
        risque = selection(base, a["segments"], ("risque",))
        if len(ok):
            env = ligne_envoi(ok, a, labels)
            ver = ligne_envoi(risque, a, labels)
            env.to_csv(out / "conseils" / "csv" / f"{a['id']}.csv", index=False, encoding="utf-8")
            if len(ver):
                ver.to_csv(out / "conseils" / "csv" / "a_verifier" / f"{a['id']}.csv", index=False, encoding="utf-8")
            if len(env) <= MAX_LIGNES_CONSEIL:
                xlsx(out / "conseils" / f"Conseil {a['id']}.xlsx", {"À envoyer": env, "À vérifier (risque)": ver})
            else:  # trop gros pour un seul classeur : un par type de structure
                for seg, e in env.groupby("segment"):
                    xlsx(out / "conseils" / fichier(f"Conseil {a['id']} – {seg}.xlsx"),
                         {"À envoyer": e, "À vérifier (risque)": ver[ver["segment"] == seg]})
        lim = ref["limites"].get(a["id"], {})
        resume_conseils.append({
            "Conseil": a["id"], "Événement": a.get("evenement", ""),
            "Mois d'envoi": ", ".join(mois_nom[m] for m in a["mois"]),
            "Date limite": f"{lim['j']} {mois_nom[lim['m']]}" if lim.get("m") else "dans le mois",
            "Types de structures": ", ".join(labels.get(s, {}).get("label", s) for s in a["segments"]),
            "Contacts à envoyer": len(ok), "Structures couvertes": ok["org_id"].nunique(),
            "Dont valides": int((ok["verif_statut"] == "valide").sum()),
            "Dont nommés": int((ok["prenom"] != "").sum()),
            "À vérifier (risque)": len(risque),
            "Fichier": f"Conseil {a['id']}" if len(ok) else "(aucun contact : voir « À compléter »)",
        })

    # 2. Base active par famille
    actifs = base[base["actif"]].sort_values(["segment", "departement", "ville", "org_id", "rang_structure"])
    familles = {}
    for seg, info in labels.items():
        familles.setdefault(info["groupe"], []).append(seg)
    for fam, segs in familles.items():
        onglets = {}
        for s in segs:
            x = actifs[actifs["segment"] == s]
            if not len(x):
                continue
            lab = labels[s]["label"]
            if len(x) <= MAX_LIGNES_FICHIER:
                onglets[lab] = x[list(COLONNES_FAMILLE)].rename(columns=COLONNES_FAMILLE)
                continue
            # Gros segment (mairies, écoles) : des classeurs séparés, par groupes de régions
            x = x.assign(region=x["region"].replace("", "Région inconnue"))
            groupes, cour, n = [], [], 0
            for reg, nb in x["region"].value_counts().sort_index().items():
                if cour and n + nb > MAX_LIGNES_FICHIER:
                    groupes.append(cour)
                    cour, n = [], 0
                cour.append(reg)
                n += nb
            groupes.append(cour)
            for k, regs in enumerate(groupes, 1):
                y = x[x["region"].isin(regs)]
                xlsx(out / "familles" / fichier(f"{fam} – {lab} ({k} sur {len(groupes)}).xlsx"),
                     {r[:31]: z[list(COLONNES_FAMILLE)].rename(columns=COLONNES_FAMILLE) for r, z in y.groupby("region")})
        if onglets:
            xlsx(out / "familles" / fichier(f"{fam}.xlsx"), onglets)

    # 3. Archives
    arch = base[~base["actif"]].copy()
    arch["famille_raison"] = arch["archive_raison"].str.replace(r"\s*[:(].*$", "", regex=True)
    cols = ["email", "archive_raison", "segment", "organisation", "prenom", "nom", "fonction", "ville",
            "departement", "verif_statut", "sources"]
    noms = {"email": "Email", "archive_raison": "Raison de l'archivage", "segment": "Segment",
            "organisation": "Structure", "prenom": "Prénom", "nom": "Nom", "fonction": "Fonction", "ville": "Ville",
            "departement": "Département", "verif_statut": "Vérification", "sources": "Sources"}
    part = arch[arch["segment"] == "particulier_achete"]
    autres = arch[arch["segment"] != "particulier_achete"].sort_values(["famille_raison", "segment"])
    xlsx(out / "archives.xlsx", {
        "Raisons": arch["archive_raison"].str.replace(r" \(.*$| : .{30,}$", "", regex=True).value_counts()
        .rename_axis("Raison").reset_index(name="Contacts"),
        "Archivés": autres[cols].rename(columns=noms),
        "Liste particuliers (30k)": part[["email", "archive_raison", "sources"]].rename(columns=noms),
    })

    # 4. Structures à compléter (aucun email actif)
    st = toutes_structures(DATA / "raw")
    couverts_id = set(actifs["org_id"])
    couverts_dom = set(actifs["domaine"])
    st["dom"] = st["site_web"].map(domaine_site)
    manque = st[~st["org_id"].isin(couverts_id) & ~(st["dom"].isin(couverts_dom) & (st["dom"] != ""))].copy()
    manque["Conseils"] = manque["segment"].map(
        lambda s: " | ".join(a["id"] for a in ref["actions"] if s in a["segments"]))
    manque["segment"] = manque["segment"].map(lambda s: labels.get(s, {}).get("label", s))
    cols = {"segment": "Segment", "organisation": "Structure", "sous_type": "Type", "adresse": "Adresse",
            "cp": "Code postal", "ville": "Ville", "telephone": "Téléphone", "site_web": "Site web",
            "capacite": "Capacité", "registre": "Registre", "Conseils": "Conseils", "org_id": "ID structure"}
    manque = manque.sort_values(["segment", "cp"])
    lab_fam = {v["label"]: v["groupe"] for v in labels.values()}
    for fam, y in manque.groupby(manque["segment"].map(lab_fam).fillna("Autres")):
        xlsx(out / "a_completer" / fichier(f"À compléter – {fam}.xlsx"),
             {seg: x[list(cols)].rename(columns=cols) for seg, x in y.groupby("segment")})

    # 5. Statistiques
    resume = []
    for s, x in base.groupby("segment"):
        a_ = x[x["actif"]]
        resume.append({"Segment": labels.get(s, {}).get("label", s), "Famille": labels.get(s, {}).get("groupe", "—"),
                       "Emails": len(x), "Actifs": len(a_), "Archivés": len(x) - len(a_),
                       "Structures couvertes": a_["org_id"].nunique(),
                       "Valides": int((a_["verif_statut"] == "valide").sum()),
                       "Probables": int((a_["verif_statut"] == "probable").sum()),
                       "Risque": int((a_["verif_statut"] == "risque").sum()),
                       "Contacts nommés": int((a_["prenom"] != "").sum()),
                       "Structures sans email (à compléter)": int((manque["segment"] == labels.get(s, {}).get("label", s)).sum())})
    src = base.assign(src=base["sources"].str.split(" \\+ ")).explode("src")
    par_source = src.groupby("src").agg(
        Emails=("email", "size"), Actifs=("actif", "sum"),
        Invalides=("verif_statut", lambda v: int((v == "invalide").sum())),
        Risque=("verif_statut", lambda v: int((v == "risque").sum()))).reset_index().rename(columns={"src": "Source"})
    par_source["% gardés"] = (100 * par_source["Actifs"] / par_source["Emails"]).round(0)
    verif = pd.crosstab(base["fournisseur_mail"].replace("", "?"), base["verif_statut"]).reset_index()
    archivage = arch["archive_raison"].str.replace(r" \(.*$| : .{30,}$", "", regex=True).value_counts() \
        .rename_axis("Raison").reset_index(name="Contacts")
    resume = pd.DataFrame(resume).sort_values("Actifs", ascending=False)
    xlsx(out / "statistiques.xlsx", {
        "Segments": resume,
        "Conseils": pd.DataFrame(resume_conseils),
        "Sources": par_source.sort_values("Emails", ascending=False),
        "Vérification": verif,
        "Archivage": archivage,
    })
    for e in ECRITURES:
        e.result()  # remonte l'erreur éventuelle d'un classeur
    osint = {"sites": 0, "contacts": int(base["sources"].str.contains("OSINT").sum())}
    for f in (DATA / "raw" / "osint").glob("osint_brut*.jsonl"):
        osint["sites"] += sum(1 for line in f.open() if '"statut": "ok"' in line)
    mode_emploi.ecrire(out, base, resume, pd.DataFrame(resume_conseils), archivage, len(manque), osint)
    print(pd.DataFrame(resume_conseils)[["Conseil", "Contacts à envoyer", "Structures couvertes", "Dont nommés",
                                         "À vérifier (risque)"]].to_string(index=False))
    print(f"À compléter : {len(manque)} structures sans email")
    return out


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
