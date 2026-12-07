"""Garde-fous d'envoi : may_send + verified_source (aucun réseau, MX simulé)."""
import json, os, sys, tempfile
from pathlib import Path
os.environ["PG_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).parent.parent))
from privacy_guard.engine import policy, registry
from privacy_guard.profile import HOME

yes = lambda d: True
imp = lambda email, web: {"email": email, "website": web, "source": "registre importé", "verified": False}
V = [
 ("importé, même domaine, MX ok", registry.verified_source(imp("privacy@acme.com", "https://www.acme.com"), yes), True),
 ("importé, sous-domaine du site", registry.verified_source(imp("dpo@mail.acme.com", "https://acme.com"), yes), True),
 ("importé, plusieurs sites listés", registry.verified_source(imp("legal@b.com", "a.com; b.com"), yes), True),
 ("importé, domaine différent", registry.verified_source(imp("privacy@other.com", "https://acme.com"), yes), False),
 ("importé, gmail", registry.verified_source(imp("acme@gmail.com", "https://acme.com"), yes), False),
 ("importé, MX invalide", registry.verified_source(imp("privacy@acme.com", "https://acme.com"), lambda d: False), False),
 ("prestataire connu", registry.verified_source(imp("acme@privacyportal.onetrust.com", "https://acme.com"), yes), False),  # sous-domaine inconnu → doute
 ("email deviné (non importé)", registry.verified_source({"email": "dpo@acme.com", "website": "acme.com", "verified": False}, yes), False),
 ("verified:true manuel", registry.verified_source({"email": "p@x.com", "verified": True}), True),
]
b = {"email": "privacy@kaspr.io", "verified": True}
def ap(a, *args):
    HOME.mkdir(parents=True, exist_ok=True); (HOME / "approvals.json").write_text(json.dumps(a)); return policy.may_send(*args)
E = {"final": True, "method": "engine"}
M = [
 ("sans approbation", ap({}, "kaspr.io", b, "privacy@kaspr.io"), False),
 ("auto + vérifié + bon contact", ap({**E, "auto": True}, "kaspr.io", b, "privacy@kaspr.io"), True),
 ("auto, autre email", ap({**E, "auto": True}, "kaspr.io", b, "x@kaspr.io"), False),
 ("auto, non vérifié", ap({**E, "auto": True}, "kaspr.io", {**b, "verified": False}, "privacy@kaspr.io"), False),
 ("non final", ap({"final": False, "method": "engine", "auto": True}, "kaspr.io", b, "privacy@kaspr.io"), False),
 ("method manual", ap({"final": True, "method": "manual", "auto": True}, "kaspr.io", b, "privacy@kaspr.io"), False),
 ("domaine protégé", ap({**E, "auto": True}, "google.com", b, "privacy@kaspr.io"), False),
 ("domaine approuvé explicitement", ap({**E, "domains": ["kaspr.io"]}, "kaspr.io", None, None), True),
]
bad = [n for n, got, exp in V + M if got is not exp]
for n, got, exp in V + M: print(("PASS " if got is exp else "FAIL ") + n)
print("ALL PASS" if not bad else "SOME FAILED"); sys.exit(1 if bad else 0)
