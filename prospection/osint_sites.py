"""OSINT : lit les pages publiques des sites officiels pour trouver les contacts publiés.

Pour chaque site (mairie, camping, musée, festival, EHPAD, association…) :
  - lit la page d'accueil puis jusqu'à 6 pages utiles (contact, culture, fêtes, animation, associations,
    services, élus, mentions légales…), en respectant robots.txt ;
  - relève les emails publiés (liens mailto, texte, adresses masquées « [at] » ou par Cloudflare) ;
  - lit le texte autour de chaque email pour savoir à qui il appartient (service culturel, comité des fêtes,
    école, médiathèque…) ;
  - relève les élus chargés de la culture / des fêtes (nom + délégation) quand la page les présente.

Données publiques uniquement, publiées par les structures elles-mêmes, collectées pour une prospection
professionnelle (intérêt légitime B2B). Aucun formulaire n'est rempli, aucune page protégée n'est lue.

Usage : python3 osint_sites.py CIBLES.csv SORTIE_DIR [--max-sites N] [--part i/n]
  (machine à 4 cœurs : lancer 4 processus --part 0/4 … --part 3/4)
  CIBLES.csv : colonnes org_id, organisation, segment, site_web, cp, ville, code_insee
  SORTIE_DIR/osint_brut*.jsonl (reprise automatique si interrompu), puis osint_vers_contacts.py
"""
from __future__ import annotations

import asyncio
import csv
import html
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "sources"))
from ciblage import plain  # noqa: E402
from verif_email import EMAIL_RE, normalize  # noqa: E402

UA = "Mozilla/5.0 (compatible; annuaire-spectacle-vivant/1.0; +lecture des pages publiques uniquement)"
PAGES_MAX = 6
TIMEOUT = 12
TAILLE_MAX = 1_500_000

LIEN_UTILE = re.compile(
    r"(contact|nous[-_ ]?contacter|culture|culturel|fete|festivit|animation|evenement|agenda|loisir|"
    r"association|vie[-_ ]?associative|vie[-_ ]?locale|services?[-_ ]municipaux|annuaire|elus|equipe[-_ ]municipale|"
    r"conseil[-_ ]municipal|mairie|mentions[-_ ]legales|equipe|qui[-_ ]sommes|about|a[-_ ]propos|organigramme|"
    r"programmation|billetterie|infos?[-_ ]pratiques|acces|seminaire|groupe|privatis|mediatheque|bibliotheque|"
    r"enfance|jeunesse|ecole|tourisme|patrimoine|vie[-_ ]etudiante|vie[-_ ]de[-_ ]campus|bde)", re.I)
LIEN_EXCLU = re.compile(r"\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|pptx?|mp[34]|avi|ics)(\?|$)|"
                        r"(facebook|instagram|twitter|x\.com|youtube|linkedin|tiktok|google|apple\.com|"
                        r"tripadvisor|booking|airbnb)\.", re.I)

