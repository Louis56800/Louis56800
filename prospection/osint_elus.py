"""OSINT ciblé : l'élu(e) chargé(e) de la culture, des fêtes ou de l'animation dans chaque commune.

Pour chaque site de mairie : lit la page « élus / équipe municipale / conseil municipal ». Y cherche
les conseillers en exercice de la commune (Répertoire national des élus), puis la délégation écrite à côté
de leur nom (« adjointe à la culture et aux festivités »…). Seuls les élus présents au RNE sont gardés : une page
d'avant les municipales de 2026 ne produit donc rien de faux.

Usage : python3 osint_elus.py DOSSIER_DONNEES [--part i/n] [--concurrence 40]
  lit   raw/osint/cibles.csv (segment mairie) et raw/open/rne_cm.csv
  écrit raw/osint/elus_pages_<part>.jsonl (reprise automatique), puis
        python3 osint_elus.py DOSSIER_DONNEES --fusion  →  raw/osint/elus_delegations_pages.csv
"""
from __future__ import annotations

import asyncio
import csv
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))
from ciblage import plain  # noqa: E402
from osint_sites import UA, fetch, filtrer_liens, robots, texte, LONG  # noqa: E402

LIEN_ELUS = re.compile(r"(elus|equipe[-_ ]?municipale|conseil[-_ ]?municipal|municipalite|vos[-_ ]?elus|"
                       r"le[-_ ]?maire|organigramme|commissions?)", re.I)
CHEMINS = ("/les-elus", "/elus", "/conseil-municipal", "/equipe-municipale")
THEME = re.compile(r"\b(culture|culturel\w*|fetes?|festivites?|festivals?|animations?|evenement\w*|vie associative|"
                   r"associations|patrimoine|loisirs|tourisme)\b")
ROLE_MOT = re.compile(r"(?:\d+\s*(?:er|e|eme|ere)\s+)?(?:maire[- ]adjointe?|adjointe?|conseill[eè]re?(?: municipale?)?"
                      r"(?: d[eé]l[eé]gu[eé]e?)?|d[eé]l[eé]gu[eé]e?)\b")
HORS = re.compile(r"\b(presentation|deliberation|acces rapide|annuaire|actualite|compte[- ]rendu|ordre du jour|seance|"
                  r"membre|suppleant|titulaire|syndicat|siege|sivom|sivu|recrutement|independant|consultant)")


def plain11(s: str) -> str:
    """Comme plain() mais caractère pour caractère (même longueur) : les positions valent dans le texte d'origine."""
    import unicodedata
    out = []
    for c in s:
        d = [x for x in unicodedata.normalize("NFKD", c) if not unicodedata.combining(x)]
        x = (d[0] if d else c).lower()
        out.append(x if len(x) == 1 else c)
    return "".join(out)


def _phrase(txt: str) -> str:
    """Coupe la délégation au prochain rôle, à la fin de phrase ou à 150 caractères."""
    m = ROLE_MOT.search(txt, 8)
    txt = txt[:m.start()] if m else txt
    return re.split(r"[.;|]", txt[:150])[0].strip(" ,:-–")


def liens_elus(page: str, base: str, host: str) -> list[str]:
    page = LONG.sub(" ", page)
    cands = [(m.group(1), re.sub(r"<[^<>]*>", " ", m.group(2))) for m in
             re.finditer(r'<a\s[^<>]*href=["\']([^"\'#<>]+)["\'][^<>]*>(.{0,300}?)</a>', page, re.I | re.S)]
    cands += [(m.group(1), "") for m in re.finditer(r'(?:href|url)\\?["\']?\s*[:=]\s*\\?["\']((?:https?:)?/[^"\'\\\s<>]{1,200})', page, re.I)]
    ok = [(h, l) for h, l in cands if LIEN_ELUS.search(plain(urlparse(h).path + " " + l))]
    out = filtrer_liens([(h, l + " culture") for h, l in ok], base, host)  # filtrer_liens exige un mot utile
    return sorted(out, key=lambda u: (0 if re.search(r"elus|equipe|conseil", plain(u)) else 1, len(u)))[:3]


