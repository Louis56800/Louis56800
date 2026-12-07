"""Plan de requêtes : identifiants × variantes de format × gabarits × (un site: par courtier du registre). Reprenable.
Une requête 'xxx||p2' = page 2 de 'xxx'."""
import re
from . import registry

# Annuaires inversés / people-search / sociétés FR-UE hors registre californien (liste publique, éditable).
FR_EU_EXTRA = ["tellows.fr", "numeroinconnu.fr", "annuaire-inverse.net", "annuaire.118000.fr", "pagesblanches.fr", "118712.fr", "copainsdavant.com",
               "123people.fr", "infogreffe.fr", "societe.com", "pappers.fr", "verif.com", "manageo.fr", "score3.fr", "kompass.com", "viadeo.com",
               "annuaire-telephone.com", "numerosinconnus.fr", "qui-m-appelle.com", "quiappelle.fr", "whocalld.com", "sync.me", "truecaller.com",
               "getcontact.com", "pipl.com", "spokeo.com", "radaris.com", "peekyou.com", "fastpeoplesearch.com", "truepeoplesearch.com", "mylife.com",
               "beenverified.com", "thatsthem.com", "zabasearch.com", "intelius.com", "ancestry.com", "geneanet.org", "pastebin.com", "telegra.ph",
               "archive.org", "annuairefrancais.fr", "location-voiture.org", "yatedo.fr", "dirigeant.societe.com", "bodacc.fr", "rocketreach.co"]


def phone_variants(p):
    d = re.sub(r"\D", "", p)
    if d.startswith("33") and len(d) == 11: d = "0" + d[2:]
    elif d.startswith("00") and len(d) == 13: d = "0" + d[4:]
    if len(d) != 10: return [p]
    pairs = [d[i:i + 2] for i in range(0, 10, 2)]
    return list(dict.fromkeys([p, " ".join(pairs), ".".join(pairs), d, f"+33 {d[1]} " + " ".join(pairs[1:]), f"0033{d[1:]}", f"+33{d[1:]}"]))


def build(profile, reg):
    f, l, city = profile["first_name"], profile["last_name"], profile.get("city", "")
    full = f"{f} {l}"
    q, pages = [], []   # pages : requêtes d'identifiants pour lesquelles on demande aussi les pages 2 et 3
    for ph in profile["phones"]:
        v = phone_variants(ph)
        ids = [f'"{x}"' for x in v[:6]]
        q += ids; pages += ids[:3]
        for t in ('"{p}" avis OR "qui appelle" OR "qui m\'a appelé"', '"{p}" démarchage OR spam OR arnaque OR harcèlement',
                  '"{p}" annuaire inversé', '"{p}" tellows OR numeroinconnu OR "who called"', '"{p}" commentaires OR signalement OR réclamation'):
            q.append(t.format(p=v[0]))
        q += [f'"{v[1]}" avis', f'"{v[2]}" avis']
    for e in profile["emails"]:
        local, dom = e.split("@")
        ids = [f'"{e}"', f'"{e.upper()}"', f'"{local}" "{dom}"', f'"{local}"']
        q += ids + [f'"{e}" -site:{dom}', f'"{e}" pastebin OR leak OR dump OR combolist', f'"{e}" profil OR compte OR inscrit']
        pages += ids[:2]
    names = [f'"{f} {l}"', f'"{l} {f}"', f'"{f[0]}. {l}"', f'"{f[0]} {l}"']
    for n in names[:2]:
        for suffix in (city, "téléphone", "adresse", f"{city} email", "profil", "linkedin OR facebook OR copainsdavant OR viadeo", "dirigeant OR société OR pappers OR societe.com",
                       "annuaire", "personne OR people OR trouver", "archive OR cache"):
            x = f"{n} {suffix}".strip(); q.append(x)
        pages.append(f"{n} {city}".strip())
    q += [f"{names[2]} {city}".strip(), f"{names[3]} {city}".strip()]
    for a in profile["addresses"]:
        street = a.split(",")[0].strip()
        zipc = re.search(r"\b\d{5}\b", a)
        q += [f'"{full}" "{street}"', f'"{street}" {city}'.strip(), f'"{street}" "{l}"']
        if zipc: q += [f'"{zipc.group(0)}" "{l}" "{f}"', f'"{l}" {zipc.group(0)} adresse']
    for alias in profile.get("aliases", []):
        q += [f'"{alias}"', f'"{alias}" profil']
    pages = list(dict.fromkeys(pages))
    seen_dom, site_q = set(), []
    reg = list(reg) + [{"website": "https://" + d} for d in FR_EU_EXTRA]
    phones = profile["phones"][:1]
    for b in reg:
        for d in sorted(registry.domains_of(b)):
            if d not in seen_dom and not d.endswith(("gmail.com", "outlook.com", "yahoo.com", "hotmail.com")):
                seen_dom.add(d)
                site_q.append(f'site:{d} "{full}"')
                for ph in phones:
                    site_q.append(f'site:{d} "{ph}"')
    out, s = [], set()
    # ordre : identifiants d'abord, puis pages 2-3, puis les site: (peu probants → à la fin)
    for x in q + [f"{x}||p{n}" for n in (2, 3) for x in pages] + site_q:
        if x not in s:
            s.add(x); out.append(x)
    return out
