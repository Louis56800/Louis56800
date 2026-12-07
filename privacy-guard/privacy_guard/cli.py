import argparse, datetime as dt, getpass, json, sys, time, urllib.parse, urllib.request
from pathlib import Path
from . import calls, db, hibp, mailer, netfree, profile as prof, templates, webforms

BROKERS = json.loads((Path(__file__).parent / "brokers.json").read_text(encoding="utf-8"))["brokers"]
by_id = {b["id"]: b for b in BROKERS}


def pick_lang(b, forced=None):
    if forced:
        return forced
    return b.get("lang") or ("fr" if b.get("country") == "FR" else "en")


def cmd_init(a):
    print("Création du profil (stocké localement dans ~/.privacy-guard/profile.json, chmod 600).")
    ask = lambda q: input(q + " : ").strip()
    multi = lambda q: [x.strip() for x in input(q + " (séparés par des virgules) : ").split(",") if x.strip()]
    p = {"first_name": ask("Prénom"), "last_name": ask("Nom"), "aliases": multi("Autres noms/pseudos"),
         "emails": multi("Emails"), "phones": multi("Téléphones"), "addresses": multi("Adresses postales"),
         "birthdate": ask("Date de naissance (optionnel)"), "city": ask("Ville (pour les recherches)")}
    prof.save(p)
    print("Profil enregistré.")


def cmd_scan(a):
    p = prof.load()
    lines = [f"# Rapport de veille — {dt.date.today()}", ""]
    lines.append("## Fuites connues (Have I Been Pwned)")
    for e in p["emails"]:
        try:
            r = hibp.breaches_for_email(e)
            if r is None:  # pas de clé : source gratuite XposedOrNot
                names = netfree.xposed_breaches(e)
                r = [{"Name": n, "DataClasses": []} for n in names]
        except Exception as ex:
            lines.append(f"- {e} : source injoignable ({ex})"); continue
        if not r:
            lines.append(f"- {e} : ✅ aucune fuite connue")
        else:
            lines.append(f"- {e} : ⚠️ {len(r)} fuite(s)")
            for b in r:
                lines.append(f"    - {b['Name']} ({b.get('BreachDate','?')}) : {', '.join(b.get('DataClasses', []))}")
    lines += ["", "## Présence chez les courtiers / annuaires"]
    city = p.get("city", "")
    for b in BROKERS:
        if not b.get("search_url"):
            continue
        url = b["search_url"].format(first=urllib.parse.quote(p["first_name"].lower()),
                                     last=urllib.parse.quote(p["last_name"].lower()), city=urllib.parse.quote(city))
        status = "à vérifier manuellement"
        if a.probe:
            try:
                req = urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"})
                html = urllib.request.urlopen(req, timeout=15).read().decode(errors="ignore").lower()
                hit = p["last_name"].lower() in html and p["first_name"].lower() in html
                status = "🔎 nom trouvé dans la page (probable)" if hit else "non détecté"
            except Exception as ex:
                status = f"inaccessible ({type(ex).__name__}) — vérifier manuellement"
            time.sleep(1)
        lines.append(f"- {b['name']} : {status} — {url}")
    lines += ["", "## Pour le téléphone / l'adresse",
              "Aucune API publique fiable : recherchez vos numéros/adresses sur Google (entre guillemets) et dans les annuaires ci-dessus.",
              "Les demandes d'effacement (`privacy-guard request`) incluent tous vos identifiants."]
    out = "\n".join(lines)
    prof.ensure_home()
    f = prof.REPORTS / f"scan-{dt.date.today()}.md"
    f.write_text(out, encoding="utf-8")
    print(out + f"\n\nRapport enregistré : {f}")


def cmd_brokers(a):
    for b in BROKERS:
        flag = "email" if b.get("email") else "web"
        extra = ""
        if a.verify and b.get("email"):
            extra = "  MX:" + ("ok" if mailer.has_mx(b["email"].split("@")[1]) else "ABSENT")
        print(f"{b['id']:15} {b['name']:28} {b['country']:3} {b['category']:24} [{flag}] {b.get('email','')}{extra}")