CONTEXTE_SEGMENT = [  # mots autour de l'email → type de structure à qui il appartient
    (r"comit[eé] des f[eê]tes|comit[eé] d.animation|foyer rural|f[eê]tes? (de la commune|du village)", "comite_fetes", "Comité des fêtes"),
    (r"parents d.[eé]l[eè]ves|\bape\b|\bfcpe\b|\bpeep\b|sou des [eé]coles", "ecole", "Association de parents d'élèves"),
    (r"union (des )?commer|commer[cç]ants|association des commer", "union_commerciale", "Union commerciale"),
    (r"office (de|du) tourisme|syndicat d.initiative|point (d.)?information tourist", "office_tourisme", "Office de tourisme"),
    (r"m[eé]diath[eè]que|biblioth[eè]que|ludoth[eè]que", "mediatheque", "Médiathèque"),
    (r"accueil de loisirs|centre de loisirs|\balsh\b|p[eé]riscolaire|centre a[eé]r[eé]", "alsh", "Accueil de loisirs"),
    (r"\bmjc\b|maison des jeunes|centre social|espace jeunes", "mjc", "MJC / centre social"),
    (r"cr[eè]che|multi[- ]accueil|micro[- ]cr[eè]che|relais petite enfance|\bram\b|\brpe\b", "creche", "Crèche / petite enfance"),
    (r"\bccas\b|centre communal d.action sociale|seniors|a[iî]n[eé]s", "ehpad", "CCAS / seniors"),
    (r"\behpad\b|r[eé]sidence (autonomie|seniors)|maison de retraite", "ehpad", "EHPAD / résidence"),
    (r"mus[eé]e", "musee", "Musée"),
    (r"festival", "festival", "Festival"),
    (r"th[eé][aâ]tre|espace culturel|centre culturel|salle de spectacle|auditorium", "theatre", "Salle / théâtre municipal"),
    (r"\b(football|rugby|basket|volley|handball|tennis|judo|karat[eé]|cyclis|v[eé]lo club|athl[eé]tisme|"
     r"course (à|a) pied|trail|marathon|p[eé]tanque|gymnastique|natation|club sportif|union sportive|\bus [a-z]|\bas [a-z]|\bfc\b)", "sport", "Club / événement sportif"),
    (r"location (de la )?salle|salle des f[eê]tes|salle polyvalente|gardien|cantine|garderie|urbanisme|[eé]tat civil", "x", ""),
    (r"service (culture|culturel)|affaires culturelles|direction de la culture|action culturelle|p[oô]le culture", "mairie", "Service culturel"),
    (r"(service|p[oô]le) (des )?(f[eê]tes|[eé]v[eé]nement|animation|festivit)|f[eê]tes et c[eé]r[eé]monies", "mairie", "Service fêtes et animations"),
    (r"communication", "mairie", "Service communication"),
    (r"cabinet du maire|secr[eé]tariat du maire", "mairie", "Cabinet du maire"),
    (r"(groupe|commercial|s[eé]minaire|privatis|[eé]v[eé]nement)", "", "Groupes et événements"),
]
CONTEXTE_SEGMENT = [(re.compile(rx, re.I), s, l) for rx, s, l in CONTEXTE_SEGMENT]

DELEGATION = re.compile(
    r"((?:M\.|Mme|Madame|Monsieur)?\s*[A-ZÉÈ][a-zéèëêïîôç]+(?:[- ][A-ZÉÈ][a-zéèëêïîôç]+)?\s+[A-ZÉÈ][A-ZÉÈ'\- ]{2,30})"
    r"[\s,:–-]{1,6}((?:\d+(?:e|er|ème)\s+)?(?:adjoint|adjointe|conseill[eè]re? (?:municipal(?:e)? )?d[eé]l[eé]gu[eé]e?)"
    r"[^.\n]{0,90}?(?:culture|f[eê]tes|festivit|animation|[eé]v[eé]nement|vie associative|patrimoine|tourisme)[^.\n]{0,40})")


def decode_cfemail(hexs: str) -> str:
    try:
        k = int(hexs[:2], 16)
        return "".join(chr(int(hexs[i:i + 2], 16) ^ k) for i in range(2, len(hexs), 2))
    except Exception:
        return ""


LONG = re.compile(r"(?<![^\s@<>\"'])[^\s@<>\"']{200,}")  # images encodées, données compressées : rien à y chercher


