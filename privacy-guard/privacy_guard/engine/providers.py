"""Moteurs de recherche. Tous optionnels : on utilise ceux qui répondent, et la santé de chacun est suivie."""
import base64, html as htmllib, json, os, re, urllib.parse
from .. import netfree


class DuckDuckGo:
    name = "duckduckgo"
    def __init__(self): self.base = os.environ.get("PG_DDG_URL", "https://html.duckduckgo.com/html/")
    def search(self, q, page=1):
        _, page = netfree.http(self.base + "?q=" + urllib.parse.quote(q) + (f"&s={(page - 1) * 30}" if page > 1 else ""), timeout=20)
        out = []
        for m in re.finditer(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', page, re.S):
            href, title = m.group(1), re.sub("<[^>]+>", "", m.group(2))
            u = re.search(r"uddg=([^&]+)", href)
            sn = re.search(r'class="result__snippet"[^>]*>(.*?)</a>', page[m.end():m.end() + 3000], re.S)
            out.append({"url": urllib.parse.unquote(u.group(1)) if u else href, "title": title.strip(),
                        "snippet": re.sub("<[^>]+>", " ", sn.group(1)).strip() if sn else ""})
        if not out and re.search(r"(captcha|anomaly|unusual traffic)", page, re.I):
            raise RuntimeError("DuckDuckGo demande un captcha : limitation de débit (ralentir/attendre)")
        return out


class Bing:
    """Bing HTML (sans clé). Les liens sont des redirections bing.com/ck/a?u=a1<base64url> : on les décode.
    Pas de contournement : si Bing sert un captcha/blocage, on lève une erreur et le moteur est mis en pause."""
    name = "bing"
    def __init__(self): self.base = os.environ.get("PG_BING_URL", "https://www.bing.com/search")
    def search(self, q, page=1):
        _, doc = netfree.http(self.base + "?setlang=fr&cc=FR&q=" + urllib.parse.quote(q) + (f"&first={(page - 1) * 10 + 1}" if page > 1 else ""), {"Accept-Language": "fr-FR,fr;q=0.9"}, timeout=20)
        out = []
        for it in re.findall(r'<li class="b_algo".*?</li>', doc, re.S):
            m = re.search(r'<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', it, re.S)
            if not m: continue
            href = htmllib.unescape(m.group(1))
            u = urllib.parse.parse_qs(urllib.parse.urlparse(href).query).get("u", [""])[0]
            if u.startswith("a1"):
                try: href = base64.urlsafe_b64decode(u[2:] + "=" * (-len(u[2:]) % 4)).decode()
                except Exception: continue
            if href.startswith("http"):
                sn = re.search(r'<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>(.*?)</p>', it, re.S) or re.search(r'<div class="b_caption[^"]*"[^>]*>(.*?)</div>', it, re.S)
                out.append({"url": href, "title": htmllib.unescape(re.sub("<[^>]+>", "", m.group(2))).strip(),
                            "snippet": htmllib.unescape(re.sub("<[^>]+>", " ", sn.group(1))).strip() if sn else ""})
        if not out and re.search(r"(captcha|unusual traffic|verify you are a human|are you a robot)", doc, re.I):
            raise RuntimeError("Bing demande une vérification anti-robot : limitation de débit (ralentir/attendre)")
        return out


class Brave:
    name = "brave"
    def __init__(self): self.key = os.environ.get("BRAVE_API_KEY")
    def search(self, q, page=1):
        if not self.key:
            raise RuntimeError("BRAVE_API_KEY absente (gratuit : api.search.brave.com)")
        _, b = netfree.http(f"https://api.search.brave.com/res/v1/web/search?count=20&offset={page - 1}&q=" + urllib.parse.quote(q),
                            {"X-Subscription-Token": self.key, "accept": "application/json"})
        return [{"url": r["url"], "title": r.get("title", ""), "snippet": r.get("description", "")} for r in json.loads(b).get("web", {}).get("results", [])]


class SearXNG:
    name = "searxng"
    def __init__(self): self.base = os.environ.get("SEARXNG_URL")
    def search(self, q, page=1):
        if not self.base:
            raise RuntimeError("SEARXNG_URL absente (instance SearXNG perso/publique avec format=json)")
        _, b = netfree.http(self.base.rstrip("/") + "/search?format=json&pageno=%d&q=" % page + urllib.parse.quote(q))
        return [{"url": r["url"], "title": r.get("title", ""), "snippet": r.get("content", "")} for r in json.loads(b).get("results", [])]


def available():
    return [Bing(), DuckDuckGo(), Brave(), SearXNG()]
