"""Transports des demandes : outbox (brouillons .eml), smtp, brevo (API HTTPS), graph (Microsoft Graph).
AUCUNE clé n'est lue dans un fichier du dépôt : variables d'environnement, ou credential injecté par le proxy du conteneur (PG_CRED_PROXY=1).
Sans transport configuré, tout est ramené à un brouillon : jamais d'erreur ni d'envoi involontaire."""
import json, os, re, urllib.request
from email.message import EmailMessage
from pathlib import Path
from .. import mailer
from ..profile import HOME

last_id = ""   # identifiant du dernier message envoyé (journal)


def transport():
    return os.environ.get("PG_TRANSPORT", "outbox").lower()


def _key(name):
    return os.environ.get(name) or ("proxy" if os.environ.get("PG_CRED_PROXY") else "")


def configured(t=None):
    t = t or transport()
    if t == "smtp": return all(os.environ.get("PG_SMTP_" + k) for k in ("HOST", "USER", "PASS"))
    if t == "brevo": return bool(_key("BREVO_API_KEY") and os.environ.get("PG_FROM"))
    if t == "graph": return bool(_key("GRAPH_TOKEN"))
    return False


def _post(url, headers, payload):
    req = urllib.request.Request(url, json.dumps(payload).encode(), {"content-type": "application/json", "user-agent": "privacy-guard-personal-tool", **headers})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode(errors="ignore")


def _send_brevo(to, subject, body, reply_to):
    frm = os.environ["PG_FROM"]
    _, b = _post("https://api.brevo.com/v3/smtp/email", {"api-key": _key("BREVO_API_KEY")},
                 {"sender": {"email": frm}, "to": [{"email": to}], "replyTo": {"email": reply_to or frm}, "subject": subject, "textContent": body})
    return json.loads(b or "{}").get("messageId", "")


def _send_graph(to, subject, body, reply_to):
    msg = {"subject": subject, "body": {"contentType": "Text", "content": body}, "toRecipients": [{"emailAddress": {"address": to}}]}
    if reply_to: msg["replyTo"] = [{"emailAddress": {"address": reply_to}}]
    _post("https://graph.microsoft.com/v1.0/me/sendMail", {"Authorization": "Bearer " + _key("GRAPH_TOKEN")}, {"message": msg, "saveToSentItems": True})
    return "graph-sent"


def deliver(to, subject, body, reply_to, send):
    """Retourne le mode utilisé : 'outbox' (brouillon) ou le nom du transport. send=False ou transport non configuré → brouillon."""
    global last_id
    last_id = ""
    t = transport()
    if send and configured(t):
        if t == "smtp": mailer.send(mailer.smtp_conf(), to, subject, body, reply_to=reply_to); last_id = "smtp"
        elif t == "brevo": last_id = _send_brevo(to, subject, body, reply_to)
        elif t == "graph": last_id = _send_graph(to, subject, body, reply_to)
        return t
    out = Path(os.environ.get("PG_OUTBOX", HOME / "outbox")); out.mkdir(parents=True, exist_ok=True)
    m = EmailMessage(); m["To"], m["Subject"] = to, subject
    if reply_to: m["Reply-To"] = reply_to
    m.set_content(body)
    (out / (re.sub(r"[^a-z0-9.@-]+", "_", to.lower()) + ".eml")).write_bytes(bytes(m))
    return "outbox"
