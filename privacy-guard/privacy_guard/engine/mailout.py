"""Transport des demandes : fichier (.eml, relecture) ou SMTP réel."""
import os, re
from email.message import EmailMessage
from pathlib import Path
from .. import mailer
from ..profile import HOME


def deliver(to, subject, body, reply_to, send):
    if send:
        mailer.send(mailer.smtp_conf(), to, subject, body, reply_to=reply_to)
        return "smtp"
    out = Path(os.environ.get("PG_OUTBOX", HOME / "outbox")); out.mkdir(parents=True, exist_ok=True)
    m = EmailMessage(); m["To"], m["Subject"] = to, subject
    if reply_to: m["Reply-To"] = reply_to
    m.set_content(body)
    (out / (re.sub(r"[^a-z0-9.@-]+", "_", to.lower()) + ".eml")).write_bytes(bytes(m))
    return "outbox"
