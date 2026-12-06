"""Transforme les résultats bruts de osint_sites.py en contacts pour build.py.

Usage : python3 osint_vers_contacts.py DOSSIER_DONNEES
  lit   raw/osint/cibles.csv et raw/osint/osint_brut*.jsonl
  écrit raw/osint/contacts_osint.csv (même format que les autres sources)
        raw/osint/elus_delegations.csv (élus culture / fêtes / animation, vérifiés dans le Répertoire des élus)

Règles (modifiables ci-dessous) : un email trouvé sur un site n'est gardé que s'il appartient à la structure
(même domaine, ou messagerie gratuite d'une petite structure, ou domaine qui porte son nom / celui de sa commune),
ou s'il est présenté sur la page comme celui d'une autre structure ciblée (comité des fêtes, APE, club…).
Les emails présents sur plus de 3 sites (agence web, modèle de site, médiateur de la consommation) sont écartés.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))
from ciblage import is_webmail, plain, type_adresse  # noqa: E402
from charger import COLONNES, R, domaine_site  # noqa: E402

EXCLUS = re.compile(r"(webmaster|webmestre|dpo|rgpd|gdpr|privacy|donnees-?personnelles|data-?protection|"
                    r"protection-?(des-?)?donnees|cnil|mediat(eur|ion)|"
                    r"conso|litige|abuse|postmaster|wordpress|wix|jimdo|agence|studio|design|creation|"
                    r"hebergeur|ovh|o2switch|ionos|gandi|hostinger|infomaniak|campagnol|e-monsite)", re.I)
PETITES = {"comite_fetes", "assoc_historique", "festival", "mjc", "union_commerciale", "ecole", "convention_geek",
           "camping", "sport", "office_tourisme", "lieu_reception", "theatre"}
FONCTION = re.compile(r"(pr[eé]sident(?:e)?|vice[- ]pr[eé]sident(?:e)?|secr[eé]taire|tr[eé]sori[eè]re?|"
                      r"directeu?r(?:rice)?(?: [a-zéèê' ]{3,30})?|responsable(?: [a-zéèê' ]{3,40})?|"
                      r"charg[eé]e? de [a-zéèê' ]{3,40}|coordinat(?:eur|rice)(?: [a-zéèê' ]{3,30})?|"
                      r"animat(?:eur|rice)(?: [a-zéèê' ]{3,30})?|programmat(?:eur|rice)|"
                      r"adjointe? (?:au maire )?(?:charg[eé]e? )?(?:de |à |aux |du |des )[a-zéèê' ,]{3,60}|"
                      r"conseill[eè]re? d[eé]l[eé]gu[eé]e? [a-zéèê' ,]{3,60})", re.I)
PERSONNE = re.compile(r"\b(M\.|Mme|Mr|Monsieur|Madame)\s+([A-ZÉÈ][\w'-]+)\s+([A-ZÉÈ][\w'-]+)")


def _h(*p) -> str:
    return hashlib.md5("|".join(map(str, p)).encode()).hexdigest()[:10]


UNIV_UTILE = re.compile(r"(cultur|suac|vie-?etudiante|vie-?de-?campus|campus|bde|asso|evenement|event|communication|"
                        r"spectacle|artist|festival|crous|sport)", re.I)


def rot13_si_masque(email: str) -> str:
    """Adresses masquées en ROT13 par certains sites (ncr.k@tznvy.pbz = ape.x@gmail.com)."""
    import codecs
    dom = email.split("@")[1]
    dec = codecs.decode(email, "rot13")
    return dec if is_webmail(dec.split("@")[1]) and not is_webmail(dom) else email


def tokens(*textes) -> set[str]:
    stop = {"mairie", "ville", "commune", "saint", "sainte", "camping", "hotel", "musee", "festival", "residence",
            "association", "comite", "fetes", "office", "tourisme", "domaine", "chateau", "communaute", "communes",
            "pays", "agglomeration", "village", "vacances", "france", "les", "des", "sur", "sous"}
    out = set()
    for t in textes:
        out |= {w for w in re.findall(r"[a-z]{4,}", plain(t)) if w not in stop}
    return out


GENERIQUES = {"club", "residence", "association", "ecole", "comite des fetes", "comite d'animation", "foyer rural",
              "musee", "festival", "theatre", "mediatheque", "bibliotheque", "creche", "amicale", "ape", "mjc",
              "union sportive", "centre de loisirs", "accueil de loisirs", "office de tourisme", "union commerciale"}


# Sur le site d'une mairie, une adresse qui n'est pas celle de la mairie est souvent celle d'une association locale.
# Ses mots disent laquelle : (expression, segment, libellé). Les autres associations (sport, jumelage…) sont écartées.
ASSOS = [
    (re.compile(r"mjc|foyer|centre[._-]?social|maison[._-]?des[._-]?jeunes"), "mjc", "MJC / foyer"),
    (re.compile(r"comite|cdf|fete|festi|anim(?!o|al|aux|e\b)|foire|carnaval|kermesse|jeunes(?!se[._-]?sporti)|noel(?!le)"), "comite_fetes",
     "Association fêtes et animation"),
    (re.compile(r"^ape|[._-]ape\b|apel|parents|peep|fcpe|soudes|sou[._-]des|amicale[._-]?laique|"
                r"ecole(?![._-]?d[eu]?[._-]?(musique|danse|foot|rugby|tennis|judo|cirque|equitation|voile|ski|surf|peche|"
                r"golf|conduite|art))"), "ecole",
     "Association de parents d'élèves"),
    (re.compile(r"ucia|ucac|^uca\b|commer[cç]|artisan|vitrine"), "union_commerciale", "Union commerciale"),
    (re.compile(r"patrimoine|histoir|sauvegarde"), "assoc_historique", "Association patrimoine / histoire"),
    (re.compile(r"office[._-]?de[._-]?tourisme|tourisme|syndicat[._-]?d[._-]?initiative"), "office_tourisme",
     "Office de tourisme"),
]
MOTS_MAIRIE = re.compile(r"mairie|commune|comm|secretariat|secretaire|accueil|ville|saint|sainte|\d+")
ARTICLES = re.compile(r"(les|des|sur|sous|lez|la|le|de|du|en|et|aux|au|l|d)")


def lettres(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", plain(s))


def noms_commune(nom: str) -> list[str]:
    """Le nom d'une commune tel qu'on l'écrit dans une adresse : saintbonnetlechateau, stbonnetlechateau…"""
    p = plain(nom)
    v = {lettres(p), lettres(re.sub(r"\bsaint(e?)\b", r"st\1", p)), lettres(re.sub(r"^(le|la|les|l')\s*", "", p))}
    return sorted((x for x in v if len(x) >= 4), key=len, reverse=True)


