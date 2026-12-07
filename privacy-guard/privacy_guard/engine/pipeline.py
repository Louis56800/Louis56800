"""Orchestrateur : plan → recherche (heures, reprenable) → filtre légitimes → vérification contenu → demandes → re-contrôle."""
import datetime as dt, os, random, re, time
from collections import Counter
from .. import mailer, netfree, templates
from . import mailout, outbox, plan as planner, policy, providers, registry, store, verify

CONFIRM = 3
MAX_PAGES_PER_DOMAIN = 6
RESEND_DAYS, RECHECK_DAYS = 30, 30


def _progress(state="running", phase="search", done=0, total=0, confirmed=0, started="", note=""):
    """~/.privacy-guard/progress.json (lu par le tableau de bord). La note ne doit contenir AUCUNE donnée personnelle."""
    import json
    from ..profile import HOME, ensure_home
    ensure_home()
    f = HOME / "progress.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(state=state, phase=phase, done=done, total=total, confirmed=confirmed, started=started,
                                   updated=store.iso(store.now()), note=note), ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def _note(q):
    m = __import__("re").match(r"site:([\w.-]+) ", q)
    return f"Recherche sur les annuaires et courtiers ({m.group(1)})" if m else "Recherche des identifiants (pages web, annuaires inversés, fuites)"


