"""Ciblage : la bonne personne, dans la bonne structure, pour le bon conseil.

Trois questions par contact :
  1. Quelle fonction ? (lue dans l'intitulé de poste, ou devinée depuis l'adresse : culture@, fetes@…)
  2. Cette fonction décide-t-elle d'un spectacle pour ce type de structure ? → score 0-100
  3. Faut-il l'archiver ? (hors cible, personne privée, email d'une autre structure…)

Tout est réglable ici : ajoutez un mot-clé dans la bonne liste et relancez `build.py`.
"""
from __future__ import annotations

import re
import unicodedata


def plain(s) -> str:
    s = "" if s is None else str(s)
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.lower()).strip()


# ── 1. Fonctions, de la plus précise à la plus générale (la première qui correspond gagne). ──
# (catégorie, score de base, expression sur l'intitulé de poste en minuscules sans accents)
FONCTIONS = [
    # Hors cible d'abord : un « directeur informatique » ne doit pas passer pour un directeur.
    ("hors_cible", 0, r"\b(directeu?r(ice)? technique|responsable technique|regisseu?r technique|stagiaire|intern(ship)?|alternan|apprenti|etudiant|student|"
                      r"informati|it manager|syst[eè]mes?|developpeu|developer|devops|data |ingenieur|engineer|"
                      r"comptab|accountant|financ|tresori|controle(ur)? de gestion|juridique|juriste|legal|avocat|"
                      r"urbanis|etat[- ]civil|cimetiere|voirie|assainissement|police|securite|gardien|"
                      r"people (and|&) culture|talent|recrut|recruit|paie|payroll|"
                      r"3d|vfx|concept art|character art|environment art|level art|lighting|animator 2d|"
                      r"infirmi|aide[- ]soignant|medecin|pharmac|kine|psycholog|"
                      r"commercial|sales|business developer|account manager|charge d.affaires|"
                      r"chauffeur|cuisinier|serveu|plongeur|agent d.entretien|menage)\b"),
    ("elu_culture_fetes", 100, r"\b(adjoint|adjointe|conseill[eè]re? (municipal|delegu)|delegu[eé]e?|vice[- ]president)"
                               r".{0,40}(culture|culturel|fete|festivit|animation|evenement|vie associative|"
                               r"jeunesse|tourisme|patrimoine|loisir)"),
    ("programmation", 100, r"\b(programmat|programmation|directeu?r(ice)? artistique|direction artistique|"
                           r"charge(e)? de (la )?programmation|booker|booking)\b"),
    ("evenementiel", 95, r"\b(evenementiel|evenement|event|festivit|fetes|animation|animateur|animatrice|"
                         r"coordinat\w* (vie sociale|animation)|charge(e)? de projets? culturel|"
                         r"production|regisseu?r|regie generale|chef(fe)? de projet)\b"),
    ("culture", 95, r"\b(culture|culturel|culturelle|action culturelle|mediation|mediatrice|mediateur|"
                    r"service des publics|developpement des publics|relations? publiques?|patrimoine|"
                    r"bibliothecaire|mediatheque|conservat(eur|rice))\b"),
    ("cse", 95, r"\b(cse|comite social|comite d.entreprise|\bce\b|elu du cse|secretaire du cse|tresorier du cse|"
                r"commission (loisirs|fetes|activites sociales))\b"),
    ("elu", 85, r"\b(maire|adjoint|adjointe|president|presidente|vice[- ]president|conseiller municipal|"
                r"conseillere municipale|elu|elue)\b"),
    ("direction", 85, r"\b(directeu?r|directrice|director|dg|dgs|pdg|ceo|gerant|gerante|fondat|founder|co-?founder|"
                      r"proprietaire|owner|patron|administrat(eur|rice) general|secretaire general|"
                      r"head of|manager general|general manager|chef d.etablissement|principal|proviseur)\b"),
    ("enfance_jeunesse", 85, r"\b(enfance|jeunesse|periscolaire|accueil de loisirs|alsh|centre de loisirs|"
                             r"coordinat\w* (enfance|jeunesse)|petite enfance|creche|directeur d.ecole)\b"),
    ("wedding", 90, r"\b(wedding|mariage|planner|organisat(eur|rice) de mariage)\b"),
    ("communication", 65, r"\b(communication|marketing|partenariat|brand|marque|digital|community)\b"),
    ("rh_office", 55, r"\b(office manager|happiness|ressources humaines|\brh\b|hr |human resources|"
                      r"assistant(e)? de direction|executive assistant|services generaux)\b"),
    ("enseignant", 60, r"\b(professeu?r|enseignant|teacher|referent culture)\b"),
    ("administratif", 45, r"\b(secretaire|secretariat|assistant|assistante|accueil|administrati|charge(e)? de mission)\b"),
]
FONCTIONS = [(c, s, re.compile(rx)) for c, s, rx in FONCTIONS]