def reste(txt: str, noms: list[str], toks: set[str]) -> str:
    """Ce qui reste d'une adresse ou d'un domaine une fois ôtés le nom de la commune et les mots de mairie."""
    t = lettres(txt)
    for k in noms + sorted(toks, key=len, reverse=True):
        t = t.replace(k, "")
    return MOTS_MAIRIE.sub("", t)


def index_communes(raw: Path) -> dict[str, list[tuple[str, str, str]]]:
    """Par département : (nom en lettres, INSEE, nom) des communes, pour reconnaître mairie.fregouville@…"""
    pop = pd.read_csv(raw / "open" / "pop2021" / "donnees_communes.csv", sep=";", dtype=str)
    idx: dict[str, list] = {}
    for dep, com, nom in zip(pop["DEP"], pop["COM"], pop["Commune"]):
        for n in noms_commune(nom):
            if len(n) >= 5:
                idx.setdefault(dep, []).append((n, com, nom))
    for v in idx.values():
        v.sort(key=lambda x: len(x[0]), reverse=True)
    return idx


def dep_cible(c: dict) -> str:
    ci, cp = c.get("code_insee", ""), c.get("cp", "")
    if ci:
        return ci[:3] if ci.startswith("97") else ci[:2]
    if len(cp) == 5:
        return cp[:3] if cp.startswith("97") else ("2A" if cp < "20200" else "2B") if cp.startswith("20") else cp[:2]
    return ""