def extraire_emails(page: str) -> list[tuple[str, str]]:
    """Renvoie [(email, texte qui précède)]."""
    page = LONG.sub(" ", page)
    found = []
    for m in re.finditer(r'data-cfemail="([0-9a-fA-F]+)"', page):
        e = decode_cfemail(m.group(1))
        if e:
            found.append((e, page[max(0, m.start() - 600):m.start()]))
    for m in re.finditer(r'/cdn-cgi/l/email-protection#([0-9a-fA-F]+)', page):
        e = decode_cfemail(m.group(1))
        if e:
            found.append((e, page[max(0, m.start() - 600):m.start()]))
    txt = html.unescape(page)
    txt = re.sub(r" ?[\[\(\{] ?(?:at|arobase|@) ?[\]\)\}] ?", "@", txt, flags=re.I)
    txt = re.sub(r" ?[\[\(\{] ?(?:dot|point) ?[\]\)\}] ?", ".", txt, flags=re.I)
    for m in re.finditer(r"mailto:([^\"'?>\s]+)", txt, re.I):
        found.append((m.group(1), txt[max(0, m.start() - 600):m.start()]))
    for m in re.finditer(r"(?<![A-Za-z0-9._%+'-])[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.(?:[a-z]{2,24}|[A-Z]{2,24})(?![a-z])", txt):
        found.append((m.group(0), txt[max(0, m.start() - 600):m.start()]))
    out, seen = [], set()
    for e, ctx in found:
        e, _ = normalize(e)
        if not EMAIL_RE.match(e) or e in seen:
            continue
        if re.search(r"\.(png|jpe?g|gif|svg|webp|css|js)$", e) or re.search(r"(sentry|wixpress|example|domain|"
                                                                            r"exemple|votre|email@|nom@|prenom)", e):
            continue
        seen.add(e)
        ctx = re.sub(r"<[^<>]*>", " ", ctx)
        ctx = re.sub(r"\s+", " ", ctx)[-300:]
        out.append((e, ctx))
    return out


def texte(page: str) -> str:
    page = LONG.sub(" ", page)
    t = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", page)
    t = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>|</div>", "\n", t, flags=re.I)
    t = re.sub(r"<[^<>]*>", " ", t)
    return re.sub(r"[ \t]+", " ", html.unescape(t))


def liens(page: str, base: str, host: str) -> list[str]:
    page = LONG.sub(" ", page)
    cands = []
    for m in re.finditer(r'<a\s[^<>]*href=["\']([^"\'#<>]+)["\'][^<>]*>(.{0,400}?)</a>', page, re.I | re.S):
        cands.append((m.group(1), re.sub(r"<[^>]+>", " ", m.group(2))))
    # sites construits en JavaScript : liens présents seulement dans les données de la page
    for m in re.finditer(r'(?:href|url|link)\\?["\']?\s*[:=]\s*\\?["\']((?:https?:)?/[^"\'\\\s<>]{1,200})', page, re.I):
        cands.append((m.group(1), ""))
    return filtrer_liens(cands, base, host)


def filtrer_liens(cands, base: str, host: str) -> list[str]:
    out = []
    for href, label in cands:
        href = href.strip()
        if href.startswith(("mailto:", "tel:", "javascript:")):
            continue
        try:
            u = urljoin(base, href)
            p = urlparse(u)
        except ValueError:
            continue
        if p.scheme not in ("http", "https") or p.netloc.replace("www.", "") != host.replace("www.", ""):
            continue
        if LIEN_EXCLU.search(u) or p.path in ("", "/"):
            continue
        if LIEN_UTILE.search(plain(p.path + " " + label)):
            out.append(u.split("#")[0])
    # priorité : contact et culture/fêtes d'abord, pages courtes (rubriques) avant les articles
    prio = lambda u: (0 if re.search(r"contact|culture|fete|animation|evenement|festivit|associati", plain(u)) else
                      1 if re.search(r"elus|municipal|mentions|equipe|annuaire|services", plain(u)) else 2,
                      urlparse(u).path.count("/"), len(u))
    return sorted(dict.fromkeys(out), key=prio)


