import os, smtplib, socket
from email.message import EmailMessage


def smtp_conf():
    c = {k: os.environ.get("PG_SMTP_" + k) for k in ("HOST", "PORT", "USER", "PASS", "FROM")}
    if not (c["HOST"] and c["USER"] and c["PASS"]):
        raise SystemExit("Configurez PG_SMTP_HOST, PG_SMTP_PORT (587), PG_SMTP_USER, PG_SMTP_PASS (et PG_SMTP_FROM). "
                         "Pour Gmail : mot de passe d'application.")
    c["PORT"] = int(c["PORT"] or 587)
    c["FROM"] = c["FROM"] or c["USER"]
    return c


def has_mx(domain):
    """True/False via DNS-over-HTTPS ; si le réseau est indisponible on ne bloque pas (None => True)."""
    from .netfree import mx_records
    r = mx_records(domain)
    return True if r is None else bool(r)


def send(conf, to, subject, body, reply_to=None):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = conf["FROM"], to, subject
    if reply_to:
        m["Reply-To"] = reply_to
    m.set_content(body)
    with smtplib.SMTP(conf["HOST"], conf["PORT"], timeout=30) as s:
        s.starttls()
        s.login(conf["USER"], conf["PASS"])
        s.send_message(m)
