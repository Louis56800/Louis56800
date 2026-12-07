"""Moteur de recherche d'exposition : sources gratuites, classification, protection des sites légitimes."""
import json, re, urllib.error, urllib.parse, concurrent.futures as cf
from pathlib import Path
from . import netfree

BROKERS = json.loads((Path(__file__).parent / "brokers.json").read_text(encoding="utf-8"))["brokers"]

# Domaines JAMAIS ciblés par une demande de suppression (services légitimes) — extensible via la liste « Protégés ».
LEGIT_DEFAULT = {"google.com", "facebook.com", "instagram.com", "linkedin.com", "x.com", "twitter.com", "youtube.com",
                 "wikipedia.org", "github.com", "amazon.fr", "amazon.com", "apple.com", "microsoft.com", "gouv.fr",
                 "service-public.fr", "ameli.fr", "impots.gouv.fr", "laposte.fr", "orange.fr", "sfr.fr", "free.fr",
                 "bouyguestelecom.fr", "cnil.fr", "legifrance.gouv.fr"}
SHADY_WORDS = re.compile(r"(people-?search|reverse-?phone|annuaire-?inverse|qui-?m-?appelle|who-?called|numero-?inconnu|"
                         r"whitepages|lookup|background-?check|find-?people|trouver-?personne|numeros?-?telephone)", re.I)
PASTE_WORDS = re.compile(r"(pastebin|ghostbin|paste\.|doxbin|dox|breachforums|leak|dump|combolist|raidforums|telegra\.ph)", re.I)


def domain_of(url):
    h = urllib.parse.urlparse(url if "//" in url else "//" + url).netloc.lower().split(":")[0]
    return h[4:] if h.startswith("www.") else h


def is_protected(domain, allow):
    return any(domain == d or domain.endswith("." + d) for d in LEGIT_DEFAULT | set(allow))


def classify(url, allow=()):
    d = domain_of(url)
    if is_protected(d, allow):
        return "protected", d
    for b in BROKERS:
        doms = {domain_of(b["search_url"])} if b.get("search_url") else set()
        if b.get("email"):
            doms.add(b["email"].split("@")[1])
        if d in doms or any(d.endswith("." + x) for x in doms):
            return "broker", d
    if PASTE_WORDS.search(url):
        return "leak_paste", d
    if SHADY_WORDS.search(url) or SHADY_WORDS.search(d):
        return "people_search", d
    return "unknown", d


# ---------------- sources : chacune renvoie une liste de findings ----------------
def src_xposed(p, allow):
    out = []
    for e in p["emails"]:
        for name in netfree.xposed_breaches(e):
            out.append(dict(kind="breach", category="breach", domain=name, url="", target=e,
                            detail=f"Fuite « {name} » contient {e}"))
    return out


def src_leakcheck(p, allow):
    out = []
    for e in p["emails"]:
        _, b = netfree.http("https://leakcheck.io/api/public?check=" + urllib.parse.quote(e))
        d = json.loads(b)
        for s in d.get("sources", []) if d.get("success") else []:
            out.append(dict(kind="breach", category="breach", domain=s.get("name", "?"), url="", target=e,
                            detail=f"LeakCheck : {s.get('name')} ({s.get('date','?')})"))
    return out


def src_infostealer(p, allow):
    out = []
    for e in p["emails"]:
        try:
            _, b = netfree.http("https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-email?email=" + urllib.parse.quote(e))
        except urllib.error.HTTPError as ex:
            if ex.code == 400: continue   # domaine réservé / adresse refusée : pas de résultat
            raise
        d = json.loads(b)
        for s in d.get("stealers", []):
            out.append(dict(kind="infostealer", category="infostealer", domain="malware", url="", target=e,
                            detail=f"Appareil infecté par un infostealer le {s.get('date_compromised','?')} ({s.get('operating_system','?')}) — CRITIQUE"))
    return out


def src_websearch(p, allow):
    """Dorks sur moteur de recherche (DuckDuckGo HTML) : téléphone, email, nom+ville."""
    qs = [f'"{x}"' for x in p["phones"] + p["emails"]]
    qs.append(f'"{p["first_name"]} {p["last_name"]}" {p.get("city","")}'.strip())
    qs += [f'"{x}" annuaire OR avis OR "qui appelle"' for x in p["phones"]]
    out, seen = [], set()
    for q in qs:
        _, html = netfree.http("https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(q))
        for href in re.findall(r'class="result__a" href="([^"]+)"', html):
            m = re.search(r"uddg=([^&]+)", href)
            url = urllib.parse.unquote(m.group(1)) if m else href
            if url in seen:
                continue
            seen.add(url)
            cat, dom = classify(url, allow)
            out.append(dict(kind="web", category=cat, domain=dom, url=url, target=q,
                            detail=f"Résultat pour {q}"))
    return out


def src_brokers(p, allow):
    out = []
    for b in BROKERS:
        if not b.get("search_url"):
            continue
        url = b["search_url"].format(first=urllib.parse.quote(p["first_name"].lower()), last=urllib.parse.quote(p["last_name"].lower()),
                                     city=urllib.parse.quote(p.get("city", "")))
        _, html = netfree.http(url, timeout=15)
        h = html.lower()
        if p["last_name"].lower() in h and p["first_name"].lower() in h:
            out.append(dict(kind="broker", category="broker", domain=domain_of(url), url=url, target=b["id"],
                            detail=f"Nom détecté chez {b['name']}"))
    return out


SOURCES = {"XposedOrNot (fuites)": src_xposed, "LeakCheck (fuites)": src_leakcheck,
           "Hudson Rock (infostealers)": src_infostealer, "Recherche web (dorks)": src_websearch,
           "Annuaires & courtiers": src_brokers}


def demo(p, allow):
    e = (p["emails"] or ["demo@example.com"])[0]
    return [dict(kind="breach", category="breach", domain="ExempleLeak", url="", target=e, detail="Fuite démo contenant l'email"),
            dict(kind="infostealer", category="infostealer", domain="malware", url="", target=e, detail="Infostealer démo — CRITIQUE"),
            dict(kind="web", category="people_search", domain="qui-m-appelle.example", url="https://qui-m-appelle.example/0162000001", target="tel", detail="Numéro publié dans un annuaire inversé"),
            dict(kind="web", category="leak_paste", domain="paste.example", url="https://paste.example/abc", target="email", detail="Email dans un paste public"),
            dict(kind="broker", category="broker", domain="pagesjaunes.fr", url="https://www.pagesjaunes.fr/x", target="pagesjaunes", detail="Nom détecté chez PagesJaunes"),
            dict(kind="web", category="protected", domain="linkedin.com", url="https://linkedin.com/in/x", target="nom", detail="Profil légitime — jamais touché")]


def run_all(p, allow, demo_mode=False):
    """Retourne (findings, log) ; chaque source tourne isolée, une panne n'arrête pas le reste."""
    log, findings = [], []
    srcs = {"Démo (données fictives)": demo} if demo_mode else SOURCES
    with cf.ThreadPoolExecutor(4) as ex:
        futs = {ex.submit(f, p, allow): n for n, f in srcs.items()}
        for fu in cf.as_completed(futs):
            n = futs[fu]
            try:
                r = fu.result()
                findings += r
                log.append((n, "ok", len(r), ""))
            except Exception as e:
                log.append((n, "echec", 0, f"{type(e).__name__}: {str(e)[:120]}"))
    return findings, log