async def sitemap(session, root: str, host: str) -> list[str]:
    """Pages utiles listées dans le plan du site (sitemap.xml), quand l'accueil n'a pas de liens lisibles."""
    urls = []
    for chemin in ("/sitemap.xml", "/wp-sitemap.xml", "/sitemap_index.xml"):
        st, _, x = await fetch(session, root + chemin)
        if not x or "<loc>" not in x:
            continue
        locs = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", x)
        subs = [l for l in locs if re.search(r"sitemap[^/]*\.xml", l)]
        urls += [l for l in locs if l not in subs]
        for sub in [s for s in subs if re.search(r"page|post-type-page|pages", s)][:2] or subs[:1]:
            st, _, y = await fetch(session, sub)
            urls += re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", y or "")
        break
    return filtrer_liens([(u, "") for u in urls[:3000]], root + "/", host)


async def fetch(session, url: str) -> tuple[int, str, str]:
    import aiohttp
    url = re.sub(r"^http://", "https://", url)  # le proxy de sortie n'accepte que HTTPS
    try:
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=TIMEOUT), allow_redirects=True,
                               max_redirects=5, ssl=False) as r:
            ct = r.headers.get("content-type", "")
            if r.status != 200 or ("html" not in ct and "text" not in ct):
                return r.status, str(r.url), ""
            b = bytearray()
            async for chunk in r.content.iter_chunked(65536):
                b += chunk
                if len(b) >= TAILLE_MAX:
                    break
            return 200, str(r.url), bytes(b).decode(r.charset or "utf-8", errors="replace")
    except Exception:
        return 0, url, ""


async def robots(session, root: str) -> RobotFileParser | None:
    st, _, txt = await fetch(session, root.rstrip("/") + "/robots.txt")
    if st != 200 or not txt:
        return None
    rp = RobotFileParser()
    rp.parse(txt.splitlines())
    return rp


def classer(ctx: str, email: str, cible: dict) -> tuple[str, str, str]:
    """(segment, sous_type, organisation) d'après le texte qui précède l'email (la mention la plus proche gagne)."""
    c = plain(ctx[-220:])
    best = None
    for rx, seg, lab in CONTEXTE_SEGMENT:
        for m in rx.finditer(c):
            if best is None or m.end() > best[0]:
                best = (m.end(), seg, lab)
    if best is None:
        return cible["segment"], "", cible["organisation"]
    _, seg, lab = best
    if seg == "x":
        return "", "hors cible (contexte)", ""
    if seg == "" or (seg == "mairie" and cible["segment"] != "mairie") or seg == cible["segment"]:
        return cible["segment"], lab, cible["organisation"]
    nom = None
    for nom in re.finditer(r"((?:comit[eé] des f[eê]tes|comit[eé] d.animation|a\.?p\.?e\.?|association|amicale|"
                           r"m[eé]diath[eè]que|biblioth[eè]que|office de tourisme|mjc|[eé]cole|cr[eè]che|ehpad|"
                           r"r[eé]sidence|mus[eé]e|festival|th[eé][aâ]tre|centre de loisirs|accueil de loisirs|"
                           r"union commerciale|club|union sportive|foyer rural)\b[^:;,.\n()]{0,50})", ctx[-220:], re.I):
        pass
    org = nom.group(1).strip() if nom else f"{lab} – {cible['ville'] or cible['organisation']}"
    return seg, lab, org


