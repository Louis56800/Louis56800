"""Vérification des adresses email, sans envoi.

Ce que l'outil vérifie, dans l'ordre :
  1. la forme de l'adresse (syntaxe), avec correction des fautes de frappe connues
     (gmial.com, wanadoo.fe, orange.f…) ;
  2. les adresses jetables (liste CC0 reprise de Cybermailer) ;
  3. les adresses techniques qui n'arrivent jamais à un humain (noreply@, postmaster@…) ;
  4. le domaine, par DNS chiffré (DNS-over-HTTPS) : existe-t-il, accepte-t-il des emails (MX),
     ou a-t-il déclaré ne rien recevoir (« MX nul ») ? Le domaine est-il « parqué » (à vendre) ?
  5. les messageries historiques fermées ou à l'abandon (voila.fr, club-internet.fr…) ;
  6. les preuves extérieures : adresse publiée par une source officielle (annuaire de
     l'administration, de l'éducation…), statut d'un vérificateur payant (fichiers .valids,
     Emelia), rebond connu (feuille « Corrections boîtes mail »).

Ce que l'outil ne fait PAS : se connecter au serveur du destinataire pour demander si la boîte
existe (test SMTP « RCPT TO »). Ce test est bloqué ici (port 25 fermé), peu fiable chez Orange,
Google ou Microsoft, et il peut faire mettre l'adresse IP de l'expéditeur sur liste noire.
Les rebonds réels de vos campagnes restent la meilleure vérification : réinjectez-les.

Statuts produits :
  valide    : preuve forte (source officielle à jour, ou vérificateur payant) et domaine OK ;
  probable  : domaine OK, aucune alerte, mais la boîte elle-même n'a pas été testée ;
  risque    : signal faible (messagerie historique, vérificateur « accept all / risky »,
              domaine sans MX mais avec site…) — à envoyer en petit volume, en fin de campagne ;
  invalide  : n'arrivera pas (syntaxe, domaine inexistant, MX nul, jetable, rebond connu) ;
  inconnu   : le DNS n'a pas répondu ; à revérifier.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

REF = Path(__file__).resolve().parent / "ref"

EMAIL_RE = re.compile(
    r"^(?=.{6,254}$)[a-z0-9](?:[a-z0-9._%+'-]{0,62}[a-z0-9_])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$"
)
FIND_EMAILS_RE = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}")

# Grands fournisseurs de messagerie (pour les fautes de frappe et l'analyse).
WEBMAILS = {
    "gmail.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "neuf.fr", "laposte.net",
    "hotmail.fr", "hotmail.com", "outlook.fr", "outlook.com", "live.fr", "live.com", "msn.com",
    "yahoo.fr", "yahoo.com", "icloud.com", "me.com", "gmx.fr", "gmx.com", "bbox.fr",
    "numericable.fr", "aliceadsl.fr", "club-internet.fr", "aol.com", "aol.fr", "voila.fr",
    "cegetel.net", "nordnet.fr", "protonmail.com", "proton.me", "googlemail.com", "free.fr",
    "mailo.com", "netcourrier.com", "dbmail.com", "9online.fr", "libertysurf.fr", "tiscali.fr",
    "noos.fr", "infonie.fr", "worldonline.fr", "calixo.net", "sfr.net",
}

# Messageries historiques. « ferme » = invalide (seulement si la fermeture est prouvée) ; « fragile » = risqué.
# Source et date à vérifier une fois par an (voir README).
LEGACY = {
    # Vérifié le 06/12/2026 : ces domaines ont encore un serveur mail (MX), donc « fragile » et non « fermé ».
    "voila.fr": ("fragile", "Ancienne messagerie Voila (Orange) : boîtes souvent abandonnées"),
    "caramail.com": ("fragile", "Ancienne messagerie Caramail"),
    "infonie.fr": ("fragile", "Ancien fournisseur (redirigé vers Free)"),
    "worldonline.fr": ("fragile", "Ancien fournisseur (redirigé vers Free)"),
    "club-internet.fr": ("fragile", "Ancienne messagerie (Club-Internet, reprise par SFR) : boîtes souvent abandonnées"),
    "aliceadsl.fr": ("fragile", "Ancienne messagerie Alice (reprise par Free) : boîtes souvent abandonnées"),
    "cegetel.net": ("fragile", "Ancienne messagerie Cegetel : boîtes souvent abandonnées"),
    "9online.fr": ("fragile", "Ancienne messagerie Neuf/9 Télécom"),
    "libertysurf.fr": ("fragile", "Ancienne messagerie Liberty Surf / Tiscali"),
    "tiscali.fr": ("fragile", "Ancienne messagerie Tiscali"),
    "noos.fr": ("fragile", "Ancienne messagerie Noos (Numericable)"),
    "numericable.fr": ("fragile", "Ancienne messagerie Numericable"),
    "aol.fr": ("fragile", "Ancienne messagerie AOL France"),
    "calixo.net": ("fragile", "Ancienne messagerie"),
}

# Fautes de frappe fréquentes, corrigées automatiquement (corrigé → noté dans le détail).
TYPO_DOMAINS = {
    "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.fr": "gmail.com", "gamil.com": "gmail.com",
    "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmal.com": "gmail.com", "gnail.com": "gmail.com",
    "wanado.fr": "wanadoo.fr", "wanadoo.com": "wanadoo.fr", "wandoo.fr": "wanadoo.fr", "wanadoo.fe": "wanadoo.fr",
    "wanadoo.f": "wanadoo.fr", "wanadoo.fr.": "wanadoo.fr", "wannadoo.fr": "wanadoo.fr", "wanaddo.fr": "wanadoo.fr",
    # Jamais orange.com ni laposte.fr : ce sont les vrais domaines des salariés d'Orange et de La Poste.
    "orange.f": "orange.fr", "orange.fe": "orange.fr", "oange.fr": "orange.fr", "ornage.fr": "orange.fr",
    "hotmail.f": "hotmail.fr", "hotmial.fr": "hotmail.fr", "hotmial.com": "hotmail.com", "hotmai.fr": "hotmail.fr",
    "homail.fr": "hotmail.fr", "hotmail.fe": "hotmail.fr", "yahoo.f": "yahoo.fr", "yaho.fr": "yahoo.fr",
    "yahou.fr": "yahoo.fr", "free.f": "free.fr", "laposte.ne": "laposte.net",
    "sfr.f": "sfr.fr", "outlook.f": "outlook.fr", "live.f": "live.fr",
}

# Parties locales qui n'atteignent pas un décideur.
ROLE_DEAD = re.compile(
    r"^(no-?reply|ne-?pas-?repondre|donotreply|do-?not-?reply|mailer-daemon|postmaster|abuse|bounce|bounces|"
    r"hostmaster|webmaster|root|daemon|unsubscribe|desinscription|newsletter|news|notification|notifications|"
    r"alerte?s?|spam)(\d*)$"
)

PARKING_MX = ("sedoparking", "parkingcrew", "above.com", "bodis", "parklogic", "h-email.net",
              "domainnameparking", "parked", "dan.com", "afternic", "hugedomains")


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def normalize(raw: str) -> tuple[str, list[str]]:
    """Nettoie une adresse brute. Renvoie (adresse, notes de correction)."""
    notes: list[str] = []
    if raw is None:
        return "", notes
    s = str(raw).strip().strip("<>()[]\"'.,;:").replace("mailto:", "").replace(" ", "")
    s = s.split("?")[0]
    s = strip_accents(s).lower()
    if s.count("@") != 1:
        return s, notes
    local, domain = s.split("@")
    domain = domain.strip(".")
    if domain.startswith("www.") and domain.count(".") >= 2:
        notes.append(f"« www. » retiré du domaine ({domain})")
        domain = domain[4:]
    if domain in TYPO_DOMAINS:
        notes.append(f"faute corrigée : {domain} → {TYPO_DOMAINS[domain]}")
        domain = TYPO_DOMAINS[domain]
    return f"{local}@{domain}", notes


def load_disposable() -> set[str]:
    p = REF / "disposable-email-domains.txt"
    out = set()
    if p.exists():
        for line in p.read_text().splitlines():
            line = line.strip().lower()
            if line and not line.startswith("#"):
                out.add(line)
    return out


@dataclass
class DomainInfo:
    status: str = "inconnu"     # ok | sans_mx_avec_ip | mx_nul | inexistant | parque | inconnu
    mx: list[str] = field(default_factory=list)
    provider: str = ""
    checked: float = 0.0


def mx_provider(mx: list[str]) -> str:
    j = " ".join(mx).lower()
    for key, name in [("google", "Google"), ("outlook", "Microsoft"), ("protection.outlook", "Microsoft"),
                      ("orange.fr", "Orange"), ("wanadoo", "Orange"), ("free.fr", "Free"), ("sfr.fr", "SFR"),
                      ("laposte", "La Poste"), ("ovh", "OVH"), ("gandi", "Gandi"), ("ionos", "IONOS"),
                      ("1and1", "IONOS"), ("hostinger", "Hostinger"), ("o2switch", "o2switch"),
                      ("yahoodns", "Yahoo"), ("icloud", "Apple"), ("mailinblack", "Mailinblack"),
                      ("vadesecure", "Vade"), ("altospam", "Altospam"), ("proofpoint", "Proofpoint"),
                      ("mimecast", "Mimecast"), ("barracuda", "Barracuda"), ("bluemind", "BlueMind"),
                      ("zimbra", "Zimbra"), ("infomaniak", "Infomaniak"), ("ac-", "Éducation nationale")]:
        if key in j:
            return name
    return ""


class DnsCache:
    """Cache disque des résultats DNS par domaine (30 jours)."""

    def __init__(self, path: Path, ttl_days: int = 30):
        self.path = path
        self.ttl = ttl_days * 86400
        self.data: dict[str, dict] = {}
        if path.exists():
            self.data = json.loads(path.read_text())

    def get(self, domain: str) -> DomainInfo | None:
        d = self.data.get(domain)
        if not d or time.time() - d.get("checked", 0) > self.ttl or d.get("status") == "inconnu":
            return None
        return DomainInfo(**d)

    def put(self, domain: str, info: DomainInfo):
        self.data[domain] = info.__dict__

    def save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        tmp.replace(self.path)


DOH = ["https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"]


async def _doh(session, name: str, rtype: str) -> dict | None:
    import aiohttp
    for attempt in range(4):
        url = DOH[attempt % 2]
        try:
            async with session.get(url, params={"name": name, "type": rtype},
                                   headers={"accept": "application/dns-json"},
                                   timeout=aiohttp.ClientTimeout(total=15)) as r:
                if r.status == 200:
                    return await r.json(content_type=None)
        except Exception:
            pass
        await asyncio.sleep(0.5 + attempt)
    return None


async def check_domain(session, domain: str) -> DomainInfo:
    info = DomainInfo(checked=time.time())
    mx = await _doh(session, domain, "MX")
    if mx is None:
        return info  # inconnu
    st = mx.get("Status")
    if st == 3:  # NXDOMAIN
        info.status = "inexistant"
        return info
    if st != 0:
        return info
    answers = [a["data"] for a in mx.get("Answer", []) if a.get("type") == 15]
    hosts = [a.split()[-1].rstrip(".").lower() for a in answers if a.split()]
    if hosts:
        if len(hosts) == 1 and hosts[0] in ("", "."):
            info.status = "mx_nul"
            return info
        info.mx = sorted(set(hosts))[:4]
        info.provider = mx_provider(info.mx)
        info.status = "parque" if any(p in " ".join(info.mx) for p in PARKING_MX) else "ok"
        return info
    a = await _doh(session, domain, "A")
    if a is None:
        return info
    if a.get("Status") == 0 and any(x.get("type") == 1 for x in a.get("Answer", [])):
        info.status = "sans_mx_avec_ip"
    else:
        info.status = "inexistant"
    return info


async def check_domains(domains: list[str], cache: DnsCache, concurrency: int = 24, progress=None) -> None:
    import aiohttp
    todo = [d for d in sorted(set(domains)) if cache.get(d) is None]
    if not todo:
        return
    sem = asyncio.Semaphore(concurrency)
    done = 0
    conn = aiohttp.TCPConnector(limit=concurrency, ttl_dns_cache=600)
    async with aiohttp.ClientSession(trust_env=True, connector=conn) as session:
        async def one(d):
            nonlocal done
            async with sem:
                info = await check_domain(session, d)
            cache.put(d, info)
            done += 1
            if done % 500 == 0:
                cache.save()
                if progress:
                    progress(done, len(todo))
        await asyncio.gather(*(one(d) for d in todo))
    cache.save()


@dataclass
class Verdict:
    email: str
    statut: str
    detail: str
    fournisseur: str = ""


STATUS_RANK = {"invalide": 0, "inconnu": 1, "risque": 2, "probable": 3, "valide": 4}


def verdict(email: str, notes: list[str], dom: DomainInfo | None, disposable: set[str], *,
            official: bool = False, paid: str = "", bounced: bool = False) -> Verdict:
    """Combine toutes les preuves en un statut. `paid` = statut d'un vérificateur payant
    (valid / invalid / risky / accept all / unknown / ongoing)."""
    det = list(notes)
    if not EMAIL_RE.match(email or ""):
        return Verdict(email, "invalide", "; ".join(det + ["syntaxe incorrecte"]))
    local, domain = email.split("@")
    if bounced:
        return Verdict(email, "invalide", "; ".join(det + ["rebond connu / adresse remplacée"]))
    if domain in disposable:
        return Verdict(email, "invalide", "; ".join(det + ["adresse jetable"]))
    if ROLE_DEAD.match(local):
        return Verdict(email, "invalide", "; ".join(det + ["adresse technique (n'arrive à personne)"]))
    leg = LEGACY.get(domain)
    if leg and leg[0] == "ferme":
        return Verdict(email, "invalide", "; ".join(det + [leg[1]]))
    p = (paid or "").strip().lower()
    if p in ("invalid", "invalide", "unreachable", "bounce"):
        return Verdict(email, "invalide", "; ".join(det + [f"vérificateur payant : {paid}"]))
    prov = dom.provider if dom else ""
    if dom is None or dom.status == "inconnu":
        st = "inconnu"
        det.append("DNS sans réponse")
    elif dom.status in ("inexistant", "mx_nul"):
        return Verdict(email, "invalide", "; ".join(det + ["domaine inexistant" if dom.status == "inexistant" else "le domaine refuse tout email (MX nul)"]), prov)
    elif dom.status == "parque":
        return Verdict(email, "invalide", "; ".join(det + ["domaine parqué (à vendre)"]), prov)
    else:
        st = "probable"
        if dom.status == "sans_mx_avec_ip":
            st = "risque"
            det.append("domaine sans serveur mail déclaré (MX)")
    if st != "inconnu":
        if leg:
            st = "risque"
            det.append(leg[1])
        if p in ("risky", "accept all", "accept_all", "catch-all", "catch_all", "unknown"):
            st = "risque" if st != "invalide" else st
            det.append(f"vérificateur payant : {paid}")
        elif p in ("valid", "valide", "ok", "deliverable") and st == "probable":
            st = "valide"
            det.append("vérificateur payant : valide")
        if official and st == "probable":
            st = "valide"
            det.append("publiée par une source officielle")
        elif official:
            det.append("publiée par une source officielle")
    return Verdict(email, st, "; ".join(det), prov)


def run_cli():
    import argparse
    import csv
    ap = argparse.ArgumentParser(description="Vérifie une liste d'emails (une colonne 'email' ou un email par ligne).")
    ap.add_argument("fichier")
    ap.add_argument("--sortie", default="verif_resultat.csv")
    ap.add_argument("--cache", default=os.environ.get("CRX_DNS_CACHE", "dns_cache.json"))
    a = ap.parse_args()
    rows = []
    with open(a.fichier, newline="", encoding="utf-8-sig") as f:
        sample = f.read(4096)
        f.seek(0)
        if "@" in sample.splitlines()[0]:
            rows = [{"email": line.strip()} for line in f if line.strip()]
        else:
            first = sample.splitlines()[0]
            delim = max(",;\t", key=first.count) if any(c in first for c in ",;\t") else ","
            rows = list(csv.DictReader(f, delimiter=delim))
    col = next((c for c in rows[0].keys() if "mail" in c.lower()), "email")
    cache = DnsCache(Path(a.cache))
    norm = [normalize(r.get(col, "")) for r in rows]
    asyncio.run(check_domains([e.split("@")[1] for e, _ in norm if "@" in e], cache,
                              progress=lambda d, t: print(f"  domaines vérifiés : {d}/{t}")))
    disp = load_disposable()
    with open(a.sortie, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["email", "statut", "detail", "fournisseur"])
        for e, n in norm:
            d = cache.get(e.split("@")[1]) if "@" in e else None
            v = verdict(e, n, d, disp)
            w.writerow([v.email, v.statut, v.detail, v.fournisseur])
    print(f"Terminé : {a.sortie}")


if __name__ == "__main__":
    run_cli()
