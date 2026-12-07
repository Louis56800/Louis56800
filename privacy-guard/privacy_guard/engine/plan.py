"""Plan de requêtes : identifiants × gabarits × (un site: par courtier du registre). Reprenable après interruption."""
from . import registry


def build(profile, reg):
    f, l, city = profile["first_name"], profile["last_name"], profile.get("city", "")
    full = f"{f} {l}"
    q = []
    for p in profile["phones"]:
        q += [f'"{p}"', f'"{p}" avis OR "qui appelle" OR annuaire', f'"{p}" démarchage OR spam']
    for e in profile["emails"]:
        q += [f'"{e}"', f'"{e}" -site:{e.split("@")[1]}']
    q += [f'"{full}" {city}'.strip(), f'"{l} {f}" {city}'.strip(), f'"{full}" téléphone', f'"{full}" adresse', f'"{full}" {city} email'.strip()]
    for a in profile["addresses"]:
        q.append(f'"{full}" "{a.split(",")[0]}"')
    for alias in profile.get("aliases", []):
        q.append(f'"{alias}"')
    seen_dom = set()
    for b in reg:
        for d in sorted(registry.domains_of(b)):
            if d not in seen_dom and not d.endswith(("gmail.com", "outlook.com")):
                seen_dom.add(d)
                q.append(f'site:{d} "{full}"')
                for p in profile["phones"][:2]:
                    q.append(f'site:{d} "{p}"')
    out, s = [], set()
    for x in q:
        if x not in s:
            s.add(x); out.append(x)
    return out