def run(profile, hours=5.0, auto=False, send=False, aggressive=False, rate=None, log=print, provs=None):
    c = store.conn(); reg = registry.load()
    allow = [r["domain"] for r in c.execute("SELECT domain FROM allow")]
    rate = float(os.environ.get("PG_RATE", 8)) if rate is None else rate
    stats = Counter()
    started = store.iso(store.now())
    _progress("running", "prepare", 0, 0, 0, started, "Préparation du plan de recherche")
    # 1. recherche
    queries = planner.build(profile, reg)
    done = {r["q"] for r in c.execute("SELECT q FROM queries WHERE done_at IS NOT NULL")}
    todo = [q for q in queries if q not in done]
    ndone0 = len(queries) - len(todo)
    _progress("running", "search", ndone0, len(queries), 0, started, "Recherche démarrée")
    log(f"Plan : {len(queries)} requêtes, {len(todo)} restantes (reprise automatique).")
    provs = provs or providers.available()
    dead, fails = set(), Counter()
    deadline = time.time() + hours * 3600
    blind_doms = {r[0] for r in c.execute("SELECT domain FROM blind")}
    per_domain = Counter(r["domain"] for r in c.execute("SELECT domain FROM exposures"))
    for i, q in enumerate(todo):
        nconf = c.execute("SELECT COUNT(*) FROM exposures WHERE status IN ('confirmed','review','requested')").fetchone()[0]
        _progress("running", "search", ndone0 + i, len(queries), nconf, started, _note(q))
        if time.time() > deadline:
            log("Durée max atteinte : arrêt propre, la prochaine exécution reprend ici."); break
        live = [p for p in provs if p.name not in dead]
        if not live:
            log("Plus aucun moteur disponible : arrêt."); break
        res, err = None, None
        for p in live:
            try:
                res = p.search(*_split(q)); c.execute("INSERT INTO provider_health(provider,ok) VALUES(?,1) ON CONFLICT(provider) DO UPDATE SET ok=ok+1", (p.name,)); fails[p.name] = 0; break
            except Exception as e:
                err = f"{p.name}: {str(e)[:120]}"; fails[p.name] += 1
                c.execute("INSERT INTO provider_health(provider,fail,last_error) VALUES(?,1,?) ON CONFLICT(provider) DO UPDATE SET fail=fail+1,last_error=?", (p.name, err, err))
                if fails[p.name] >= 4: dead.add(p.name); log(f"Moteur écarté : {err}")
        if res is None:
            c.execute("INSERT OR REPLACE INTO queries VALUES(?,?,?,?,?)", (q, "-", None, 0, err)); c.commit(); stats["requetes_echec"] += 1; time.sleep(rate); continue
        m = re.match(r"site:(\S+) ", q)
        if m:   # le moteur renvoie des pages hors-sujet quand le domaine n'a aucun résultat : on ne garde que le domaine demandé
            res = [r for r in res if registry.dom(r["url"]) == m.group(1) or registry.dom(r["url"]).endswith("." + m.group(1))]
        c.execute("INSERT OR REPLACE INTO queries VALUES(?,?,?,?,?)", (q, p.name, store.iso(store.now()), len(res), None)); stats["requetes_ok"] += 1
        for r in res:
            url = r["url"].split("#")[0]
            known = c.execute("SELECT status FROM exposures WHERE url=?", (url,)).fetchone()
            if known and known["status"] == "recheck":
                c.execute("DELETE FROM exposures WHERE url=?", (url,)); known = None   # page illisible la fois précédente : on retente (extrait + navigateur)
            if known:
                c.execute("UPDATE exposures SET last_seen=? WHERE url=?", (store.iso(store.now()), url)); continue
            cat, d, b = policy.classify(url, allow, reg)
            ts = store.iso(store.now())
            if cat == "protected":
                c.execute("INSERT INTO exposures(url,domain,category,title,matched,score,status,first_seen,last_seen) VALUES(?,?,?,?,?,?,?,?,?)",
                          (url, d, cat, r.get("title", ""), "", 0, "protected", ts, ts)); stats["protege_ignore"] += 1; continue
            if per_domain[d] >= MAX_PAGES_PER_DOMAIN:
                continue
            ev = ""
            try:
                if d in blind_doms:
                    raise RuntimeError("angle mort : domaine déjà bloqué, on n'insiste pas")
                try:
                    sc, found = verify.fetch_and_score(url, profile)
                except Exception as e:
                    code = str(e)
                    retry = isinstance(e, verify.NeedsBrowser) or "403" in code or "405" in code or "412" in code
                    if not retry or d in blind_doms or os.environ.get("PG_NO_BROWSER"):
                        raise
                    try:
                        sc, found = verify.fetch_browser(url, profile); ev = "browser"
                    except verify.Blind as b:
                        blind_doms.add(d); c.execute("INSERT OR IGNORE INTO blind(domain,n,reason) VALUES(?,0,?)", (d, str(b)[:80]))
                        raise RuntimeError("angle mort : " + str(b))
            except Exception as e:
                if d in blind_doms or "429" in str(e):
                    c.execute("INSERT INTO blind(domain,n,reason) VALUES(?,1,?) ON CONFLICT(domain) DO UPDATE SET n=n+1", (d, "429 trop de requêtes" if "429" in str(e) else "accès refusé"))
                sc, found = verify.score(f"{r.get('title', '')} {r.get('snippet', '')}", profile)   # preuve par extrait
                if sc >= CONFIRM:
                    c.execute("INSERT INTO exposures(url,domain,category,title,matched,score,status,first_seen,last_seen,note) VALUES(?,?,?,?,?,?,?,?,?,?)",
                              (url, d, cat, r.get("title", ""), ",".join(found), sc, "confirmed", ts, ts, "evidence=snippet")); per_domain[d] += 1
                    stats["confirmees"] += 1; stats["confirmees_extrait"] += 1; log(f"  ✔ exposition confirmée (extrait) [{cat}] {d} ({','.join(found)})")
                    continue
                c.execute("INSERT INTO exposures(url,domain,category,title,matched,score,status,first_seen,last_seen,note) VALUES(?,?,?,?,?,?,?,?,?,?)",
                          (url, d, cat, r.get("title", ""), "", 0, "unverified", ts, ts, str(e)[:100])); stats["page_illisible"] += 1; continue
            status = "confirmed" if sc >= CONFIRM else "rejected"
            c.execute("INSERT INTO exposures(url,domain,category,title,matched,score,status,first_seen,last_seen) VALUES(?,?,?,?,?,?,?,?,?)",
                      (url, d, cat, r.get("title", ""), ",".join(found), sc, status, ts, ts))
            per_domain[d] += 1; stats["confirmees" if status == "confirmed" else "faux_positifs_ecartes"] += 1
            if status == "confirmed": log(f"  ✔ exposition confirmée [{cat}] {d} ({','.join(found)})")
        c.commit()
        time.sleep(rate * (0.7 + 0.6 * random.random()))
    # 2. demandes
    _progress("running", "requests", len(queries), len(queries), 0, started, "Classement des résultats (aucun envoi)")
    stats.update(send_requests(c, profile, reg, auto, send, aggressive, log))
    # 3. re-contrôle des demandes anciennes
    _progress("running", "recheck", len(queries), len(queries), 0, started, "Re-contrôle des pages")
    stats.update(recheck(c, profile, send, log))
    c.commit()
    nconf = c.execute("SELECT COUNT(*) FROM exposures WHERE status IN ('confirmed','review','requested')").fetchone()[0]
    _progress("done", "done", len(queries), len(queries), nconf, started, "Recherche terminée")
    return dict(stats)


def _split(q):
    """'requête||p2' → ('requête', 2) : pagination encodée dans la clé de reprise."""
    base, _, pg = q.partition("||p")
    return base, int(pg or 1)