def adresse_sur_site_mairie(local: str, dom: str, c: dict, idx: dict):
    """Email trouvé sur le site d'une mairie ou d'une intercommunalité, hors du domaine du site.
    Renvoie ("propre", None) si c'est la structure elle-même, ("autre_mairie", (insee, nom)) si c'est une autre
    mairie du département, ("asso", (segment, libellé)) si c'est une association ciblée, (None, None) sinon."""
    noms = noms_commune(c["ville"]) + noms_commune(re.sub(r"^.*?\s[-–]\s", "", c["organisation"]))
    toks = tokens(c["organisation"], c["ville"])
    webmail = is_webmail(dom)
    label = dom.rsplit(".", 1)[0]
    texte = lettres(local) if webmail else lettres(label) + " " + lettres(local)
    a_son_nom = any(n in lettres(local) for n in noms + list(toks))
    mairie_mot = bool(re.search(r"mairie|commune|^comm?de|secretariat", local)
                      or (not webmail and "mairie" in label))
    # association repérée à ses mots (comité, APE…), sauf si l'adresse dit « mairie » ou « commune »
    if not mairie_mot:
        for rx, seg, lab in ASSOS:
            if rx.search(local if webmail else label):
                return "asso", (seg, lab)
    if c["segment"] == "mairie":
        # messagerie gratuite : l'adresse ne doit contenir que le nom de la commune (ouzilly@orange.fr,
        # commune-de-warlus@orange.fr, mairie.sendets33@wanadoo.fr) ; un mot de plus = une association
        r = reste(local if webmail else label, noms, toks)
        if mairie_mot and len(ARTICLES.sub("", r)) <= 4:
            return "propre", None
        if webmail and a_son_nom and ARTICLES.sub("", r) == "":  # pas « as », « bc », « tc » (clubs sportifs)
            return "propre", None
        if not webmail and len(r) <= 3:
            return "propre", None
        if not webmail and mairie_mot and a_son_nom:
            return "propre", None  # mairie.stsauveurdepeyre@peyreenaubrac.fr (commune nouvelle)
    elif not webmail and not mairie_mot and any(t in label for t in toks):
        return "propre", None  # intercommunalité : domaine à son nom
    if mairie_mot:
        for n, com, nom in idx.get(dep_cible(c), []):
            if n in texte and n not in noms:
                return "autre_mairie", (com, nom)
        if c["segment"] == "mairie" and "mairie" in local and a_son_nom:
            return "propre", None
    return None, None


def nettoyer_org(org: str, lab: str, ville: str) -> str:
    """Nom d'une structure lu dans la page : on coupe au premier numéro, lien, mot de contact ou fonction."""
    o = re.split(r'"\s*>|<|>|\s0\d(?:[ .]?\d{2}|\s*$)|✉|☎|📞|📧|\(|\b\d{5}\b|\s\d{1,4}\s(?:rue|avenue|av|impasse|place|'
                 r"chemin|route|bd|boulevard|all[ée]e|quai|cours)\b|\b(?:Imprimer|Gratuit|Monsieur|Madame|Mme|M\.|"
                 r"pour en|Activit[ée]s?$)|\b(?:contact|courriel|e-?mail|mail|t[ée]l|t[ée]l[ée]phone|pr[ée]sident|horaires?|ouverture|ouvert|accueille|plan d.acc[eè]s|"
                 r"pr[ée]sidente|co-?pr[ée]sidente?s?|secr[ée]taire|tr[ée]sori[eè]re?|plus d|type de|adresse|site|"
                 r"responsable|renseignements?|infos?)\b", org, flags=re.I)[0]
    o = re.sub(r"\s+", " ", o).strip(" -–:,;.|/")
    if "@" in o or "«" in o or (o[:1].islower() and len(o) > 40):  # morceau de phrase, pas un nom
        o = ""
    if len(plain(o)) < 4 or plain(o) in GENERIQUES:
        o = f"{o or lab} – {ville}" if ville else (o or lab)
    return o[:80]