async def explorer(session, cible: dict, sem) -> dict:
    site = cible["site_web"].strip()
    site = re.sub(r"^(https?://)?", "https://", site.strip(), count=1)
    res = {"org_id": cible["org_id"], "site": site, "pages": 0, "emails": [], "delegations": [], "statut": ""}
    async with sem:
        st, final, page = await fetch(session, site)
        if not page:
            res["statut"] = f"injoignable ({st})"
            return res
        host = urlparse(final).netloc
        root = f"{urlparse(final).scheme}://{host}"
        rp = await robots(session, root)
        cand = liens(page, final, host)
        if len(cand) < 3:
            cand += [u for u in await sitemap(session, root, host) if u not in cand]
        if not cand:
            cand = [root + c for c in ("/contact", "/nous-contacter", "/mentions-legales")]
        todo = [u for u in cand if not rp or rp.can_fetch(UA, u)][:PAGES_MAX]
        pages = [(final, page)]
        for u in todo:
            st, fu, p = await fetch(session, u)
            if p:
                pages.append((fu, p))
            await asyncio.sleep(0.3)
    res["pages"] = len(pages)
    seen = set()
    for url, p in pages:
        for e, ctx in extraire_emails(p):
            if e in seen:
                continue
            seen.add(e)
            seg, st_, org = classer(ctx, e, cible)
            res["emails"].append({"email": e, "page": url, "contexte": ctx[-160:], "segment": seg,
                                  "sous_type": st_, "organisation": org})
        if cible["segment"] in ("mairie", "interco"):
            for m in DELEGATION.finditer(texte(p)):
                res["delegations"].append({"nom": re.sub(r"\s+", " ", m.group(1)).strip(),
                                           "fonction": re.sub(r"\s+", " ", m.group(2)).strip()[:120], "page": url})
    res["statut"] = "ok"
    return res


async def main_async(cibles: list[dict], sortie: Path, conc: int, shard: str = ""):
    import aiohttp
    brut = sortie / (f"osint_brut_{shard.replace('/', 'sur')}.jsonl" if shard else "osint_brut.jsonl")
    deja = set()
    for f in sortie.glob("osint_brut*.jsonl"):
        for line in f.open():
            try:
                deja.add(json.loads(line)["org_id"])
            except Exception:
                pass
    if shard:
        i, n = map(int, shard.split("/"))
        cibles = [c for k, c in enumerate(cibles) if k % n == i]
    todo = [c for c in cibles if c["org_id"] not in deja and c.get("site_web")]
    print(f"{len(todo)} sites à explorer ({len(deja)} déjà faits)", flush=True)
    conn = aiohttp.TCPConnector(limit=conc * 2, limit_per_host=2, ttl_dns_cache=300, enable_cleanup_closed=True)
    t0, n = time.time(), 0
    file: asyncio.Queue = asyncio.Queue()
    for c in todo:
        file.put_nowait(c)
    sem = asyncio.Semaphore(conc)
    async with aiohttp.ClientSession(trust_env=True, connector=conn, headers={"User-Agent": UA,
                                     "Accept-Language": "fr-FR,fr;q=0.9"}) as session:
        with brut.open("a") as f:
            async def ouvrier():
                nonlocal n
                while not file.empty():
                    c = file.get_nowait()
                    try:
                        r = await asyncio.wait_for(explorer(session, c, sem), timeout=150)
                    except Exception as e:  # un site qui pose problème ne bloque pas les autres
                        r = {"org_id": c["org_id"], "site": c.get("site_web", ""), "pages": 0, "emails": [],
                             "delegations": [], "statut": f"erreur ({type(e).__name__})"}
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
                    n += 1
                    if n % 200 == 0:
                        f.flush()
                        print(f"  {n}/{len(todo)} sites, {n / max(1, time.time() - t0):.1f}/s", flush=True)
            await asyncio.gather(*(ouvrier() for _ in range(conc)))
    print(f"  terminé : {n} sites", flush=True)


def lire_cibles(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("cibles")
    ap.add_argument("sortie")
    ap.add_argument("--max-sites", type=int, default=0)
    ap.add_argument("--concurrence", type=int, default=48)
    ap.add_argument("--part", default="", help="i/n : ne traite qu'une part des sites (lancer n processus en parallèle)")
    a = ap.parse_args()
    out = Path(a.sortie)
    out.mkdir(parents=True, exist_ok=True)
    c = lire_cibles(Path(a.cibles))
    if a.max_sites:
        c = c[:a.max_sites]
    asyncio.run(main_async(c, out, a.concurrence, a.part))