def contact_for(b, domain):
    if b and b.get("email"): return b["email"]
    try:
        emails, _ = netfree.discover_contacts(domain)
    except Exception:
        emails = []
    return emails[0] if emails else None


def send_requests(c, profile, reg, auto, send, aggressive, log):
    st = Counter()
    rows = c.execute("SELECT * FROM exposures WHERE status IN ('confirmed','review','no_contact','drafted') ORDER BY domain").fetchall()
    by = {}
    for r in rows: by.setdefault(r["domain"], []).append(r)
    for d, items in by.items():
        cat = items[0]["category"]
        b = registry.find(d, reg)
        allowed = cat in policy.AUTO or (aggressive and cat == "people_search")
        if not (auto and allowed):
            for r in items: c.execute("UPDATE exposures SET status='review' WHERE id=?", (r["id"],))
            st["a_valider"] += len(items); continue
        if policy.is_protected(d, allow := [r["domain"] for r in c.execute("SELECT domain FROM allow")]):
            for r in items: c.execute("UPDATE exposures SET status='protected' WHERE id=?", (r["id"],))
            continue
        if not b:   # jamais de demande automatique hors registre de courtiers
            for r in items: c.execute("UPDATE exposures SET status='review' WHERE id=?", (r["id"],))
            st["a_valider"] += len(items); continue
        recent = c.execute("SELECT 1 FROM requests WHERE domain=? AND sent_at>? AND status!='failed' AND mode!='outbox'", (d, store.iso(store.now() - dt.timedelta(days=60)))).fetchone()
        if recent:
            continue
        to = contact_for(b, d)
        if not to or not mailer.has_mx(to.split("@")[1]):
            for r in items: c.execute("UPDATE exposures SET status='no_contact',note=? WHERE id=?", ((b or {}).get("optout_url") or "formulaire web à remplir", r["id"]))
            st["sans_contact"] += len(items); continue
        lang = (b or {}).get("lang") or ("fr" if d.endswith((".fr", ".eu")) else "en")
        subject, body = templates.render(profile, lang)
        urls = "\n".join(f"  - {r['url']}" for r in items)
        body += ("\n\nPages concernées / Pages concerned :\n" + urls)
        try:
            if send and policy.may_send(d, b, to):   # autorisé : file d'envoi (envoyée par la session parente), jamais envoyé ici
                oid = outbox.queue(c, d, to, subject, body, "request", [r["id"] for r in items])
                if oid:
                    for r in items: c.execute("UPDATE exposures SET status='queued',contact=? WHERE id=?", (to, r["id"]))
                    st["demandes_en_file"] += 1; log(f"  → en file d'envoi : {d} ({len(items)} page(s))")
                continue
            mode = mailout.deliver(to, subject, body, (profile["emails"] or [None])[0], False)   # brouillon outbox/
            ts = store.now()
            c.execute("INSERT INTO requests(domain,broker,to_addr,sent_at,mode,n_urls,status,note) VALUES(?,?,?,?,?,?,?,?)", (d, (b or {}).get("name", d), to, store.iso(ts), mode, len(items), "draft", ""))
            for r in items: c.execute("UPDATE exposures SET status='drafted',contact=? WHERE id=?", (to, r["id"]))
            st["demandes_" + ("preparees" if mode == "outbox" else "envoyees")] += 1; log(f"  → demande {mode} : {d} ({len(items)} page(s)) → {to}")
        except Exception as e:
            c.execute("INSERT INTO requests(domain,broker,to_addr,sent_at,mode,n_urls,status,note) VALUES(?,?,?,?,?,?,?,?)", (d, d, to, store.iso(store.now()), "smtp", len(items), "failed", str(e)[:120])); st["demandes_echec"] += 1
    return st


