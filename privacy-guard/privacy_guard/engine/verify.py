"""Vérification de contenu : la page contient-elle VRAIMENT vos données ? (évite les faux positifs, comme DeleteMe/Optery)."""
import re, unicodedata
from .. import netfree


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def phone_re(num):
    d = re.sub(r"\D", "", num)
    if d.startswith("33") and len(d) == 11: d = d[2:]
    elif d.startswith("0") and len(d) == 10: d = d[1:]
    if len(d) != 9:
        return re.compile(re.escape(num))
    sep = r"[\s.\-()]*"
    return re.compile(r"(?<!\d)(?:\+33|0033|\(?\+33\)?|0)" + sep + sep.join(d) + r"(?!\d)")


def score(text, profile):
    """Retourne (score, éléments trouvés). Seuil de confirmation : 3."""
    t = fold(text)
    found, sc = [], 0
    for e in profile["emails"]:
        if e.lower() in t: found.append("email"); sc += 3
    for p in profile["phones"]:
        if phone_re(p).search(text): found.append("téléphone"); sc += 3
    f, l = fold(profile["first_name"]), fold(profile["last_name"])
    name = bool(re.search(rf"{re.escape(f)}\W.{{0,40}}{re.escape(l)}|{re.escape(l)}\W.{{0,40}}{re.escape(f)}", t, re.S))
    if name:
        found.append("nom")
        city = fold(profile.get("city", ""))
        street = [fold(a.split(",")[0]) for a in profile["addresses"] if a.strip()]
        if city and city in t: found.append("ville"); sc += 3
        elif any(s and s in t for s in street): found.append("adresse"); sc += 3
        else: sc += 1
    return sc, found


class NeedsBrowser(Exception):
    """Page quasi vide avec scripts : rendue côté client (JS)."""


class Blind(Exception):
    """Défi anti-bot / accès refusé : on s'arrête pour ce domaine (angle mort), sans insister ni contourner."""


def fetch_and_score(url, profile):
    _, raw = netfree.http(url, timeout=15)
    html = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", raw[:1_500_000])
    text = re.sub(r"<[^>]+>", " ", html)
    if len(text.strip()) < 200 and "<script" in raw.lower():
        raise NeedsBrowser("page rendue en JavaScript")
    return score(text, profile)


# --- Navigateur réel et honnête : Chromium non modifié (UA d'origine), une page à la fois, robots.txt respecté ---
CHALLENGE = re.compile(r"(just a moment|cf-challenge|challenge-platform|cf-turnstile|turnstile|g-recaptcha|recaptcha|hcaptcha|datadome|"
                       r"access denied|accès refusé|attention required|are you a robot|verify you are (a )?human|px-captcha|perimeterx)", re.I)
_browser = {}


def _robots_ok(url):
    """robots.txt récupéré avec notre UA honnête : absent (404) ou illisible → usage normal ; sinon on applique ses règles."""
    import urllib.error, urllib.parse, urllib.robotparser
    u = urllib.parse.urlparse(url)
    try:
        _, txt = netfree.http(f"{u.scheme}://{u.netloc}/robots.txt", timeout=10)
    except urllib.error.HTTPError as e:
        return e.code not in (401, 403) or False
    except Exception:
        return True
    rp = urllib.robotparser.RobotFileParser(); rp.parse(txt.splitlines())
    return rp.can_fetch("*", url)


def fetch_browser(url, profile):
    import glob, time
    if not _robots_ok(url):
        raise Blind("robots.txt interdit")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        raise Blind("navigateur indisponible")
    if "pw" not in _browser:
        exe = (glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome") or [None])[0]
        _browser["pw"] = sync_playwright().start()
        _browser["b"] = _browser["pw"].chromium.launch(**({"executable_path": exe} if exe else {}), args=["--no-sandbox"])
    pg = _browser["b"].new_page()
    try:
        time.sleep(3)   # débit lent
        r = pg.goto(url, timeout=25000, wait_until="domcontentloaded")
        pg.wait_for_timeout(2500)
        html = pg.content()
        if (r and r.status in (401, 403, 429)) or CHALLENGE.search(html[:60000]) or CHALLENGE.search(pg.title() or ""):
            raise Blind(f"défi/accès refusé (HTTP {r.status if r else '?'})")
        text = pg.inner_text("body")
        return score(text, profile)
    finally:
        pg.close()