# ── 2. Adresses génériques : lues dans la partie avant @. ──
LOCAL_HORS_CIBLE = re.compile(
    r"^(etat-?civil|etatcivil|urbanisme|cimetiere|cantine|restauration-?scolaire|police|pm|"
    r"compta|comptabilite|facturation|factures?|paie|rh|drh|recrutement|emploi|jobs?|candidature|"
    r"marches?-?publics?|achats?|dpo|rgpd|cnil|juridique|elections?|cadastre|eau|assainissement|"
    r"voirie|technique|services?-?techniques?|st|dechets|proprete|informatique|dsi|support|helpdesk|"
    r"sav|commande|commandes|livraison|reservation|reservations|booking|resa|billetterie|boutique|shop|"
    r"presse|press|candidat|stage|stages)\d*$"
)
LOCAL_CIBLE = re.compile(
    r"(culture|culturel|fetes?|festivit|animation|anim|evenement|evenementiel|event|events|spectacle|"
    r"programmation|prog|festival|jeunesse|enfance|loisirs|tourisme|patrimoine|vie-?associative|"
    r"communication|com|cabinet|cse|ce|comite|mediatheque|bibliotheque|accueil-?de-?loisirs|alsh|"
    r"centre-?de-?loisirs|direction|directeur|directrice)"
)
LOCAL_GENERIQUE = re.compile(
    r"^(contact|info|infos|information|accueil|mairie|secretariat|secretariat-?mairie|bonjour|hello|"
    r"administration|admin|bureau|courrier|mail|email|commune|ville|siege|office|general|"
    r"ecole|ce\.\d+\w|college|lycee|association|asso|president|presidence)\b"
)

WEBMAILS = ("gmail.", "hotmail.", "yahoo.", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net",
            "outlook.", "live.", "icloud.", "aol.", "neuf.fr", "bbox.fr", "gmx.", "aliceadsl.fr",
            "club-internet.fr", "numericable.fr", "voila.fr", "msn.com", "cegetel.net", "free.fr")


def is_webmail(domain: str) -> bool:
    return any(domain.startswith(w) or domain == w.rstrip(".") for w in WEBMAILS) or domain in (
        "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net", "neuf.fr")


def fonction_de(titre: str) -> tuple[str, int]:
    t = plain(titre)
    if not t:
        return "", -1
    for cat, score, rx in FONCTIONS:
        if rx.search(t):
            return cat, score
    return "autre", 40


def type_adresse(email: str) -> str:
    """nominative (prenom.nom@), service (culture@), generique (contact@), hors_cible (compta@)."""
    local = email.split("@")[0]
    if LOCAL_HORS_CIBLE.match(local):
        return "hors_cible"
    if LOCAL_GENERIQUE.match(local):
        return "generique"
    if LOCAL_CIBLE.search(local):
        return "service"
    if re.match(r"^[a-z]+[._-][a-z]+(\d{0,2})$", local) or re.match(r"^[a-z]\.?[a-z]{3,10}$", local):
        return "nominative"
    return "autre"


