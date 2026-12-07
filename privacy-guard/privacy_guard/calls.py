"""Lutte contre le démarchage téléphonique : analyse du journal d'appels, liste de blocage, signalements."""
import csv, re, collections, datetime as dt

# Depuis le 1/01/2023 (arrêté ARCEP, loi Naegelen) les démarcheurs FR doivent appeler depuis ces préfixes et ne peuvent plus utiliser de mobile.
PREFIX_DEMARCHAGE = ["0162", "0163", "0270", "0271", "0377", "0378", "0424", "0425", "0568", "0569", "0948", "0949"]
SURTAXE = re.compile(r"^(08[0-9]{8}|3[0-9]{3}|118[0-9]{3})$")
HORS_HEURES = lambda h: h < 10 or h >= 20  # démarchage interdit hors 10h-13h / 14h-20h en semaine


def norm(n):
    n = re.sub(r"[^\d+]", "", n)
    if n.startswith("+33"):
        n = "0" + n[3:]
    if n.startswith("0033"):
        n = "0" + n[4:]
    return n


def classify(number):
    n = norm(number)
    if any(n.startswith(p) for p in PREFIX_DEMARCHAGE):
        return "démarchage (préfixe ARCEP réservé)"
    if SURTAXE.match(n):
        return "numéro spécial/surtaxé"
    if re.match(r"^(\+?\d{8,15})$", n) and not n.startswith(("0", "+33")):
        return "international (souvent ping-call/arnaque)"
    return ""


def analyse(csv_path, min_calls=2):
    """CSV attendu : colonnes number,date(ISO),duration_s (en-têtes libres, 3 premières colonnes si absent)."""
    stats = collections.defaultdict(lambda: {"n": 0, "short": 0, "odd_hours": 0, "unanswered": 0, "dates": []})
    with open(csv_path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.reader(f))
    start = 1 if rows and not re.search(r"\d{6}", rows[0][0]) else 0
    for r in rows[start:]:
        if len(r) < 2:
            continue
        num = norm(r[0])
        s = stats[num]
        s["n"] += 1
        try:
            d = dt.datetime.fromisoformat(r[1].strip())
            s["dates"].append(d)
            if HORS_HEURES(d.hour) or d.weekday() >= 5:
                s["odd_hours"] += 1
        except ValueError:
            pass
        try:
            dur = int(r[2]) if len(r) > 2 else 0
            s["short"] += dur < 15
        except ValueError:
            pass
    out = []
    for num, s in stats.items():
        score = 0
        why = []
        c = classify(num)
        if c: score += 3; why.append(c)
        if s["n"] >= min_calls: score += 2; why.append(f"{s['n']} appels")
        if s["short"] == s["n"] and s["n"] >= 2: score += 1; why.append("appels très courts")
        if s["odd_hours"]: score += 1; why.append(f"{s['odd_hours']} hors horaires légaux")
        if score >= 2:
            out.append((score, num, "; ".join(why)))
    return sorted(out, reverse=True)


def write_blocklists(entries, prefix="spam-blocklist"):
    nums = [e[1] for e in entries]
    open(prefix + ".txt", "w", encoding="utf-8").write("\n".join(nums) + "\n")
    with open(prefix + ".vcf", "w", encoding="utf-8") as f:  # import contacts → bloquer sur iOS/Android
        for n in nums:
            f.write(f"BEGIN:VCARD\nVERSION:3.0\nFN:SPAM {n}\nN:SPAM;{n};;;\nTEL;TYPE=CELL:{n}\nEND:VCARD\n")
    return prefix + ".txt", prefix + ".vcf"


SIGNAL_TEXT = """Signalement de démarchage téléphonique abusif
Numéro appelant : {number}
Dates/heures : {dates}
Motif : {why}
Je suis inscrit(e) sur Bloctel (L.223-1 Code de la consommation) / je n'ai pas consenti au démarchage (loi du 24/07/2020, consentement préalable obligatoire pour le CPF et la rénovation énergétique).
"""

GUIDE = """== Anti-démarchage téléphonique (FR, depuis le 11/08/2026) ==
Bloctel a fermé le 11/08/2026 : le démarchage commercial est désormais INTERDIT sans consentement préalable (loi 2025-594, décret 2026-662).
Le consentement doit être libre, spécifique, univoque, révocable (même oralement) et dure 1 an max. Un contrat conclu après un appel non conforme est nul.
1. Pendant l'appel : « Je n'ai donné aucun consentement. Je retire tout consentement et j'exerce mon droit d'opposition (art. 21 RGPD). Quelle est l'origine de mon numéro ? »
2. Exigez la PREUVE du consentement : `privacy-guard company-request` (l'entreprise doit la fournir ; sinon l'appel est illégal).
3. Signalez sur https://signal.conso.gouv.fr (DGCCRF) et par SMS « SPAM » au 33700 ; plainte CNIL si l'entreprise ne répond pas sous 1 mois.
4. Bloquez : fichier .vcf généré par `calls` ; iOS « Silence des numéros inconnus », Android « Appelants inconnus ».
5. Cause racine : se faire retirer des annuaires/courtiers/fuites (la web app `privacy-guard serve`).
"""