def delegations(txt: str, elus: list[tuple]) -> list[dict]:
    """elus : [(nom_plain, prenom_plain, prenom, nom, civ)].
    Renvoie les élus dont la délégation (écrite juste après le nom, ou juste avant : « Adjointe à la culture :
    Marie Dupont ») porte sur la culture, les fêtes, l'animation, la vie associative, le patrimoine ou le tourisme."""
    base = re.sub(r"\s+", " ", txt)
    t = plain11(base)
    pos = []
    for nomp, prep, pre, nom, civ in elus:
        for m in re.finditer(r"\b" + re.escape(nomp) + r"\b", t):
            zone = t[max(0, m.start() - 40):m.end() + 40]
            mp = re.search(r"\b" + re.escape(prep) + r"\b", zone)
            if mp:  # le prénom doit être à côté (évite homonymes et noms de rue)
                a = min(m.start(), max(0, m.start() - 40) + mp.start())
                b = max(m.end(), max(0, m.start() - 40) + mp.end())
                pos.append((a, b, pre, nom, civ))
    pos.sort()
    out = []
    for i, (a, b, pre, nom, civ) in enumerate(pos):
        suiv = pos[i + 1][0] if i + 1 < len(pos) and pos[i + 1][0] >= b else len(t)
        prec = pos[i - 1][1] if i > 0 and pos[i - 1][1] <= a else 0
        avant, apres = t[max(prec, a - 160):a], t[b:min(suiv, b + 220)]
        m = ROLE_MOT.search(apres)
        # « Rôle : Nom » : le rôle qui suit se termine par « : » juste avant la personne suivante → il est à elle
        role_du_suivant = bool(m) and suiv - b <= 220 and apres.rstrip().endswith(":")
        if m and m.start() <= 40 and not role_du_suivant:
            d0, fin = b + m.start(), min(suiv, b + 220)
        else:
            ms = list(ROLE_MOT.finditer(avant))
            if not ms or len(avant) - ms[-1].start() > 130:
                continue
            d0, fin = max(prec, a - 160) + ms[-1].start(), a
        ph = _phrase(t[d0:fin])
        if THEME.search(ph) and not HORS.search(ph):
            texte_orig = base[d0:d0 + len(ph)].strip(" ,:-–")
            out.append({"civilite": civ, "prenom": pre, "nom": nom, "delegation": texte_orig[:140]})
    return out


async def traiter(session, c: dict, elus: list[tuple], sem) -> dict:
    site = re.sub(r"^(https?://)?", "https://", c["site_web"].strip(), count=1)
    res = {"org_id": c["org_id"], "code_insee": c["code_insee"], "pages": [], "delegations": []}
    async with sem:
        st, final, page = await fetch(session, site)
        if not page:
            return res
        host = urlparse(final).netloc
        root = f"{urlparse(final).scheme}://{host}"
        urls = liens_elus(page, final, host)
        if not urls:
            urls = [root + p for p in CHEMINS[:2]]
        rp = await robots(session, root)
        textes = [texte(page)]
        for u in urls:
            if rp and not rp.can_fetch(UA, u):
                continue
            st, fu, p = await fetch(session, u)
            if p:
                res["pages"].append(fu)
                textes.append(texte(p))
            await asyncio.sleep(0.3)
    vus = set()
    for t in textes:
        for d in delegations(t, elus):
            if d["nom"] not in vus:
                vus.add(d["nom"])
                res["delegations"].append(d)
    return res


async def main_async(DATA: Path, part: str, conc: int):
    import aiohttp
    osint = DATA / "raw" / "osint"
    cibles = pd.read_csv(osint / "cibles.csv", dtype=str).fillna("")
    cibles = cibles[(cibles["segment"] == "mairie") & (cibles["code_insee"] != "")]
    pop = DATA / "raw" / "open" / "pop2021" / "donnees_communes.csv"
    if pop.exists():  # les plus grandes communes d'abord : un passage partiel couvre déjà l'essentiel
        p = pd.read_csv(pop, sep=";", dtype=str).set_index("COM")["PMUN"].astype(int)
        cibles = cibles.assign(_pop=cibles["code_insee"].map(p).fillna(0)).sort_values("_pop", ascending=False)
    cibles = cibles.to_dict("records")
    if part:
        i, n = map(int, part.split("/"))
        cibles = [c for k, c in enumerate(cibles) if k % n == i]
    sortie = osint / f"elus_pages_{part.replace('/', 'sur') or 'tout'}.jsonl"
    deja = set()
    for f in osint.glob("elus_pages_*.jsonl"):
        deja |= {json.loads(l)["org_id"] for l in f.open() if l.strip()}
    todo = [c for c in cibles if c["org_id"] not in deja]
    use = ["Code de la commune", "Nom de l'élu", "Prénom de l'élu", "Code sexe"]
    rne = pd.read_csv(DATA / "raw" / "open" / "rne_cm.csv", sep=";", dtype=str, usecols=use).fillna("")
    codes = {c["code_insee"] for c in todo}
    rne = rne[rne[use[0]].isin(codes)]
    par_commune: dict[str, list] = {}
    for code, nom, pre, sx in zip(rne[use[0]], rne[use[1]], rne[use[2]], rne[use[3]]):
        if len(plain(nom)) >= 3:
            par_commune.setdefault(code, []).append((plain(nom), plain(pre), pre, nom.title(), "Mme" if sx == "F" else "M."))
    print(f"{len(todo)} mairies à lire ({len(deja)} déjà faites)", flush=True)
    sem = asyncio.Semaphore(conc)
    conn = aiohttp.TCPConnector(limit=conc * 2, limit_per_host=2, ttl_dns_cache=300)
    q: asyncio.Queue = asyncio.Queue()
    for c in todo:
        q.put_nowait(c)
    t0, n = time.time(), 0
    async with aiohttp.ClientSession(trust_env=True, connector=conn,
                                     headers={"User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9"}) as session:
        with sortie.open("a") as f:
            async def ouvrier():
                nonlocal n
                while not q.empty():
                    c = q.get_nowait()
                    try:
                        r = await asyncio.wait_for(traiter(session, c, par_commune.get(c["code_insee"], []), sem), 90)
                    except Exception:
                        r = {"org_id": c["org_id"], "code_insee": c["code_insee"], "pages": [], "delegations": []}
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
                    n += 1
                    if n % 500 == 0:
                        f.flush()
                        print(f"  {n}/{len(todo)}, {n / max(1, time.time() - t0):.1f}/s", flush=True)
            await asyncio.gather(*(ouvrier() for _ in range(conc)))
    print(f"  terminé : {n}", flush=True)