def cmd_request(a):
    p = prof.load()
    targets = [by_id[i] for i in a.only] if a.only else BROKERS
    conf = None if a.dry_run else mailer.smtp_conf()
    sent = skipped = 0
    web = []
    for b in targets:
        if b.get("optout_url"):
            web.append(b)
        if not b.get("email"):
            continue
        last = db.last_sent(b["id"])
        if last and not a.force:
            print(f"= {b['name']}: déjà demandé le {last[:10]} (--force pour renvoyer)"); skipped += 1; continue
        domain = b["email"].split("@")[1]
        if not mailer.has_mx(domain):
            print(f"! {b['name']}: domaine {domain} sans MX, ignoré (corrigez brokers.json)"); skipped += 1; continue
        subject, body = templates.render(p, pick_lang(b, a.lang))
        if a.dry_run:
            print(f"--- [DRY-RUN] à {b['email']} ({b['name']})\nObjet: {subject}\n{body[:200]}...\n")
            continue
        try:
            mailer.send(conf, b["email"], subject, body, reply_to=p["emails"][0] if p["emails"] else None)
            db.add(b, "email", b["email"]); sent += 1
            print(f"✓ {b['name']} → {b['email']}")
            time.sleep(2)
        except Exception as ex:
            db.add(b, "email", b["email"], "failed", str(ex)); print(f"✗ {b['name']}: {ex}")
    if a.dry_run:
        print("Aucun envoi (dry-run). Relancez avec --send pour envoyer réellement.")
    else:
        print(f"\n{sent} demande(s) envoyée(s), {skipped} ignorée(s).")
    if web:
        print("\nFormulaires web à compléter manuellement (captcha/vérification, non automatisables) :")
        for b in web:
            print(f"  - {b['name']}: {b['optout_url']}")
            if not a.dry_run:
                db.add(b, "web", b["optout_url"], "todo")


def cmd_status(a):
    now = dt.datetime.now(dt.timezone.utc)
    for rid, bid, name, ch, tgt, sent, dl, st, note in db.all_rows():
        late = st in ("sent", "todo") and ch == "email" and now > dt.datetime.fromisoformat(dl)
        print(f"#{rid:<3} {name:26} {ch:5} {st:9} envoyé {sent[:10]} échéance {dl[:10]}{'  ⏰ RELANCE/CNIL' if late else ''} {note}")
    print("\nMarquer une demande : privacy-guard mark <id> done|refused|sent")
    print("Hors délai (1 mois) → relance, puis plainte : https://www.cnil.fr/fr/plaintes")


def cmd_discover(a):
    """Trouve (gratuitement) les vrais contacts DPO/formulaires des courtiers et met brokers.json à jour."""
    path = Path(__file__).parent / "brokers.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    for b in data["brokers"]:
        doms = {b["email"].split("@")[1]} if b.get("email") else set()
        if b.get("search_url"):
            doms.add(urllib.parse.urlparse(b["search_url"]).netloc.replace("www.", ""))
        found, forms = [], []
        for d in doms:
            e, f = netfree.discover_contacts(d); found += e; forms += f
        if found:
            if b.get("email") not in found:
                print(f"~ {b['name']}: {b.get('email')} -> {found[0]} (autres: {found[1:3]})")
                b["email"] = found[0]
            b["verified"] = True
        if forms and not b.get("optout_url"):
            b["optout_url"] = forms[0]
        if not found:
            print(f"? {b['name']}: rien trouvé automatiquement (réseau ou site bloquant)")
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")


def cmd_forms(a):
    p = prof.load()
    for b in BROKERS:
        if b.get("optout_url") and (not a.only or b["id"] in a.only):
            print(f"{b['name']}: {webforms.fill_form(b['optout_url'], p, headless=not a.show)}")


def cmd_calls(a):
    print(calls.GUIDE)
    if a.csv:
        ent = calls.analyse(a.csv)
        for s, n, why in ent:
            print(f"score {s}  {n}  {why}")
        if ent:
            print("Fichiers générés :", *calls.write_blocklists(ent))
            print("\nTexte pour SignalConso/33700 (exemple) :\n" + calls.SIGNAL_TEXT.format(number=ent[0][1], dates="voir journal", why=ent[0][2]))


def cmd_company(a):
    """Courrier d'opposition + demande d'origine des données à une entreprise qui vous a appelé."""
    p = prof.load()
    subject, body = templates.render(p, "fr")
    body += "\n\nCes données ont servi à me démarcher par téléphone le {} depuis le numéro {}. Je suis inscrit(e) sur Bloctel (art. L223-1 C. consom.) : tout nouvel appel sera signalé à la DGCCRF et à la CNIL.".format(a.date, a.number)
    print(f"À : {a.to}\nObjet : {subject}\n\n{body}")
    if a.send:
        mailer.send(mailer.smtp_conf(), a.to, subject, body, reply_to=(p["emails"] or [None])[0])
        print("Envoyé.")


