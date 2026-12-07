"""File d'envoi : le moteur n'envoie JAMAIS lui-même. Il place dans `outbox` (base locale) les courriers qui passent policy.may_send ;
la session parente (connecteur Microsoft 365 de l'utilisateur) les lit dans pg/outbox, les envoie et répond via pg/sent."""
import datetime as dt, hashlib, json
from . import store


def queue(c, domain, to, subject, body, kind, exposure_ids):
    """Ajoute un courrier en attente (dédoublonné : un seul 'pending' par domaine et type). Retourne l'id ou None."""
    if c.execute("SELECT 1 FROM outbox WHERE domain=? AND kind=? AND state='pending'", (domain, kind)).fetchone():
        return None
    ts = store.iso(store.now())
    oid = hashlib.sha1(f"{domain}|{kind}|{ts}|{to}".encode()).hexdigest()[:16]
    c.execute("INSERT INTO outbox(id,domain,to_addr,subject,body,kind,ids,created) VALUES(?,?,?,?,?,?,?,?)",
              (oid, domain, to, subject, body, kind, json.dumps(exposure_ids), ts))
    return oid


def document(c=None):
    """Doc pg/outbox : UNIQUEMENT les courriers en attente (déjà filtrés par may_send à leur création, re-filtrés ici)."""
    from . import policy, registry
    c = c or store.conn(); reg = registry.load()
    items = []
    for r in c.execute("SELECT * FROM outbox WHERE state='pending' ORDER BY created"):
        b = registry.find(r["domain"], reg, preventive=r["kind"].startswith("preventive"))
        if not policy.may_send(r["domain"], b, r["to_addr"], "preventive" if r["kind"].startswith("preventive") else "request"):   # approbation retirée / domaine devenu protégé depuis : on retient
            continue
        items.append(dict(id=r["id"], domain=r["domain"], to=r["to_addr"], subject=r["subject"], body=r["body"],
                          kind="reminder" if r["kind"] == "preventive_reminder" else ("request" if r["kind"] == "preventive" else r["kind"])))
    return {"updated": store.iso(store.now()), "items": items}


def apply_sent(sent, c=None):
    """sent = contenu du doc pg/sent [{id, sentAt, status:'sent'|'failed', error}]. Met à jour l'état local ; retourne le nb de lignes traitées."""
    c = c or store.conn(); n = 0
    for s in sent or []:
        r = c.execute("SELECT * FROM outbox WHERE id=? AND state='pending'", (s.get("id"),)).fetchone()
        if not r: continue
        ids = json.loads(r["ids"] or "[]"); ts = s.get("sentAt") or store.iso(store.now())
        if s.get("status") == "sent":
            nxt = store.iso(store.now() + dt.timedelta(days=30))
            c.execute("UPDATE outbox SET state='sent' WHERE id=?", (r["id"],))
            c.execute("INSERT INTO requests(domain,broker,to_addr,sent_at,mode,n_urls,status,note) VALUES(?,?,?,?,?,?,?,?)",
                      (r["domain"], r["domain"], r["to_addr"], ts, "m365", len(ids), "sent", r["id"]))
            for i in ids:
                c.execute("UPDATE exposures SET status=?,contact=?,requested_at=?,next_check=?,attempts=attempts+1 WHERE id=?",
                          ("requested" if r["kind"] == "request" else "persistent", r["to_addr"], ts, nxt, i))
        else:
            c.execute("UPDATE outbox SET state='failed',error=? WHERE id=?", ((s.get("error") or "")[:200], r["id"]))
            if r["kind"] == "request":
                for i in ids: c.execute("UPDATE exposures SET status='review' WHERE id=? AND status='queued'", (i,))
        n += 1
    c.commit()
    return n
