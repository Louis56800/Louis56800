import datetime as dt, sqlite3
from ..profile import HOME, ensure_home

SCHEMA = """
CREATE TABLE IF NOT EXISTS queries(q TEXT PRIMARY KEY, provider TEXT, done_at TEXT, n INT, error TEXT);
CREATE TABLE IF NOT EXISTS exposures(id INTEGER PRIMARY KEY, url TEXT UNIQUE, domain TEXT, category TEXT, title TEXT, matched TEXT,
  score INT, status TEXT, contact TEXT, first_seen TEXT, last_seen TEXT, requested_at TEXT, next_check TEXT, attempts INT DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS allow(domain TEXT PRIMARY KEY, why TEXT);
CREATE TABLE IF NOT EXISTS provider_health(provider TEXT PRIMARY KEY, ok INT DEFAULT 0, fail INT DEFAULT 0, last_error TEXT);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, domain TEXT, broker TEXT, to_addr TEXT, sent_at TEXT, mode TEXT, n_urls INT, status TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, domain TEXT, to_addr TEXT, subject TEXT, body TEXT, kind TEXT, ids TEXT, created TEXT, state TEXT DEFAULT 'pending', error TEXT);
CREATE TABLE IF NOT EXISTS blind(domain TEXT PRIMARY KEY, n INT DEFAULT 0, reason TEXT);
"""


def now():
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def iso(d):
    return d.isoformat()


def conn(path=None):
    ensure_home()
    c = sqlite3.connect(path or HOME / "engine.db")
    c.row_factory = sqlite3.Row
    c.executescript(SCHEMA)
    return c
