"""Veille sur les fuites : Have I Been Pwned (clé API requise pour les emails) + mots de passe (k-anonymat)."""
import hashlib, json, os, time, urllib.error, urllib.parse, urllib.request

UA = "privacy-guard-personal-tool"


def _get(url, headers=None):
    req = urllib.request.Request(url, headers={"user-agent": UA, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="ignore")


def breaches_for_email(email, api_key=None):
    """Retourne la liste des fuites (dicts) ou None si pas de clé API."""
    api_key = api_key or os.environ.get("HIBP_API_KEY")
    if not api_key:
        return None
    q = urllib.parse.quote(email)
    h = {"hibp-api-key": api_key}
    code, body = _get(f"https://haveibeenpwned.com/api/v3/breachedaccount/{q}?truncateResponse=false", h)
    time.sleep(1.6)  # limite de débit HIBP
    if code == 404:
        return []
    if code == 200:
        return json.loads(body)
    raise RuntimeError(f"HIBP a répondu {code}: {body[:200]}")


def pwned_count(password):
    """Nombre d'occurrences du mot de passe dans les fuites. Seuls 5 caractères du hash SHA-1 quittent la machine."""
    sha = hashlib.sha1(password.encode()).hexdigest().upper()
    code, body = _get(f"https://api.pwnedpasswords.com/range/{sha[:5]}", {"Add-Padding": "true"})
    if code != 200:
        raise RuntimeError(f"HTTP {code}")
    for line in body.splitlines():
        suffix, _, n = line.partition(":")
        if suffix == sha[5:]:
            return int(n)
    return 0
