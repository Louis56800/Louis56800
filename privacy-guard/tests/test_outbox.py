"""File d'envoi : rien ne sort sans may_send ; pg/sent met à jour les statuts."""
import json, os, sys, tempfile
from pathlib import Path
os.environ["PG_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).parent.parent))
from privacy_guard.engine import outbox, store
from privacy_guard.profile import HOME
c = store.conn()
c.execute("INSERT INTO exposures(id,url,domain,category,status,score) VALUES(1,'http://kaspr.io/x','kaspr.io','lead_gen','queued',3)")
oid = outbox.queue(c, "kaspr.io", "privacy@kaspr.io", "S", "B", "request", [1]); c.commit()
r = [("pas de doublon pending", outbox.queue(c, "kaspr.io", "privacy@kaspr.io", "S", "B", "request", [1]) is None),
     ("sans approbation : doc vide", outbox.document(c)["items"] == [])]
(HOME / "approvals.json").write_text(json.dumps({"final": True, "method": "engine", "auto": True}))
r.append(("auto + contact vérifié : publié", [i["domain"] for i in outbox.document(c)["items"]] == ["kaspr.io"]))
(HOME / "approvals.json").write_text(json.dumps({"final": False, "method": "engine", "auto": True}))
r.append(("approbation retirée : retenu", outbox.document(c)["items"] == []))
outbox.apply_sent([{"id": oid, "sentAt": "2026-12-07T16:00:00+00:00", "status": "sent"}], c)
r.append(("sent → requested", c.execute("SELECT status FROM exposures").fetchone()[0] == "requested"))
(HOME / "approvals.json").write_text(json.dumps({"final": True, "method": "engine", "auto": True}))
r.append(("jamais republié après envoi", outbox.document(c)["items"] == []))
for n, ok in r: print(("PASS " if ok else "FAIL ") + n)
print("ALL PASS" if all(ok for _, ok in r) else "SOME FAILED"); sys.exit(0 if all(ok for _, ok in r) else 1)
