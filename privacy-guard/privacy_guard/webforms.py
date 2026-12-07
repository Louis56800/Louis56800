"""Remplissage automatique de formulaires d'opt-out avec Playwright (optionnel, gratuit).
S'arrête aux captchas / confirmations par email : ces étapes sont humaines par conception."""
import re, time
from pathlib import Path
from .profile import REPORTS, ensure_home

MAP = [(r"(first|pr[ée]nom)", "first_name"), (r"(last|surname|^nom|family)", "last_name"),
       (r"(e-?mail|courriel)", "email"), (r"(phone|t[ée]l)", "phone"), (r"(address|adresse)", "address"),
       (r"(city|ville)", "city")]
CAPTCHA = "iframe[src*='recaptcha'], iframe[src*='hcaptcha'], .g-recaptcha, .h-captcha, iframe[src*='turnstile']"


def fill_form(url, profile, headless=True):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return "playwright absent : pip install playwright && playwright install chromium"
    vals = {"first_name": profile["first_name"], "last_name": profile["last_name"],
            "email": (profile["emails"] or [""])[0], "phone": (profile["phones"] or [""])[0],
            "address": (profile["addresses"] or [""])[0], "city": profile.get("city", "")}
    ensure_home()
    shot = REPORTS / f"form-{re.sub(r'[^a-z0-9]+', '-', url.lower())[:50]}.png"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=headless)
        pg = b.new_page()
        try:
            pg.goto(url, timeout=30000)
            filled = 0
            for el in pg.query_selector_all("input:not([type=hidden]):not([type=checkbox]), textarea"):
                key = " ".join(filter(None, [el.get_attribute(a) for a in ("name", "id", "placeholder", "aria-label", "type")]))
                for rx, field in MAP:
                    if re.search(rx, key, re.I) and vals[field]:
                        el.fill(vals[field]); filled += 1; break
            for cb in pg.query_selector_all("input[type=checkbox]"):
                lab = (cb.get_attribute("name") or "") + (cb.get_attribute("id") or "")
                if re.search(r"(delete|erase|supprim|remove|optout|opt-out|efface)", lab, re.I):
                    cb.check()
            captcha = bool(pg.query_selector(CAPTCHA))
            pg.screenshot(path=str(shot), full_page=True)
            if captcha:
                return f"{filled} champs remplis, CAPTCHA détecté → à finir à la main ({url}). Capture: {shot}"
            sub = pg.query_selector("button[type=submit], input[type=submit]")
            if sub and filled >= 2:
                sub.click(); time.sleep(3)
                pg.screenshot(path=str(shot), full_page=True)
                return f"{filled} champs remplis et formulaire soumis. Vérifiez la capture {shot} ; confirmez le lien reçu par email si demandé."
            return f"{filled} champs remplis, pas de bouton d'envoi fiable → à finir à la main. Capture: {shot}"
        except Exception as e:
            return f"échec ({type(e).__name__}) : {url}"
        finally:
            b.close()