def cmd_followup(a):
    """Pour chaque demande sans réponse après 30 jours : relance et brouillon de plainte CNIL."""
    now = dt.datetime.now(dt.timezone.utc)
    p = prof.load()
    late = [r for r in db.all_rows() if r[3] == "email" and r[7] == "sent" and now > dt.datetime.fromisoformat(r[6])]
    for rid, bid, name, ch, tgt, sent, dl, st, note in late:
        print(f"⏰ {name} : sans réponse depuis le {sent[:10]}")
        subject = "RELANCE – demande d'effacement du " + sent[:10] + " (art. 12.3 RGPD)"
        body = (f"Madame, Monsieur,\n\nMa demande d'effacement du {sent[:10]} est restée sans réponse alors que le délai d'un mois "
                f"(art. 12.3 RGPD) est dépassé. Je vous mets en demeure d'y donner suite sous 8 jours, faute de quoi je saisirai la CNIL.\n\n"
                f"{p['first_name']} {p['last_name']}")
        if a.send:
            mailer.send(mailer.smtp_conf(), tgt, subject, body, reply_to=(p["emails"] or [None])[0])
            db.set_status(rid, "reminded"); print("  relance envoyée")
        else:
            print("  (dry-run) relance prête ; --send pour l'envoyer")
    if not late:
        print("Aucune demande en retard.")
    else:
        print("\nPlainte CNIL (en ligne, gratuite) : https://www.cnil.fr/fr/plaintes — joignez vos emails d'envoi (voir `status`).")


def cmd_run(a):
    from .engine import pipeline, report
    p = prof.load()
    stats = pipeline.run(p, hours=a.hours, auto=a.auto, send=a.send, aggressive=a.aggressive)
    print("\nBilan :", json.dumps(stats, ensure_ascii=False))
    print(report.build(a.report)[:3000] if not a.report else f"Rapport : {a.report}")


def cmd_review(a):
    from .engine import store
    c = store.conn()
    if a.approve:
        for d in a.approve:
            c.execute("UPDATE exposures SET status='confirmed',category='broker' WHERE domain=? AND status='review'", (d,))
        print("Approuvé : relancez `run --auto` pour envoyer.")
    elif a.protect:
        for d in a.protect:
            c.execute("INSERT OR REPLACE INTO allow VALUES(?,?)", (d, "manuel")); c.execute("UPDATE exposures SET status='protected',category='protected' WHERE domain=?", (d,))
        print("Protégé.")
    else:
        for r in c.execute("SELECT domain,category,matched,url FROM exposures WHERE status='review' ORDER BY domain"):
            print(f"{r['domain']:30} {r['category']:14} {r['matched']:24} {r['url']}")
        print("\n--approve <domaine>… (envoyer une demande) | --protect <domaine>… (site légitime, ne jamais toucher)")
    c.commit()


def cmd_protect_import(a):
    from .engine import policy, store
    doms = policy.import_accounts(a.csv); c = store.conn()
    for d in doms: c.execute("INSERT OR REPLACE INTO allow VALUES(?,?)", (d, "compte existant"))
    c.commit(); print(f"{len(doms)} domaines protégés (vos comptes existants ne recevront jamais de demande).")


def cmd_registry_import(a):
    from .engine import registry
    print(registry.import_csv(a.csv), "courtiers importés.")


def cmd_cycle(a):
    """Cycle complet reprenable (pour une planification mensuelle) : lit les copies locales de pg/protections et pg/approvals
    (~/.privacy-guard/protections.json, approvals.json, synchronisées avant l'appel), recherche, relances, re-contrôle, envois AUTORISÉS
    (sinon brouillons), puis écrit targets.json et le rapport. Les publications pg/targets, pg/report, pg/progress se font depuis ces fichiers."""
    import json
    from .engine import pipeline, policy, report
    from .engine import outbox
    from .profile import HOME
    try: outbox.apply_sent(json.loads((HOME / "sent.json").read_text(encoding="utf-8")))   # copie locale de pg/sent
    except FileNotFoundError: pass
    ap = policy.approvals()
    live = bool(ap.get("final") is True and ap.get("method") == "engine" and (ap.get("auto") or ap.get("domains")))
    stats = pipeline.run(prof.load(), hours=a.hours, auto=live, send=live)
    stats.update(pipeline.preventive_reminders(__import__("privacy_guard.engine.store", fromlist=["conn"]).conn(), prof.load(), bool(ap.get("preventive") and live)))
    stats.update(pipeline.preventive(__import__("privacy_guard.engine.store", fromlist=["conn"]).conn(), prof.load(), bool(ap.get("preventive") and live)))
    t = report.targets()
    open(a.out_dir.rstrip("/") + "/targets.json", "w", encoding="utf-8").write(json.dumps(t, ensure_ascii=False))
    open(a.out_dir.rstrip("/") + "/outbox.json", "w", encoding="utf-8").write(json.dumps(outbox.document(), ensure_ascii=False))   # → pg/outbox
    report.build(a.out_dir.rstrip("/") + "/REPORT.md")
    print("Bilan :", json.dumps(stats, ensure_ascii=False), f"| {len(t['items'])} courtier(s) dans targets.json")


