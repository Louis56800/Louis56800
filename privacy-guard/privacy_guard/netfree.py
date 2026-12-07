"""Outils gratuits maison remplaçant les services payants."""
import json, re, urllib.error, urllib.parse, urllib.request

UA = {"user-agent": "Mozilla/5.0 (privacy-guard personal tool)"}


def http(url, headers=None, timeout=20):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode(errors="ignore")


# --- DNS-over-HTTPS : MX sans dépendre du DNS local ---
def mx_records(domain):
    for base in ("https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"):
        try:
            _, b = http(f"{base}?name={domain}&type=MX", {"accept": "application/dns-json"}, 10)
            return [a["data"] for a in json.loads(b).get("Answer", []) if a.get("type") == 15]
        except Exception:
            continue
    return None  # réseau indisponible : inconnu


# --- Fuites email gratuites (XposedOrNot, sans clé) ---
def xposed_breaches(email):
    try:
        _, b = http("https://api.xposedornot.com/v1/check-email/" + urllib.parse.quote(email))
    except urllib.error.HTTPError as e:
        if e.code in (400, 404):
            return []
        raise
    d = json.loads(b)
    br = d.get("breaches") or [[]]   # absent => {"Error":"Not found"} (HTTP 200)
    return br[0] if br else []


# --- Découverte automatique des contacts vie privée d'un courtier ---
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
GOOD = re.compile(r"(dpo|privacy|rgpd|gdpr|donnees|données|dataprotection|data-protection|vieprivee)", re.I)
BAD_TLD = re.compile(r"\.(png|jpg|svg|gif|webp|css|js)$", re.I)


def discover_contacts(domain):
    """Parcourt les pages vie privée usuelles d'un domaine et en extrait emails DPO + liens de formulaire."""
    paths = ["/privacy", "/privacy-policy", "/politique-de-confidentialite", "/confidentialite",
             "/donnees-personnelles", "/protection-des-donnees", "/rgpd", "/legal", "/mentions-legales", "/contact", "/"]
    emails, forms = {}, set()
    for scheme in ("https://www.", "https://"):
        for p in paths:
            try:
                st, html = http(scheme + domain + p, timeout=12)
            except Exception:
                continue
            html = re.sub(r"\s*[\[(]\s*at\s*[\])]\s*", "@", html, flags=re.I)  # « dpo [at] criteo.com »
            for m in EMAIL.findall(html):
                if not BAD_TLD.search(m):
                    emails[m.lower()] = emails.get(m.lower(), 0) + (3 if GOOD.search(m) else 1)
            for href in re.findall(r'href=["\']([^"\']+)["\']', html):
                if re.search(r"(privacy|rgpd|gdpr|optout|opt-out|do-not-sell|donnees|suppression|dsar)", href, re.I):
                    forms.add(urllib.parse.urljoin(scheme + domain + p, href))
        if emails:
            break
    ranked = sorted(emails, key=lambda e: -emails[e])
    return ranked[:5], sorted(forms)[:8]
