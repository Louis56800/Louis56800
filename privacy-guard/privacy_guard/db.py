import sqlite3, datetime as dt
from .profile import DB, ensure_home

SCHEMA = """CREATE TABLE IF NOT EXISTS requests(
 id INTEGER PRIMARY KEY, broker_id TEXT, broker_name TEXT, channel TEXT, target TEXT,
 sent_at TEXT, deadline TEXT, status TEXT, note TEXT)"""


def conn():
    ensure_home()
    c = sqlite3.connect(DB)
    c.execute(SCHEMA)
    return c


def add(broker, channel, target, status="sent", note=""):
    now = dt.datetime.now(dt.timezone.utc)
    with conn() as c:
        c.execute("INSERT INTO requests(broker_id,broker_name,channel,target,sent_at,deadline,status,note) VALUES(?,?,?,?,?,?,?,?)",
                  (broker["id"], broker["name"], channel, target, now.isoformat(timespec="seconds"),
                   (now + dt.timedelta(days=30)).isoformat(timespec="seconds"), status, note))


def all_rows():
    with conn() as c:
        return c.execute("SELECT id,broker_id,broker_name,channel,target,sent_at,deadline,status,note FROM requests ORDER BY id").fetchall()


def set_status(rid, status):
    with conn() as c:
        c.execute("UPDATE requests SET status=? WHERE id=?", (status, rid))


def last_sent(broker_id):
    with conn() as c:
        r = c.execute("SELECT sent_at FROM requests WHERE broker_id=? AND channel='email' AND status!='failed' ORDER BY id DESC LIMIT 1", (broker_id,)).fetchone()
    return r[0] if r else None