# Fonctions qui décident par type de structure (bonus) : le reste garde son score de base.
DECIDEURS = {
    "mairie": {"elu_culture_fetes", "evenementiel", "culture", "elu", "direction"},
    "interco": {"elu_culture_fetes", "culture", "evenementiel", "direction", "elu"},
    "comite_fetes": {"elu", "direction", "evenementiel"},
    "office_tourisme": {"direction", "evenementiel", "culture"},
    "mediatheque": {"culture", "direction", "programmation"},
    "mjc": {"direction", "enfance_jeunesse", "evenementiel", "culture"},
    "theatre": {"programmation", "direction", "culture"},
    "festival": {"programmation", "direction", "evenementiel", "elu"},
    "chateau": {"direction", "evenementiel", "culture"},
    "musee": {"culture", "direction", "evenementiel"},
    "assoc_historique": {"elu", "direction", "evenementiel"},
    "cse": {"cse", "rh_office", "evenementiel"},
    "entreprise_evenementielle": {"evenementiel", "direction", "programmation"},
    "seminaire": {"evenementiel", "rh_office", "direction", "communication"},
    "tech": {"rh_office", "communication", "evenementiel"},
    "prod_av": {"evenementiel", "direction", "programmation"},
    "parc_loisirs": {"direction", "evenementiel"},
    "camping": {"direction", "evenementiel"},
    "hotel_luxe": {"direction", "evenementiel"},
    "centre_commercial": {"direction", "communication", "evenementiel"},
    "union_commerciale": {"elu", "direction"},
    "bar_pub": {"direction"},
    "restaurant": {"direction"},
    "salon_foire": {"direction", "evenementiel"},
    "convention_geek": {"elu", "direction", "evenementiel"},
    "sport": {"elu", "direction", "evenementiel"},
    "college_lycee": {"direction", "enseignant", "culture"},
    "ecole": {"direction", "enseignant", "enfance_jeunesse", "elu"},
    "universite": {"culture", "evenementiel", "elu"},
    "alsh": {"direction", "enfance_jeunesse"},
    "creche": {"direction", "enfance_jeunesse"},
    "ehpad": {"evenementiel", "direction"},
    "wedding": {"wedding", "direction", "evenementiel"},
    "lieu_reception": {"direction", "evenementiel", "wedding"},
}


ACCUEIL_CLIENTS = {"camping", "hotel_luxe", "restaurant", "bar_pub", "lieu_reception", "chateau", "parc_loisirs",
                   "wedding", "seminaire"}
RESA = re.compile(r"^(reservations?|resa|booking)\d*$")


def score_contact(segment: str, email: str, titre: str, organisation: str) -> tuple[int, str, str, str]:
    """Renvoie (score 0-100, catégorie de fonction, type d'adresse, raison d'archivage ou '')."""
    ta = type_adresse(email)
    cat, base = fonction_de(titre)
    if cat == "hors_cible":
        return 0, cat, ta, f"fonction hors cible : {titre}"
    local = email.split("@")[0]
    if ta == "hors_cible" and segment in ACCUEIL_CLIENTS and RESA.match(local):
        ta = "generique"  # hôtel, camping, restaurant : l'adresse de réservation est souvent la seule boîte lue
    if ta == "hors_cible":
        return 0, cat or "", ta, f"adresse de service hors cible ({local}@)"
    if base < 0:  # pas d'intitulé : on juge l'adresse
        base = {"service": 85, "generique": 70, "nominative": 60, "autre": 55}[ta]
        if ta == "service":
            cat = "service_" + re.sub(r"[^a-z]", "", LOCAL_CIBLE.search(email.split("@")[0]).group(0))[:20]
    elif cat in DECIDEURS.get(segment, set()):
        base = min(100, base + 10)
    return base, cat, ta, ""
