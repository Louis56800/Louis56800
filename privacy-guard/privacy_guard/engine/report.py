import datetime as dt
from . import store

LBL = {"broker": "Courtier de données", "lead_gen": "Prospection B2B", "people_search": "Annuaire inversé / people-search", "leak_paste": "Paste / leak",
       "unknown": "À examiner", "protected": "Site légitime protégé"}
ST = {"confirmed": "confirmée", "review": "⏳ à valider", "requested": "demande envoyée", "removed": "✅ supprimée (vérifié)", "persistent": "⚠️ toujours en ligne",
      "escalate": "🚨 à escalader CNIL", "no_contact": "❌ sans contact", "unverified": "page illisible", "protected": "protégé", "rejected": "faux positif écarté"}


def build(path=None):
    c = store.conn()
    ex = [dict(r) for r in c.execute("SELECT * FROM exposures ORDER BY score DESC, domain")]
    cnt = lambda s: sum(1 for e in ex if e["status"] == s)
    L = [f"# Rapport privacy-guard — {dt.date.today()}", ""]
    q = c.execute("SELECT COUNT(*) n, SUM(done_at IS NOT NULL) ok, SUM(error IS NOT NULL) ko FROM queries").fetchone()
    L += ["## Synthèse", "", "| Indicateur | Valeur |", "|---|---|",
          f"| Requêtes de recherche | {q['n']} ({q['ok'] or 0} réussies, {q['ko'] or 0} en échec) |",
          f"| Expositions confirmées (contenu vérifié) | {sum(cnt(s) for s in ('confirmed','review','requested','removed','persistent','escalate','no_contact'))} |",
          f"| Demandes envoyées / préparées | {c.execute('SELECT COUNT(*) FROM requests').fetchone()[0]} |",
          f"| ✅ Suppressions vérifiées | {cnt('removed')} |", f"| ⚠️ Toujours en ligne après demande | {cnt('persistent')} |",
          f"| 🚨 À escalader | {cnt('escalate')} |", f"| ⏳ En attente de votre validation | {cnt('review')} |",
          f"| ❌ Sans contact (formulaire manuel) | {cnt('no_contact')} |", f"| 🛡️ Sites légitimes épargnés | {cnt('protected')} |",
          f"| Faux positifs écartés | {cnt('rejected')} |", ""]
    L += ["## Santé des moteurs", "", "| Moteur | Réussites | Échecs | Dernière erreur |", "|---|---|---|---|"]
    L += [f"| {r['provider']} | {r['ok']} | {r['fail']} | {r['last_error'] or ''} |" for r in c.execute("SELECT * FROM provider_health")] or ["| – | – | – | – |"]
    L += ["", "## Expositions confirmées", "", "| Statut | Type | Site | Trouvé | Page |", "|---|---|---|---|---|"]
    for e in ex:
        if e["status"] in ("rejected", "protected", "unverified"): continue
        L.append(f"| {ST.get(e['status'], e['status'])} | {LBL.get(e['category'], e['category'])} | {e['domain']} | {e['matched']} | {e['url']} |")
    L += ["", "## Demandes", "", "| Date | Courtier | Destinataire | Pages | Mode | État |", "|---|---|---|---|---|---|"]
    L += [f"| {r['sent_at'][:10]} | {r['broker']} | {r['to_addr']} | {r['n_urls']} | {r['mode']} | {r['status']} {r['note'] or ''} |" for r in c.execute("SELECT * FROM requests ORDER BY id DESC")]
    L += ["", "## 🛡️ Sites légitimes épargnés (aucune demande envoyée)", ""]
    L += [f"- {d}" for d in sorted({e['domain'] for e in ex if e['status'] == 'protected'})] or ["- (aucun)"]
    text = "\n".join(L) + "\n"
    if path:
        open(path, "w", encoding="utf-8").write(text)
    return text


TARGET_STATUS = {"queued": "à demander", "drafted": "à demander", "confirmed": "à demander", "review": "à demander", "no_contact": "à demander", "requested": "demandé",
                 "removed": "supprimé", "persistent": "toujours en ligne", "escalate": "toujours en ligne"}


def targets():
    """Doc pg/targets : un item par courtier du registre (broker/lead_gen) avec ≥1 exposition confirmée. Aucune donnée personnelle."""
    import datetime as dt
    from . import policy, registry, store
    c, reg = store.conn(), registry.load()
    allow = [r["domain"] for r in c.execute("SELECT domain FROM allow")]
    by = {}
    for r in c.execute("SELECT * FROM exposures WHERE status IN ('queued','drafted','confirmed','review','no_contact','requested','removed','persistent','escalate') AND score>=3"):
        if r["category"] not in policy.AUTO or policy.is_protected(r["domain"], allow): continue
        by.setdefault(r["domain"], []).append(r)
    items = []
    for d, rows in sorted(by.items()):
        b = registry.find(d, reg) or {}
        order = ["à demander", "demandé", "toujours en ligne", "supprimé"]
        stt = min((TARGET_STATUS[r["status"]] for r in rows), key=order.index)
        items.append(dict(domain=d, name=b.get("name", d), category=rows[0]["category"], pages=len([r for r in rows if r["status"] != "removed"]),
                          contact=b.get("email", ""), verified=registry.verified_source(b), status=stt))
    # angles morts : domaines de courtiers/annuaires dont les pages sont bloquées (défi anti-bot, 403/429) : listés, jamais contournés
    done = {i["domain"] for i in items}
    for r in c.execute("SELECT domain, n, reason FROM blind ORDER BY n DESC"):
        d = r["domain"]; b = registry.find(d, reg)
        if d in done or policy.is_protected(d, allow) or not b: continue
        items.append(dict(domain=d, name=b.get("name", d), category="broker", pages=0, contact=b.get("email", ""), verified=registry.verified_source(b),
                          status="angle mort", blind=True, blocked_pages=r["n"], reason=r["reason"]))
    # liste préventive FR/UE (brokers_fr.json) : un item par courtier, statut selon la file d'envoi ; angles morts du fichier ajoutés
    import json as _json
    from pathlib import Path as _P
    sent = {r["domain"] for r in c.execute("SELECT domain FROM outbox WHERE kind='preventive' AND state='sent'")}
    have = {i["domain"]: i for i in items}
    for b in reg:
        if not b.get("preventive"): continue
        d = registry._reg_domain(b["email"]) if b.get("email") else (sorted(registry.domains_of(b))[0] if registry.domains_of(b) else None)
        if not d or policy.is_protected(d, allow): continue
        if d in have: have[d]["preventive"] = True; continue
        items.append(dict(domain=d, name=b.get("name", d), category=b.get("category", ""), pages=0, contact=b.get("email", ""), verified=registry.verified_source(b),
                          status="demandé" if d in sent else "à demander", preventive=True))
    try:
        for bl in _json.loads((_P(__file__).parent.parent / "brokers_fr.json").read_text(encoding="utf-8")).get("angles_morts", []):
            if bl["domain"] not in have and not any(i["domain"] == bl["domain"] for i in items):
                items.append(dict(domain=bl["domain"], name=bl["name"], category="préventif", pages=0, contact="", verified=False, status="angle mort", preventive=True, blind=True, reason=bl["reason"]))
    except Exception:
        pass
    return {"updated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(), "items": items}