def personne(ctx: str) -> tuple[str, str, str]:
    m = None
    for m in PERSONNE.finditer(ctx[-140:]):
        pass
    if not m:
        return "", "", ""
    civ = "Mme" if m.group(1).lower().startswith(("mme", "madame")) else "M."
    a, b = m.group(2), m.group(3)
    if a.isupper() and not b.isupper():
        return civ, b.title(), a.title()
    if b.isupper() and not a.isupper():
        return civ, a.title(), b.title()
    return "", "", ""


def fonction(ctx: str) -> str:
    m = None
    for m in FONCTION.finditer(ctx[-120:]):
        pass
    f = re.sub(r"\s+", " ", m.group(1)).strip(" ,").capitalize() if m else ""
    return "" if re.search(r"publication|hebergeu|webmaster|site", plain(f)) else f  # mentions légales


def main(data_dir: str):
    raw = Path(data_dir) / "raw"
    osint = raw / "osint"
    cibles = pd.read_csv(osint / "cibles.csv", dtype=str).fillna("")
    cib = {r["org_id"]: r for r in cibles.to_dict("records")}
    brut = [json.loads(l) for f in sorted(osint.glob("osint_brut*.jsonl")) for l in f.open() if l.strip()]

    freq = Counter(e["email"] for r in brut for e in r["emails"])
    dom_sites = Counter()
    for r in brut:
        for d in {e["email"].split("@")[1] for e in r["emails"]}:
            dom_sites[d] += 1

    rows, ecartes, reclasses = [], Counter(), Counter()
    idx = index_communes(raw)
    today = date.today().isoformat()
    ORDRE = {"service": 0, "generique": 1, "nominative": 2, "autre": 3, "hors_cible": 4}
    for r in brut:
        c = cib.get(r["org_id"])
        if not c:
            continue
        host = domaine_site(r["site"])
        # Réseau national (dizaines d'antennes sur un même site) : on garde les 10 adresses les plus utiles
        if len(r["emails"]) > 15:
            r["emails"] = sorted(r["emails"], key=lambda e: ORDRE[type_adresse(e["email"])])[:10]
        toks = tokens(c["organisation"], c["ville"])
        for e in r["emails"]:
            email, ctx = rot13_si_masque(e["email"]), e.get("contexte", "")
            local, dom = email.split("@")
            if re.search(r"\d{6,}", local):
                ecartes["identifiant technique (pas une boîte lue)"] += 1
                continue
            if c["segment"] == "universite" and not UNIV_UTILE.search(local + " " + plain(ctx[-80:])):
                ecartes["service d'université sans lien (scolarité, finances, recherche…)"] += 1
                continue
            meme = dom == host or dom.endswith("." + host) or host.endswith("." + dom)
            if freq[email] > 3 or (not meme and not is_webmail(dom) and dom_sites[dom] > 15):
                ecartes["présent sur trop de sites (modèle, agence, plateforme)"] += 1
                continue
            if EXCLUS.search(email):
                ecartes["webmaster / DPO / médiateur / hébergeur"] += 1
                continue
            if e["segment"] == "":
                ecartes["contexte hors cible (salle, cantine, état civil…)"] += 1
                continue
            autre = e["segment"] != c["segment"]
            lien = None  # pour les sites de mairies : à qui est vraiment cette adresse
            if meme:
                garde = True
            elif autre:
                garde = True  # structure ciblée présentée sur la page (comité, APE, club…)
            elif c["segment"] in ("mairie", "interco"):
                lien, info = adresse_sur_site_mairie(local, dom, c, idx)
                garde = lien is not None
            elif is_webmail(dom):
                garde = c["segment"] in PETITES
            else:
                garde = any(t in dom for t in toks)
            if not garde:
                ecartes["email d'une autre structure (non lié au site)"] += 1
                continue
            civ, pre, nom = personne(ctx)
            ville = c["ville"].title() if c["ville"].isupper() else c["ville"]
            org = nettoyer_org(e["organisation"], e["sous_type"], ville) if autre else c["organisation"]
            seg, st, org_id, insee = e["segment"], e["sous_type"] or c["sous_type"], c["org_id"], c["code_insee"]
            propre = not autre and lien in (None, "propre")
            if lien == "autre_mairie":
                insee, nom_com = info
                org, seg, st, org_id, ville = f"Mairie - {nom_com}", "mairie", "Mairie", f"mairie:{insee}", nom_com
                reclasses["autre mairie du département (nom de la commune dans l'adresse)"] += 1
            elif lien == "asso":
                seg, st = info
                org = f"{st} – {ville}"
                reclasses[f"association locale : {st}"] += 1
            if not propre:
                org_id = (org_id if lien == "autre_mairie" else f"osint:{_h(plain(org), c['cp'])}" if autre
                          else f"osint:{_h(plain(org), local, c['cp'])}")  # associations : une par adresse
            rows.append(R(
                email=email, civilite=civ, prenom=pre, nom=nom, fonction=fonction(ctx),
                organisation=org, segment=seg, sous_type=st,
                adresse=c["adresse"] if propre else "", cp=c["cp"] if lien != "autre_mairie" else "",
                ville=ville, code_insee=insee,
                telephone=c["telephone"] if propre else "", site_web=c["site_web"] if propre else "",
                capacite=c["capacite"] if propre else "", org_id=org_id,
                source=f"OSINT : site {host}", source_date=today, officiel=bool(meme and not autre),
                note_source=f"publié sur {e['page']} — « …{re.sub(chr(10), ' ', ctx[-110:]).strip()} »"))
    out = pd.DataFrame(rows, columns=COLONNES).drop_duplicates("email")
    out.to_csv(osint / "contacts_osint.csv", index=False)
    print(f"{len(out)} contacts gardés sur {sum(len(r['emails']) for r in brut)} emails trouvés "
          f"({sum(1 for r in brut if r['statut'] == 'ok')} sites lus)")
    for k, v in ecartes.most_common():
        print(f"  écartés : {v} — {k}")
    for k, v in reclasses.most_common():
        print(f"  reclassés : {v} — {k}")
    print(out["segment"].value_counts().to_string())

    # Élus culture / fêtes : gardés seulement s'ils siègent au conseil municipal de la commune (RNE)
    use = ["Code de la commune", "Nom de l'élu", "Prénom de l'élu", "Code sexe"]
    rne = pd.read_csv(raw / "open" / "rne_cm.csv", sep=";", dtype=str, usecols=use).fillna("")
    par_commune: dict[str, dict[str, tuple]] = {}
    for code, n, p, sx in zip(rne[use[0]], rne[use[1]], rne[use[2]], rne[use[3]]):
        par_commune.setdefault(code, {})[plain(n)] = (p, n.title(), "Mme" if sx == "F" else "M.")
    deleg = []
    for r in brut:
        c = cib.get(r["org_id"])
        if not c or not c["code_insee"]:
            continue
        elus = par_commune.get(c["code_insee"], {})
        for d in r["delegations"]:
            for t in re.findall(r"[A-ZÉÈ][A-ZÉÈ'\-]{2,}", d["nom"]):
                if plain(t) in elus:
                    pre, nom, civ = elus[plain(t)]
                    deleg.append({"org_id": c["org_id"], "code_insee": c["code_insee"], "civilite": civ,
                                  "prenom": pre, "nom": nom, "delegation": d["fonction"], "page": d["page"]})
                    break
    dl = pd.DataFrame(deleg, columns=["org_id", "code_insee", "civilite", "prenom", "nom", "delegation", "page"])
    pages = osint / "elus_delegations_pages.csv"  # résultats de osint_elus.py (pages « élus » des mairies)
    if pages.exists():
        dl = pd.concat([pd.read_csv(pages, dtype=str).fillna(""), dl], ignore_index=True)
    dl = dl.drop_duplicates(["org_id", "nom"])
    dl.to_csv(osint / "elus_delegations.csv", index=False)
    print(f"{len(dl)} élus culture / fêtes / animation identifiés et vérifiés dans le RNE ({dl['org_id'].nunique()} communes)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
