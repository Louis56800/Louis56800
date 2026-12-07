"""Web app locale (127.0.0.1 uniquement, jeton aléatoire). Stdlib seule : gratuit, aucune installation."""
import datetime as dt, json, os, secrets, sqlite3, threading, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from . import mailer, netfree, profile as prof, scanner, templates

TOKEN = secrets.token_urlsafe(16)
DEMO = bool(os.environ.get("PG_DEMO"))
ACTIONABLE = {"broker", "people_search", "unknown", "leak_paste"}   # jamais : protected, breach, infostealer
SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, started TEXT, finished TEXT, state TEXT);
CREATE TABLE IF NOT EXISTS srclog(run_id INT, source TEXT, status TEXT, n INT, error TEXT);
CREATE TABLE IF NOT EXISTS findings(id INTEGER PRIMARY KEY, key TEXT UNIQUE, run_id INT, kind TEXT, category TEXT, domain TEXT,
  url TEXT, target TEXT, detail TEXT, status TEXT DEFAULT 'new', contact TEXT, note TEXT, first_seen TEXT, acted_at TEXT);
CREATE TABLE IF NOT EXISTS allow(domain TEXT PRIMARY KEY);
"""
lock = threading.Lock()
scan_state = {"running": False}


def db():
    prof.ensure_home()
    c = sqlite3.connect(prof.HOME / "webapp.db", check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.executescript(SCHEMA)
    return c


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def allowlist():
    with db() as c:
        return [r["domain"] for r in c.execute("SELECT domain FROM allow")]


def do_scan():
    scan_state.update(running=True)
    c = db()
    rid = c.execute("INSERT INTO runs(started,state) VALUES(?,?)", (now(), "running")).lastrowid
    c.commit()
    try:
        p = prof.load(); allow = allowlist()
        found, log = scanner.run_all(p, allow, DEMO)
        for n, st, k, err in log:
            c.execute("INSERT INTO srclog VALUES(?,?,?,?,?)", (rid, n, st, k, err))
        for f in found:
            cat = "protected" if scanner.is_protected(f["domain"], allow) and f["kind"] == "web" else f["category"]
            key = f"{f['kind']}|{f['domain']}|{f['target']}|{f['url']}"
            c.execute("INSERT OR IGNORE INTO findings(key,run_id,kind,category,domain,url,target,detail,first_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)",
                      (key, rid, f["kind"], cat, f["domain"], f["url"], f["target"], f["detail"], now(), "protected" if cat == "protected" else "new"))
        c.execute("UPDATE runs SET finished=?,state='done' WHERE id=?", (now(), rid))
    except BaseException as e:
        c.execute("INSERT INTO srclog VALUES(?,?,?,?,?)", (rid, "moteur", "echec", 0, str(e)[:150]))
        c.execute("UPDATE runs SET finished=?,state='failed' WHERE id=?", (now(), rid))
    c.commit(); scan_state.update(running=False)


def act(fid, send):
    c = db()
    f = c.execute("SELECT * FROM findings WHERE id=?", (fid,)).fetchone()
    if not f:
        return {"error": "introuvable"}
    # Garde-fou serveur : jamais d'action sur un site légitime/protégé, ni sur une fuite (la source est une victime).
    if f["category"] not in ACTIONABLE or scanner.is_protected(f["domain"], allowlist()):
        return {"error": "Cible protégée ou non supprimable (fuite) : aucune demande envoyée."}
    p = prof.load()
    lang = "en" if not f["domain"].endswith((".fr", ".eu")) else "fr"
    subject, body = templates.render(p, lang)
    if f["category"] == "leak_paste":
        body = ("Abuse / takedown: this page publishes my personal data without consent (GDPR Art. 17, DSA Art. 16). "
                f"URL: {f['url']}\nPlease remove it.\n\n" + body)
    contact = f["contact"]
    if not contact:
        try:
            emails, forms = netfree.discover_contacts(f["domain"])
        except Exception:
            emails, forms = [], []
        contact = (emails or [None])[0]
        c.execute("UPDATE findings SET contact=?, note=? WHERE id=?", (contact, (forms or [""])[0], fid))
    if not contact:
        c.execute("UPDATE findings SET status='no_contact',acted_at=? WHERE id=?", (now(), fid)); c.commit()
        return {"status": "no_contact", "msg": "Aucun email DPO trouvé : utilisez le formulaire du site.", "subject": subject, "body": body}
    try:
        conf = mailer.smtp_conf() if send else None
    except SystemExit as e:
        conf = None; send = False
    if send and conf:
        try:
            mailer.send(conf, contact, subject, body, reply_to=(p["emails"] or [None])[0])
            st = "sent"
        except Exception as e:
            st = "failed"; c.execute("UPDATE findings SET note=? WHERE id=?", (str(e)[:150], fid))
    else:
        st = "draft"
    c.execute("UPDATE findings SET status=?,acted_at=? WHERE id=?", (st, now(), fid)); c.commit()
    return {"status": st, "to": contact, "subject": subject, "body": body}


def report():
    c = db()
    q = lambda s, *a: c.execute(s, a).fetchall()
    fs = [dict(r) for r in q("SELECT * FROM findings ORDER BY id DESC")]
    cats, sts = {}, {}
    for f in fs:
        cats[f["category"]] = cats.get(f["category"], 0) + 1
        sts[f["status"]] = sts.get(f["status"], 0) + 1
    run = q("SELECT * FROM runs ORDER BY id DESC LIMIT 1")
    srcs = [dict(r) for r in q("SELECT * FROM srclog WHERE run_id=?", run[0]["id"])] if run else []
    overdue = [f["id"] for f in fs if f["status"] == "sent" and f["acted_at"] and
               dt.datetime.fromisoformat(f["acted_at"]) + dt.timedelta(days=30) < dt.datetime.now(dt.timezone.utc)]
    return {"findings": fs, "cats": cats, "status": sts, "run": dict(run[0]) if run else None, "sources": srcs,
            "overdue": overdue, "scanning": scan_state["running"], "allow": allowlist(), "demo": DEMO,
            "smtp": bool(os.environ.get("PG_SMTP_HOST")), "profile": prof.PROFILE.exists()}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def _send(self, code, obj, ctype="application/json"):
        b = obj if isinstance(obj, bytes) else json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header("content-type", ctype + "; charset=utf-8")
        self.send_header("x-content-type-options", "nosniff"); self.send_header("cache-control", "no-store")
        self.end_headers(); self.wfile.write(b)

    def _auth(self):
        return self.headers.get("x-token") == TOKEN and self.headers.get("host", "").split(":")[0] in ("127.0.0.1", "localhost")

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/":
            return self._send(200, (Path(__file__).parent / "ui.html").read_bytes(), "text/html")
        if not self._auth(): return self._send(403, {"error": "jeton invalide"})
        if u.path == "/api/report": return self._send(200, report())
        self._send(404, {"error": "?"})

    def do_POST(self):
        if not self._auth(): return self._send(403, {"error": "jeton invalide"})
        n = int(self.headers.get("content-length") or 0)
        d = json.loads(self.rfile.read(n) or b"{}")
        u = urlparse(self.path).path
        if u == "/api/profile":
            keys = ("first_name", "last_name", "city", "birthdate")
            p = {k: d.get(k, "") for k in keys}
            for k in ("emails", "phones", "addresses", "aliases"):
                p[k] = [x.strip() for x in d.get(k, []) if x.strip()]
            prof.save(p); return self._send(200, {"ok": 1})
        if u == "/api/profile/get":
            return self._send(200, json.loads(prof.PROFILE.read_text(encoding="utf-8")) if prof.PROFILE.exists() else {})
        if u == "/api/scan":
            if not scan_state["running"]:
                threading.Thread(target=do_scan, daemon=True).start()
            return self._send(200, {"started": 1})
        if u == "/api/act":
            return self._send(200, act(int(d["id"]), bool(d.get("send"))))
        if u == "/api/mark":
            c = db(); c.execute("UPDATE findings SET status=? WHERE id=?", (d["status"], int(d["id"]))); c.commit()
            return self._send(200, {"ok": 1})
        if u == "/api/allow":
            c = db()
            if d.get("remove"): c.execute("DELETE FROM allow WHERE domain=?", (d["domain"],))
            else: c.execute("INSERT OR IGNORE INTO allow VALUES(?)", (scanner.domain_of(d["domain"]),))
            c.execute("UPDATE findings SET status='protected',category='protected' WHERE domain=? AND status='new'", (scanner.domain_of(d["domain"]),)) if not d.get("remove") else None
            c.commit(); return self._send(200, {"ok": 1})
        self._send(404, {"error": "?"})


def serve(port=8765, open_browser=True):
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    url = f"http://127.0.0.1:{port}/?t={TOKEN}"
    print(f"privacy-guard : {url}\n(Ctrl+C pour quitter)" + ("  [MODE DÉMO]" if DEMO else ""))
    if open_browser:
        try: webbrowser.open(url)
        except Exception: pass
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
