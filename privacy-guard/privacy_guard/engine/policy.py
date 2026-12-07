"""Filtre des sites légitimes + politique d'action. RÈGLE D'OR : on ne demande JAMAIS de suppression à un site protégé."""
import csv, re
from . import registry
from ..scanner import LEGIT_DEFAULT, SHADY_WORDS, PASTE_WORDS

AUTO = {"broker", "lead_gen"}                 # envoi automatique permis (registre + contact connu)
REVIEW = {"people_search", "leak_paste", "unknown"}   # jamais sans approbation (ou --aggressive pour people_search)
LEADGEN = re.compile(r"(kaspr|lusha|zoominfo|apollo|rocketreach|signalhire|contactout|leadiq|societeinfo|pappers|societe\.com|verif\.com)", re.I)


def is_protected(domain, allow):
    return any(domain == d or domain.endswith("." + d) for d in set(LEGIT_DEFAULT) | set(allow))


def classify(url, allow, reg):
    d = registry.dom(url)
    if is_protected(d, allow): return "protected", d, None
    b = registry.find(d, reg)
    if b: return ("lead_gen" if LEADGEN.search(d) or b.get("category", "").startswith("prospection") else "broker"), d, b
    if PASTE_WORDS.search(url): return "leak_paste", d, None
    if SHADY_WORDS.search(url) or SHADY_WORDS.search(d): return "people_search", d, None
    return "unknown", d, None


def import_accounts(csv_path):
    """Export de gestionnaire de mots de passe / navigateur (colonne url, login_uri, website…) → domaines à PROTÉGER."""
    doms = set()
    for r in csv.DictReader(open(csv_path, newline="", encoding="utf-8-sig")):
        for k, v in r.items():
            if k and re.search(r"(url|uri|site|domain)", k, re.I) and v:
                d = registry.dom(v)
                if "." in d: doms.add(d)
    return sorted(doms)
