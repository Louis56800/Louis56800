"""Moteurs de recherche. Tous optionnels : on utilise ceux qui répondent, et la santé de chacun est suivie."""
import json, os, re, urllib.parse
from .. import netfree


class DuckDuckGo:
    name = "duckduckgo"
    def __init__(self): self.base = os.environ.get("PG_DDG_URL", "https://html.duckduckgo.com/html/")
    def search(self, q):
        _, html = netfree.http(self.base + "?q=" + urllib.parse.quote(q), timeout=20)
        out = []
        for m in re.finditer(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', html, re.S):
            href, title = m.group(1), re.sub("<[^>]+>", "", m.group(2))
            u = re.search(r"uddg=([^&]+)", href)
            out.append({"url": urllib.parse.unquote(u.group(1)) if u else href, "title": title.strip()})
        if not out and re.search(r"(captcha|anomaly|unusual traffic)", html, re.I):
            raise RuntimeError("DuckDuckGo demande un captcha : limitation de débit (ralentir/attendre)")
        return out


class Brave:
    name = "brave"
    def __init__(self): self.key = os.environ.get("BRAVE_API_KEY")
    def search(self, q):
        if not self.key:
            raise RuntimeError("BRAVE_API_KEY absente (gratuit : api.search.brave.com)")
        _, b = netfree.http("https://api.search.brave.com/res/v1/web/search?count=20&q=" + urllib.parse.quote(q),
                            {"X-Subscription-Token": self.key, "accept": "application/json"})
        return [{"url": r["url"], "title": r.get("title", "")} for r in json.loads(b).get("web", {}).get("results", [])]


class SearXNG:
    name = "searxng"
    def __init__(self): self.base = os.environ.get("SEARXNG_URL")
    def search(self, q):
        if not self.base:
            raise RuntimeError("SEARXNG_URL absente (instance SearXNG perso/publique avec format=json)")
        _, b = netfree.http(self.base.rstrip("/") + "/search?format=json&q=" + urllib.parse.quote(q))
        return [{"url": r["url"], "title": r.get("title", "")} for r in json.loads(b).get("results", [])]


def available():
    return [DuckDuckGo(), Brave(), SearXNG()]
