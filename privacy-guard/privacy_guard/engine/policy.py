"""Filtre des sites légitimes + politique d'action. RÈGLE D'OR : on ne demande JAMAIS de suppression à un site protégé."""
import csv, json, re
from pathlib import Path
from ..profile import HOME
from . import registry
from ..scanner import LEGIT_DEFAULT, SHADY_WORDS, PASTE_WORDS

AUTO = {"broker", "lead_gen"}                 # envoi automatique permis (registre + contact connu)
REVIEW = {"people_search", "leak_paste", "unknown"}   # jamais sans approbation (ou --aggressive pour people_search)
LEADGEN = re.compile(r"(kaspr|lusha|zoominfo|apollo|rocketreach|signalhire|contactout|leadiq|societeinfo|pappers|societe\.com|verif\.com)", re.I)


# Registres publics à base légale : effacement impossible, jamais de courrier (mentionnés comme « non supprimables » dans le rapport).
NON_DELETABLE = {"infogreffe.fr", "inpi.fr", "bodacc.fr", "data.inpi.fr", "service-public.fr", "legifrance.gouv.fr", "insee.fr", "data.gouv.fr",
                 "journal-officiel.gouv.fr", "matchid.io", "justice.fr", "cadastre.gouv.fr"}


def _user_protections():
    """~/.privacy-guard/protections.json = copie locale du doc pg/protections {offCategories:[...], extra:[...]}."""
    try:
        return json.loads((HOME / "protections.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def protected_domains():
    """Base de services légitimes (protected_base.json) moins les catégories NON essentielles décochées, plus les ajouts de l'utilisateur."""
    up = _user_protections()
    off = set(up.get("offCategories", []))
    out = set(LEGIT_DEFAULT) | {str(d).lower() for d in up.get("extra", [])}
    try:
        for cat in json.loads((Path(__file__).parent / "protected_base.json").read_text(encoding="utf-8")):
            if cat.get("essential") or cat["cat"] not in off:   # une catégorie essentielle ne peut jamais être décochée
                out |= {d.lower() for d in cat["domains"]}
    except Exception:
        pass
    return out


def is_protected(domain, allow):
    domain = domain.lower()
    return any(domain == d or domain.endswith("." + d) for d in protected_domains() | set(allow))


def approvals():
    """~/.privacy-guard/approvals.json = copie du doc pg/approvals {domains, method, final}."""
    try:
        return json.loads((HOME / "approvals.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def may_send(domain, broker=None, contact=None, kind="request"):
    """Envoi réel autorisé UNIQUEMENT si : approbation finale (method=='engine', final==True), domaine non protégé, et
    - domaine listé dans approvals.domains, OU
    - approvals.auto==True ET courtier du registre dont le contact est verified:true ET le courrier part à CE contact vérifié (jamais un email deviné)."""
    a = approvals()
    if not (a.get("final") is True and a.get("method") == "engine") or is_protected(domain, []):
        return False
    if kind == "preventive":   # courrier préventif : approvals.preventive==true ET contact vérifié envoyé à CE contact, jamais via une simple liste de domaines
        return bool(a.get("preventive") is True and broker and broker.get("preventive") and registry.verified_source(broker)
                    and broker.get("email") and contact == broker["email"] and domain not in NON_DELETABLE)
    if domain in set(a.get("domains", [])):
        return True
    return bool(a.get("auto") is True and broker and registry.verified_source(broker) and broker.get("email") and contact == broker["email"])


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
