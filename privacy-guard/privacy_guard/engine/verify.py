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


def fetch_and_score(url, profile):
    _, html = netfree.http(url, timeout=15)
    html = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", html[:1_500_000])
    text = re.sub(r"<[^>]+>", " ", html)
    return score(text, profile)
