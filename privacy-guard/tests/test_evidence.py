"""Preuve par extrait + angles morts (aucun réseau : providers et vérification simulés)."""
import os, sys, tempfile
from pathlib import Path
os.environ.update(PG_HOME=tempfile.mkdtemp(), PG_OUTBOX=tempfile.mkdtemp(), PG_RATE="0")
sys.path.insert(0, str(Path(__file__).parent.parent))
from privacy_guard.engine import pipeline, store, verify

P = dict(first_name="Jean", last_name="Dupont", city="Paris", emails=["jean.dupont@example.org"], phones=["06 12 34 56 78"], addresses=[], aliases=[])
class Fake:
    name = "fake"
    def search(self, q, page=1):
        return [{"url": "https://blocked.example/a", "title": "x", "snippet": "Jean Dupont Paris tél 06 12 34 56 78"},
                {"url": "https://blocked.example/b", "title": "y", "snippet": "rien"},
                {"url": "https://other.example/c", "title": "z", "snippet": "rien"}]
calls = []
def fake_fetch(url, profile): calls.append(url); raise RuntimeError("HTTP Error 403: Forbidden")
def fake_browser(url, profile): calls.append("B:" + url); raise verify.Blind("défi anti-bot")
verify.fetch_and_score, verify.fetch_browser = fake_fetch, fake_browser
pipeline.planner.build = lambda profile, reg: ['"x"']
pipeline.run(P, hours=0.1, auto=False, send=False, rate=0, provs=[Fake()], log=lambda m: None)
c = store.conn()
ex = {r["url"]: r for r in c.execute("SELECT * FROM exposures")}
r = [("snippet → confirmée (extrait)", ex["https://blocked.example/a"]["status"] in ("confirmed", "review") and ex["https://blocked.example/a"]["note"] == "evidence=snippet"),
     ("page illisible sans preuve → unverified", ex["https://blocked.example/b"]["status"] == "unverified"),
     ("domaine marqué angle mort", c.execute("SELECT 1 FROM blind WHERE domain='blocked.example'").fetchone() is not None),
     ("une seule tentative navigateur par domaine", calls.count("B:https://blocked.example/a") == 1 and not any(x.endswith("/b") for x in calls))]
for n, ok in r: print(("PASS " if ok else "FAIL ") + n)
print("ALL PASS" if all(ok for _, ok in r) else "SOME FAILED"); sys.exit(0 if all(ok for _, ok in r) else 1)