def cmd_targets(a):
    import json
    from .engine import report
    t = report.targets()
    open(a.out, "w", encoding="utf-8").write(json.dumps(t, ensure_ascii=False))
    print(f"{len(t['items'])} courtier(s) → {a.out}")


def cmd_report(a):
    from .engine import report
    print(report.build(a.out))


def cmd_mark(a):
    db.set_status(a.id, a.status)


def cmd_password(a):
    n = hibp.pwned_count(getpass.getpass("Mot de passe à tester (non affiché) : "))
    print(f"⚠️ Trouvé {n} fois dans des fuites : changez-le." if n else "✅ Absent des fuites connues.")


def main():
    for st in (sys.stdout, sys.stderr):
        try: st.reconfigure(encoding="utf-8")
        except Exception: pass
    ap = argparse.ArgumentParser("privacy-guard", description="Veille de fuites + demandes RGPD automatiques")
    s = ap.add_subparsers(dest="c", required=True)
    s.add_parser("init").set_defaults(f=cmd_init)
    x = s.add_parser("scan"); x.add_argument("--probe", action="store_true", help="interroge les moteurs de recherche des courtiers"); x.set_defaults(f=cmd_scan)
    x = s.add_parser("brokers"); x.add_argument("--verify", action="store_true"); x.set_defaults(f=cmd_brokers)
    x = s.add_parser("request", help="envoie les demandes d'effacement (dry-run par défaut)")
    x.add_argument("--send", dest="dry_run", action="store_false"); x.set_defaults(dry_run=True)
    x.add_argument("--only", nargs="+", choices=list(by_id)); x.add_argument("--lang", choices=["fr", "en", "ccpa"])
    x.add_argument("--force", action="store_true"); x.set_defaults(f=cmd_request)
    s.add_parser("discover", help="trouve automatiquement les vrais contacts DPO").set_defaults(f=cmd_discover)
    x = s.add_parser("forms", help="pré-remplit les formulaires web d'opt-out (Playwright)"); x.add_argument("--only", nargs="+"); x.add_argument("--show", action="store_true"); x.set_defaults(f=cmd_forms)
    x = s.add_parser("calls", help="guide anti-démarchage + analyse du journal d'appels CSV"); x.add_argument("csv", nargs="?"); x.set_defaults(f=cmd_calls)
    x = s.add_parser("company-request"); x.add_argument("to"); x.add_argument("--number", required=True); x.add_argument("--date", default=str(dt.date.today())); x.add_argument("--send", action="store_true"); x.set_defaults(f=cmd_company)
    x = s.add_parser("followup"); x.add_argument("--send", action="store_true"); x.set_defaults(f=cmd_followup)
    x = s.add_parser("serve", help="lance la web app locale"); x.add_argument("--port", type=int, default=8765); x.add_argument("--no-browser", action="store_true")
    x.set_defaults(f=lambda a: __import__("privacy_guard.server", fromlist=["serve"]).serve(a.port, not a.no_browser))
    x = s.add_parser("run", help="moteur complet : recherche web (heures) → filtre → demandes → re-contrôle")
    x.add_argument("--hours", type=float, default=5.0); x.add_argument("--auto", action="store_true", help="génère les demandes aux courtiers confirmés")
    x.add_argument("--send", action="store_true", help="envoi SMTP réel (sinon dossier outbox/ à relire)"); x.add_argument("--aggressive", action="store_true")
    x.add_argument("--report", default=None); x.set_defaults(f=cmd_run)
    x = s.add_parser("review"); x.add_argument("--approve", nargs="+"); x.add_argument("--protect", nargs="+"); x.set_defaults(f=cmd_review)
    x = s.add_parser("protect-import", help="CSV d'export de gestionnaire de mots de passe → protège tous vos comptes"); x.add_argument("csv"); x.set_defaults(f=cmd_protect_import)
    x = s.add_parser("registry-import", help="importe un CSV de registre de courtiers (ex. CalPrivacy)"); x.add_argument("csv"); x.set_defaults(f=cmd_registry_import)
    x = s.add_parser("cycle"); x.add_argument("--hours", type=float, default=5); x.add_argument("--out-dir", default="."); x.set_defaults(f=cmd_cycle)
    x = s.add_parser("targets"); x.add_argument("--out", required=True); x.set_defaults(f=cmd_targets)
    x = s.add_parser("report"); x.add_argument("--out"); x.set_defaults(f=cmd_report)
    s.add_parser("status").set_defaults(f=cmd_status)
    x = s.add_parser("mark"); x.add_argument("id", type=int); x.add_argument("status", choices=["sent", "done", "refused", "todo"]); x.set_defaults(f=cmd_mark)
    s.add_parser("password").set_defaults(f=cmd_password)
    a = ap.parse_args(); a.f(a)


if __name__ == "__main__":
    main()
