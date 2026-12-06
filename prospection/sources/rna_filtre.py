"""Extrait du Répertoire national des associations (RNA, data.gouv.fr) les associations utiles
aux conseils : comités des fêtes, unions commerciales, associations historiques / médiévales,
offices de tourisme associatifs, MJC, associations de parents d'élèves, carnavals, festivals,
conventions geek. Seules les associations actives (position A, non dissoutes) sont gardées.

Usage : python3 rna_filtre.py DOSSIER_RNA SORTIE.csv
Le RNA ne publie pas d'email : la colonne site web sert à l'enrichissement OSINT.
"""
import csv
import re
import sys
from pathlib import Path

csv.field_size_limit(10**8)

REGLES = [
    ("comite_fetes", re.compile(r"\b(comit[ée]s? des f[êe]tes|comit[ée] d.animation|comit[ée] de festivit|foyer rural|"
                                r"amicale (des f[êe]tes|la[iï]que)|f[êe]tes? (de la |du )?(village|quartier)|animation (du village|locale))\b", re.I)),
    ("union_commerciale", re.compile(r"\b(union (des )?commer[cç]|association (des )?commer[cç]ants|"
                                     r"vitrines? de|commer[cç]ants et artisans|shop ?in|club des commer[cç]ants|"
                                     r"manager de (centre[- ]ville|commerce))\b", re.I)),
    ("assoc_historique", re.compile(r"\b(m[ée]di[ée]v|reconstitution|histoire vivante|f[êe]tes? historiques?|"
                                    r"chevaler|templiers?|vikings?|son et lumi[èe]re|spectacle historique|"
                                    r"compagnie d.armes|renaissance|patrimoine vivant)\b", re.I)),
    ("office_tourisme", re.compile(r"\b(office (de|du|intercommunal de) tourisme|syndicat d.initiative)\b", re.I)),
    ("mjc", re.compile(r"\b(maison des jeunes et de la culture|m\.?j\.?c\.?\b|centre social|maison pour tous|"
                       r"foyer des jeunes)\b", re.I)),
    ("ecole", re.compile(r"\b(parents d.[ée]l[èe]ves|a\.?p\.?e\.?\b|sou des [ée]coles|amicale (de l.[ée]cole|des parents)|"
                         r"coop[ée]rative scolaire|caisse des [ée]coles)\b", re.I)),
    ("convention_geek", re.compile(r"\b(manga|cosplay|japan|japon|geek|pop ?culture|jeux? vid[ée]o|comic ?con|"
                                   r"science[- ]fiction|fantasy|steampunk|harry potter|star wars)\b", re.I)),
    ("festival", re.compile(r"\bfestival\b", re.I)),
    ("comite_fetes", re.compile(r"\b(carnaval|corso|f[êe]te (votive|patronale|foraine)|feux? de la saint[- ]jean|"
                                r"march[ée] de no[ëe]l)\b", re.I)),
]


def classe(titre: str, objet: str) -> str:
    t = f"{titre} || {objet}"
    for seg, rx in REGLES:
        if rx.search(titre or ""):
            return seg
    for seg, rx in REGLES:
        if seg in ("convention_geek", "festival"):
            continue  # trop large dans l'objet : seulement sur le titre
        if rx.search(objet or ""):
            return seg
    return ""


def main(dossier: str, sortie: str):
    champs = ["rna", "siret", "segment", "titre", "objet", "adresse", "cp", "ville", "code_insee",
              "site_web", "date_creation", "maj"]
    n = k = 0
    with open(sortie, "w", newline="", encoding="utf-8") as out:
        w = csv.writer(out)
        w.writerow(champs)
        for p in sorted(Path(dossier).glob("*.csv")):
            with open(p, newline="", encoding="utf-8-sig", errors="replace") as f:
                for r in csv.DictReader(f, delimiter=";"):
                    n += 1
                    if r.get("position") != "A" or (r.get("date_disso") or "0001").strip()[:4] not in ("0001", ""):
                        continue
                    seg = classe(r.get("titre", ""), r.get("objet", ""))
                    if not seg:
                        continue
                    k += 1
                    adr = " ".join(x for x in [r.get("adrs_numvoie"), r.get("adrs_typevoie"), r.get("adrs_libvoie")] if x and x != "_")
                    w.writerow([r["id"], r.get("siret", ""), seg, r.get("titre", ""), (r.get("objet") or "")[:300],
                                adr, r.get("adrs_codepostal", ""), r.get("adrs_libcommune", ""),
                                r.get("adrs_codeinsee", ""), (r.get("siteweb") or "").strip(),
                                r.get("date_creat", ""), r.get("maj_time", "")])
    print(f"{n} associations lues, {k} retenues → {sortie}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
