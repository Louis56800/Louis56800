"""Registre des courtiers : brokers.json + extensions (registre californien importé, entrées perso)."""
import csv, json, os, re
from pathlib import Path
from urllib.parse import urlparse
from ..profile import HOME, ensure_home


def dom(u):
    h = urlparse(u if "//" in u else "//" + u).netloc.lower().split(":")[0]
    return h[4:] if h.startswith("www.") else h


def load():
    items = json.loads((Path(__file__).parent.parent / "brokers.json").read_text(encoding="utf-8"))["brokers"]
    for p in (HOME / "registry-extra.json", os.environ.get("PG_EXTRA_REGISTRY")):
        if p and Path(p).exists():
            items = items + json.loads(Path(p).read_text(encoding="utf-8"))
    return items


def domains_of(b):
    ds = set()
    if b.get("email"):
        ds.add(b["email"].split("@")[-1].lower())
    for k in ("search_url", "optout_url", "website"):
        if b.get(k):
            ds.add(dom(b[k]))
    return {d for d in ds if d and d not in ("gmail.com", "outlook.com")}


def find(domain, reg):
    for b in reg:
        if any(domain == d or domain.endswith("." + d) for d in domains_of(b)):
            return b
    return None


def import_csv(path):
    """Importe un CSV de registre (ex. registre des courtiers CalPrivacy) : détecte les colonnes nom / site / email / opt-out."""
    rows = list(csv.DictReader(open(path, newline="", encoding="utf-8-sig")))
    col = lambda r, *keys: next((r[k].strip() for k in r if k and any(x in k.lower() for x in keys) and not k.lower().startswith(("requests", "if the", "the data")) and r[k] and r[k].strip()), "")
    out = []
    for r in rows:
        name, site = col(r, "name"), col(r, "primary website", "website", "url", "site")
        email = col(r, "email", "e-mail")
        if not name or not (site or email):
            continue
        out.append({"id": re.sub(r"[^a-z0-9]+", "", name.lower())[:24], "name": name, "country": "US", "category": "courtier de données",
                    "email": email if "@" in email else "", "website": site, "optout_url": col(r, "exercise", "opt-out", "optout"),
                    "lang": "ccpa", "verified": False, "source": "registre importé"})
    ensure_home()
    p = HOME / "registry-extra.json"
    cur = json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
    ids = {b["id"] for b in cur}
    cur += [b for b in out if b["id"] not in ids]
    p.write_text(json.dumps(cur, indent=1, ensure_ascii=False), encoding="utf-8")
    return len(out)
