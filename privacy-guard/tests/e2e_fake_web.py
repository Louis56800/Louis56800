"""Test de bout en bout contre un faux web local (aucun accès internet requis)."""
import json, os, sys, tempfile, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

tmp = Path(tempfile.mkdtemp())
os.environ.update(PG_HOME=str(tmp / "home"), PG_OUTBOX=str(tmp / "outbox"), PG_RATE="0")
sys.path.insert(0, str(Path(__file__).parent.parent))
REMOVED = {"v": False}
PORT = 18765
ME = "<p>Jean Dupont - Paris - 06 12 34 56 78 - jean.dupont@example.org</p>"


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); host = self.headers["host"].split(":")[0]
        if u.path.startswith("/ddg"):
            q = urllib.parse.parse_qs(u.query).get("q", [""])[0]
            hits = []
            if "Dupont" in q or "06 12" in q:
                hits = [f"http://localhost:{PORT}/p/jean-dupont", f"http://127.0.0.1:{PORT}/profile", f"http://localhost:{PORT}/other",
                        f"http://127.0.0.3:{PORT}/qui-m-appelle/0612345678", f"http://127.0.0.2:{PORT}/blog"]
            body = "".join(f'<a class="result__a" href="//duckduckgo.com/l/?uddg={urllib.parse.quote(h, safe="")}&rut=x">Titre</a>' for h in hits)
        elif u.path == "/p/jean-dupont":
            if REMOVED["v"]: self.send_response(404); self.end_headers(); return
            body = ME
        elif u.path in ("/profile", "/blog", "/qui-m-appelle/0612345678"): body = ME
        else: body = "<p>Jean Martin - Lyon</p>"
        self.send_response(200); self.send_header("content-type", "text/html"); self.end_headers(); self.wfile.write(body.encode())


srv = ThreadingHTTPServer(("0.0.0.0", PORT), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
(tmp / "reg.json").write_text(json.dumps([{"id": "fake", "name": "FakeBroker", "email": "dpo@fakebroker.test", "search_url": f"http://localhost:{PORT}/p/x"}]))
os.environ.update(PG_EXTRA_REGISTRY=str(tmp / "reg.json"), PG_DDG_URL=f"http://localhost:{PORT}/ddg/")
os.environ["NO_PROXY"] = "*"; os.environ.pop("HTTP_PROXY", None); os.environ.pop("http_proxy", None)

from privacy_guard.engine import pipeline, store, report, providers
P = dict(first_name="Jean", last_name="Dupont", city="Paris", emails=["jean.dupont@example.org"], phones=["06 12 34 56 78"], addresses=[], aliases=[])
c = store.conn(); c.execute("INSERT INTO allow VALUES('127.0.0.1','test')"); c.commit()
from privacy_guard import mailer
mailer.has_mx = lambda d: True  # le faux courtier n'a pas de MX réel
provs = [providers.DuckDuckGo()]
s1 = pipeline.run(P, hours=0.1, auto=True, send=False, rate=0, provs=provs, log=lambda m: None)
st = {r["domain"]: (r["status"], r["category"]) for r in c.execute("SELECT * FROM exposures")}
print(s1); print(st)
ok = lambda cond, msg: (print(("PASS " if cond else "FAIL ") + msg), cond)[1]
res = [
 ok(st["localhost"][0] in ("drafted", "rejected") and any(r["status"] == "drafted" for r in c.execute("SELECT * FROM exposures WHERE domain='localhost'")), "courtier confirmé → demande générée"),
 ok(st["127.0.0.1"][0] == "protected", "site légitime protégé, jamais touché"),
 ok(any(r["status"] == "rejected" for r in c.execute("SELECT * FROM exposures WHERE url LIKE '%/other'")), "faux positif écarté (autre personne)"),
 ok(st["127.0.0.3"][0] == "review", "annuaire inversé → validation humaine requise"),
 ok(st["127.0.0.2"][0] == "review", "site inconnu → validation humaine requise"),
 ok([p.name for p in (tmp / "outbox").iterdir()] == ["dpo_fakebroker.test.eml".replace("_", "_")] or len(list((tmp / "outbox").iterdir())) == 1, "un seul email généré (courtier uniquement)"),
]
eml = next((tmp / "outbox").iterdir()).read_text()
res.append(ok("/p/jean-dupont" in eml and "Jean Dupont" in eml, "email contient les URLs et l'identité"))
s2 = pipeline.run(P, hours=0.1, auto=True, send=False, rate=0, provs=provs, log=lambda m: None)
res.append(ok(s2.get("requetes_ok", 0) == 0, "reprise : aucune requête refaite"))
c.execute("UPDATE exposures SET status='requested', attempts=1, next_check='2000-01-01T00:00:00+00:00' WHERE status='drafted'"); c.commit()  # simule une demande réellement envoyée
s3 = pipeline.run(P, hours=0.1, auto=True, send=False, rate=0, provs=provs, log=lambda m: None)
res.append(ok(s3.get("relances", 0) == 1, "page toujours en ligne → relance (mise en demeure)"))
REMOVED["v"] = True
c.execute("UPDATE exposures SET next_check='2000-01-01T00:00:00+00:00' WHERE status='persistent'"); c.commit()
s4 = pipeline.run(P, hours=0.1, auto=True, send=False, rate=0, provs=provs, log=lambda m: None)
res.append(ok(s4.get("supprimees_verifiees", 0) == 1, "page disparue → suppression VÉRIFIÉE"))
txt = report.build(str(tmp / "REPORT.md")); print(txt[:1500])
print("ALL PASS" if all(res) else "SOME FAILED"); sys.exit(0 if all(res) else 1)