COUPE = re.compile(r"\s(?:Contacter|Contact|E-?mail|Courriel|Tél\.?|Téléphone|PDF|Télécharger|Lire la suite|En savoir plus|"
                   r"Voir (?:la|le|les|sa|son)|Groupe|Liste|Permanence|Communistes|Socialistes|Majorité|Opposition|"
                   r"[Pp]lus d.informations|Agenda|Il n.y a|Aucun|home|Accueil|group|Rendez-vous|Prendre|Retour|"
                   r"Partager|Imprimer|Suivez|Facebook|Newsletter|Actualités|Cookies)\b|"
                   r"%[0-9a-fA-F]{2}|×|\s(?:Premi[eè]re?|Deuxi[eè]me|Troisi[eè]me|Quatri[eè]me|Cinqui[eè]me|Sixi[eè]me|"
                   r"Septi[eè]me|Huiti[eè]me|Neuvi[eè]me|Dixi[eè]me|Onzi[eè]me|Douzi[eè]me)\b|\s[A-ZÉÈ][a-zéèëï-]+\s[A-ZÉÈ]{2,}")
BATI = re.compile(r"(travaux|urbanisme|bati|vert|voirie|batiment|immobilier|cadre de vie|naturel)")


def nettoyer_delegation(d: str) -> str:
    """Coupe ce qui suit la délégation sur la page (bouton Contacter, élu suivant, document…). '' si hors sujet."""
    d = COUPE.split(d)[0].strip(" -–:,·|")
    d = re.sub(r"(?:\s+(?:M\.|Mme|Mr|Monsieur|Madame|Les conseillers|\d+|[•■▪]))+$", "", d).strip(" -–:,·|")
    p = plain(d)
    themes = {m.group(1) for m in THEME.finditer(p)}
    if not themes or HORS.search(p) or (themes <= {"patrimoine"} and BATI.search(p)):
        return ""
    if themes <= {"associations", "loisirs", "vie associative"} and "sporti" in p:
        return ""  # sport seulement (« associations sportives »)
    return d


def fusion(DATA: Path):
    osint = DATA / "raw" / "osint"
    rows = []
    for f in sorted(osint.glob("elus_pages_*.jsonl")):
        for l in f.open():
            if not l.strip():
                continue
            r = json.loads(l)
            for d in r["delegations"]:
                rows.append({"org_id": r["org_id"], "code_insee": r["code_insee"], **d,
                             "page": (r["pages"] or [""])[0]})
    df = pd.DataFrame(rows, columns=["org_id", "code_insee", "civilite", "prenom", "nom", "delegation", "page"])
    df["delegation"] = df["delegation"].map(nettoyer_delegation)
    df = df[df["delegation"] != ""]
    # adjoint(e) d'abord, puis conseiller délégué, puis simple membre d'une commission
    df["_p"] = df["delegation"].map(lambda d: 2 if "commission" in plain(d) else 0 if "adjoint" in plain(d) else 1)
    df = df.sort_values(["org_id", "_p"]).drop_duplicates(["org_id", "nom"]).drop(columns="_p")
    df.to_csv(osint / "elus_delegations_pages.csv", index=False, quoting=csv.QUOTE_MINIMAL)
    print(f"{len(df)} élus culture / fêtes trouvés dans {df['org_id'].nunique()} communes")


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("--part", default="")
    ap.add_argument("--concurrence", type=int, default=40)
    ap.add_argument("--fusion", action="store_true")
    a = ap.parse_args()
    if a.fusion:
        fusion(Path(a.data))
    else:
        asyncio.run(main_async(Path(a.data), a.part, a.concurrence))
