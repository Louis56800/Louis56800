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
    fr = Path(__file__).parent.parent / "brokers_fr.json"
    if fr.exists():   # liste préventive FR/UE (preventive:true)
        items = items + json.loads(fr.read_text(encoding="utf-8")).get("brokers", [])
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


def find(domain, reg, preventive=False):
    for b in reg:
        if preventive and not b.get("preventive"): continue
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


def _reg_domain(d):
    d = d.lower().strip().split("@")[-1]
    parts = d.split(".")
    if len(parts) >= 3 and parts[-2] in ("co", "com", "org", "net", "ac", "gov") and len(parts[-1]) == 2:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


def _mx_ok(domain):
    """MX valide via DoH, avec cache disque. Réseau indisponible → False (jamais « vérifié » dans le doute)."""
    cache_file = HOME / "mx_cache.json"
    try: cache = json.loads(cache_file.read_text())
    except Exception: cache = {}
    if domain not in cache:
        from ..netfree import mx_records
        r = mx_records(domain)
        if r is None: return False
        cache[domain] = bool(r)
        try: ensure_home(); cache_file.write_text(json.dumps(cache))
        except Exception: pass
    return cache[domain]


def verified_source(b, mx=_mx_ok):
    """Contact « vérifié » : (0) verified:true saisi à la main après lecture de la page officielle, OU contact IMPORTÉ du registre officiel
    (déclaré par le courtier à l'autorité) tel quel, dont (b) le domaine a un MX valide et (c) est celui du site du courtier / un sous-domaine,
    (un email chez un prestataire type OneTrust/TrustArc ne prouve pas qu'il s'agit du courtier : non vérifié). Tout autre cas : non vérifié."""
    if not b or not b.get("email"): return False
    if b.get("verified") is True: return True
    if b.get("source") != "registre importé": return False          # (a) déclaré dans le registre, pas déduit
    edom = b["email"].split("@")[-1].lower()
    webs = {_reg_domain(dom(w)) for w in re.split(r"[;,\s]+", b.get("website", "")) if w.strip()}
    if not ((_reg_domain(edom) in webs)): return False   # (c) prestataire de confidentialité (OneTrust…) : dans le doute → non vérifié
    return bool(mx(edom))                                             # (b)