def recheck(c, profile, send, log):
    """Vérifie que les données ont réellement disparu (ce qu'Incogni ne montre pas)."""
    st = Counter()
    for r in c.execute("SELECT * FROM exposures WHERE status IN ('requested','persistent','drafted') AND next_check<=?", (store.iso(store.now()),)).fetchall():
        try:
            sc, _ = verify.fetch_and_score(r["url"], profile)
        except Exception as e:
            sc = 0 if "404" in str(e) or "410" in str(e) else None
        if sc is not None and sc < CONFIRM:
            c.execute("UPDATE exposures SET status='removed' WHERE id=?", (r["id"],)); st["supprimees_verifiees"] += 1; continue
        if sc is None or r["status"] == "drafted": continue   # brouillon jamais envoyé : pas de relance
        if r["attempts"] >= 3:
            c.execute("UPDATE exposures SET status='escalate' WHERE id=?", (r["id"],)); st["a_escalader_cnil"] += 1; continue
        subject = "RELANCE – demande d'effacement sans suite (art. 12.3 RGPD)"
        body = (f"Madame, Monsieur,\n\nMa demande d'effacement du {(r['requested_at'] or '')[:10]} n'a pas été suivie d'effet : la page {r['url']} contient toujours mes données. "
                f"Je vous mets en demeure d'y remédier sous 8 jours, à défaut je saisirai la CNIL.\n\n{profile['first_name']} {profile['last_name']}")
        if r["contact"] and send and policy.may_send(r["domain"], registry.find(r["domain"], registry.load()), r["contact"]):
            outbox.queue(c, r["domain"], r["contact"], subject, body, "reminder", [r["id"]])
        c.execute("UPDATE exposures SET status='persistent',attempts=attempts+1,next_check=? WHERE id=?", (store.iso(store.now() + dt.timedelta(days=RESEND_DAYS)), r["id"])); st["relances"] += 1
    return st


PREVENTIVE_GAP_DAYS = 60


def preventive(c, profile, send, log=print):
    """Demandes PRÉVENTIVES (type Incogni) : un courrier par courtier de brokers_fr.json, jamais de doublon sous 60 jours.
    Mise en file UNIQUEMENT si may_send(kind='preventive') ; sinon rien ne part (comptage des courtiers éligibles seulement)."""
    st = Counter(); allow = [r["domain"] for r in c.execute("SELECT domain FROM allow")]
    since = store.iso(store.now() - dt.timedelta(days=PREVENTIVE_GAP_DAYS))
    for b in registry.load():
        if not b.get("preventive"): continue
        to = b.get("email"); d = registry._reg_domain(to) if to else None   # domaine de l'email vérifié = domaine du courtier
        if not d or not to or policy.is_protected(d, allow) or d in policy.NON_DELETABLE or not registry.verified_source(b): st["prev_sans_contact_verifie"] += 1; continue
        if c.execute("SELECT 1 FROM outbox WHERE domain=? AND kind='preventive' AND state IN ('pending','sent') AND created>?", (d, since)).fetchone(): continue
        if c.execute("SELECT 1 FROM outbox WHERE domain=? AND kind='preventive' AND state='sent'", (d,)).fetchone(): continue   # déjà contacté : seule la relance (30 j) peut suivre
        st["prev_eligibles"] += 1
        if send and policy.may_send(d, b, to, "preventive"):
            lang = b.get("lang") or ("fr" if b.get("country") == "FR" else "en")
            subject, body = templates.render(profile, lang if lang in ("fr", "en") else "en", preventive=True)
            if outbox.queue(c, d, to, subject, body, "preventive", []): st["prev_en_file"] += 1; log(f"  → préventif en file : {d}")
    c.commit()
    return st


def preventive_reminders(c, profile, send, log=print):
    """Relance à 30 jours d'un courrier préventif envoyé, SAUF si le courtier a répondu (domaine listé dans ~/.privacy-guard/replies.json)."""
    import json
    from ..profile import HOME
    try: replied = set(json.loads((HOME / "replies.json").read_text(encoding="utf-8")))
    except Exception: replied = set()
    st = Counter(); limit = store.iso(store.now() - dt.timedelta(days=30))
    for r in c.execute("SELECT * FROM outbox WHERE kind='preventive' AND state='sent' AND created<?", (limit,)).fetchall():
        d = r["domain"]
        if d in replied or c.execute("SELECT 1 FROM outbox WHERE domain=? AND kind='preventive_reminder'", (d,)).fetchone(): continue
        b = registry.find(d, registry.load(), preventive=True)
        if not (send and b and policy.may_send(d, b, r["to_addr"], "preventive")): continue
        body = (f"Madame, Monsieur,\n\nSans réponse de votre part à ma demande du {r['created'][:10]} (accès art. 15, effacement art. 17, opposition art. 21 RGPD), "
                f"je vous rappelle que le délai d'un mois (art. 12.3) est écoulé. Je vous mets en demeure d'y répondre sous 8 jours, à défaut je saisirai la CNIL.\n\n"
                f"{profile['first_name']} {profile['last_name']}")
        if outbox.queue(c, d, r["to_addr"], "RELANCE – demande RGPD sans réponse (art. 12.3)", body, "preventive_reminder", []): st["prev_relances_en_file"] += 1
    c.commit()
    return st
