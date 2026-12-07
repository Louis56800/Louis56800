"""Profil d'identité stocké localement (jamais envoyé ailleurs qu'aux destinataires des demandes)."""
import json, os
from pathlib import Path

HOME = Path(os.environ.get("PG_HOME", Path.home() / ".privacy-guard"))
PROFILE = HOME / "profile.json"
DB = HOME / "requests.db"
REPORTS = HOME / "reports"


def ensure_home():
    HOME.mkdir(parents=True, exist_ok=True, mode=0o700)
    REPORTS.mkdir(exist_ok=True, mode=0o700)


def load():
    if not PROFILE.exists():
        raise SystemExit("Aucun profil. Lancez d'abord : privacy-guard init")
    return json.loads(PROFILE.read_text(encoding="utf-8"))


def save(p):
    ensure_home()
    PROFILE.write_text(json.dumps(p, indent=2, ensure_ascii=False), encoding="utf-8")
    PROFILE.chmod(0o600)
