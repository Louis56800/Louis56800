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
    ("hors_cible", 0, r"\b(direct(eu)?r(ice)? technique|responsable technique|regisseu?r (technique|lumiere|son|plateau)|stagiaire|intern(ship)?|alternan\w*|apprenti\w*|etudiante?|student|"
                      r"informatique|it manager|syst[eè]mes?|developpeu\w*|developer|devops|data|webmaster|ingenieure?|engineer|"
                      r"comptab\w*|accountant|financ\w*|tresorerie|controle(ur)? de gestion|juridique|juriste|legal|avocate?|courtier|"
                      r"urbanis\w*|etat[- ]civil|cimetiere|voirie|assainissement|police|securite|gardien|"
                      r"people (and|&) culture|talent|recrut\w*|recruit\w*|paie|payroll|"
                      r"3d|vfx|concept art|character art|environment art|level art|lighting|animator 2d|"
                      r"infirmi\w*|aide[- ]soignante?|medecin|pharmac\w*|kine\w*|psycholog\w*|"
                      r"commercial|sales|business developer|account manager|charge d.affaires|"
                      r"chauffeur|cuisinier|serveu\w*|plongeur|agent d.entretien|menage)\b"),
    ("elu_culture_fetes", 100, r"\b(adjoint|adjointe|conseill[eè]re? (municipal|delegu)|delegu[eé]e?|vice[- ]president)"
                               r".{0,40}(culture|culturel|fete|festivit|animation|evenement|vie associative|"
                               r"jeunesse|tourisme|patrimoine|loisir)"),
    ("programmation", 100, r"\b(programmat\w*|(direct(eu)?r(ice)?|direction|responsable) artistique|"
                           r"charge(e)? de (la )?programmation|booker|booking)\b"),
    ("evenementiel", 95, r"\b(evenement\w*|events?|festivit\w*|fetes|manifestations|seminaires?|animations?|animateur|animatrice|"
                         r"coordinat\w* (vie sociale|animation)|charge(e)? de projets? culturel|"
                         r"productions?|product(eur|rice)|producer|organisat(eur|rice)|^organisation$|regisseu?r|regie generale?|chef(fe)? de projet)\b"),
    ("culture", 95, r"\b(culture|cultural|culturel(le)?s?|mediation|mediatrice|mediateur|"
                    r"service des publics|developpement des publics|relations? publiques?|patrimoine|"
                    r"bibliothecaire|mediatheque|conservat(eur|rice))\b"),
    ("cse", 95, r"\b(cse|comite social|comite d.entreprise|\bce\b|elu du cse|secretaire du cse|tresorier du cse|"
                r"commission (loisirs|fetes|activites sociales))\b"),
    ("elu", 85, r"\b(maire|adjoint|adjointe|president|presidente|vice[- ]president|conseiller municipal|"
                r"conseillere municipale|elu|elue)\b"),
    ("direction", 85, r"\b(directeu?r|directrice|director|dg|dgs|pdg|ceo|chief executive|(co-?)?(gerante?|fondat\w*|founder|founding)|dirigeante?s?|managing partner|^responsable$|"
                      r"chef(fe)? d.entreprise|^direction$|direction (generale|du theatre)|delegue(e)? generale?|^administrat(eur|rice)$|"
                      r"proprietaire|owner|patron|administrat(eur|rice) general|secretaire general|"
                      r"head of|manager general|general manager|chef d.etablissement|principal|proviseur)\b"),
    ("enfance_jeunesse", 85, r"\b(enfance|jeunesse|periscolaire|accueil de loisirs|alsh|centre de loisirs|"
                             r"coordinat\w* (enfance|jeunesse)|petite enfance|creche|directeur d.ecole)\b"),
    ("wedding", 90, r"\b(wedding|mariage|planner|organisat(eur|rice) de mariage)\b"),
    ("communication", 65, r"\b(communication|marketing|partenariat|brand|marque|digital|community)\b"),
    ("rh_office", 55, r"\b(office manager|happiness|ressources humaines|\brh\b|hr |human resources|"
                      r"assistant(e)? de direction|executive assistant|services generaux)\b"),
    ("enseignant", 60, r"\b(professeu?r|enseignant|teacher|referent culture)\b"),
    ("administratif", 45, r"\b(^coordinat(eur|rice)$|secretaire|secretariat|tresorier|tresoriere|assistant|assistante|accueil|administrati|charge(e)? de mission)\b"),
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
    r"(culture|culturel|fetes?|festivit|animation|evenement|evenementiel|spectacle|programmation|festival|"
    r"jeunesse|enfance|loisirs|tourisme|patrimoine|vie-?associative|communication|cabinet|mediatheque|"
    r"bibliotheque|accueil-?de-?loisirs|centre-?de-?loisirs|direction|directeur|directrice)"
    r"|(?:^|[._-])(anim|event|events|prog|com|cse|ce|comite|alsh)(?:[._-]|\d*$)"
)
# Services sans rapport avec un spectacle, repérés n'importe où dans l'adresse (mots entiers ou préfixes clairs).
LOCAL_HORS_CIBLE_MOT = re.compile(
    r"(?:^|[._-])(finances?|budget|services?-?techniques?|"
    r"france-?services?|centre-?de-?gestion|cdg\d*)(?:[._-]|\d*$)"
    r"|^(franceservices|servicestechniques)"
)
# Élu de mairie ou d'intercommunalité délégué à autre chose qu'un sujet lié aux spectacles.
ELU_DELEGUE = re.compile(r"\b(adjointe?|conseillere? (municipale? )?deleguee?|deleguee?)\b.*(social|solidarit|ccas|logement|"
                         r"habitat|urbanis|amenagement|travaux|batiment|voirie|reseaux|environnement|ecologi|transition|"
                         r"developpement durable|espaces verts|cadre de vie|proprete|agricult|ruralit|economi|insertion|"
                         r"financ|budget|ressources humaines|personnel|administration generale|securite|prevention|"
                         r"tranquillite|sante|handicap|mobilit|transport|numerique|etat civil|cimetiere|elections|"
                         r"intercommunalit|sport)")
SUJET_SPECTACLE = re.compile(r"cultur|fete|festivit|animation|evenement|vie associative|jeunesse|tourisme|patrimoine|"
                             r"loisir|communication")
# Dans une mairie ou une intercommunalité seulement : social, petite enfance, personnes âgées,
# bibliothèques, urbanisme, police municipale, école de musique
# (ailleurs, ce sont des cibles : CCAS et EHPAD pour les fêtes des aînés, crèches).
LOCAL_HORS_MAIRIE = re.compile(
    r"(?:^|-)(services?-?administratifs?|administratifs?|service-?social|social|sociale|ccas|solidarites?|residences?|"
    r"ehpad|personnes?-?agees|petite-?enfance|creche|relais|ram|rpe|urbanisme)(?:-|\d*$)"
    r"|bibliothe|mediathe|police-?municipale|musique|etat-?civil|periscolaire|^(casvp|acvp|atelier)"
    r"|^(servicesocial|residence|petiteenfance|relaispetiteenfance)"
)
# Domaines qui ne sont pas une mairie : centres de gestion, centres hospitaliers, CCAS.
DOMAINE_PAS_MAIRIE = re.compile(r"^(cdg\d|ch-|chu-|ccas|ehpad)")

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
    local, _, dom = email.partition("@")
    if LOCAL_HORS_CIBLE.match(local) or LOCAL_HORS_CIBLE_MOT.search(re.sub(r"[._]", "-", local)):
        return "hors_cible"
    if LOCAL_GENERIQUE.match(local):
        return "generique"
    if LOCAL_CIBLE.search(re.sub(r"[._]", "-", local)):  # vie.associative@ n'est pas le nom d'une personne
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
# Vos fichiers de personnes, trouvées par leur poste : un poste qui ne décide ni n'organise rien n'est pas un contact.
PAR_PERSONNE = {"entreprise_evenementielle", "prod_av", "seminaire", "musee", "theatre", "festival", "salon_foire", "tech", "wedding"}
RESA = re.compile(r"^(reservations?|resa|booking)\d*$")


def score_contact(segment: str, email: str, titre: str, organisation: str, source: str = "") -> tuple[int, str, str, str]:
    """Renvoie (score 0-100, catégorie de fonction, type d'adresse, raison d'archivage ou '')."""
    ta = type_adresse(email)
    cat, base = fonction_de(titre)
    if segment in ("mairie", "interco"):
        t = plain(titre)
        if ELU_DELEGUE.search(t):
            if not SUJET_SPECTACLE.search(t):
                return 0, "hors_cible", ta, f"fonction hors cible : {titre}"
            cat, base = "elu_culture_fetes", 100
    if cat == "hors_cible":
        return 0, cat, ta, f"fonction hors cible : {titre}"
    local = email.split("@")[0]
    if ta == "hors_cible" and segment in ACCUEIL_CLIENTS and RESA.match(local):
        ta = "generique"  # hôtel, camping, restaurant : l'adresse de réservation est souvent la seule boîte lue
    if ta == "hors_cible":
        return 0, cat or "", ta, f"adresse de service hors cible ({local}@)"
    if segment in ("mairie", "interco") and LOCAL_HORS_MAIRIE.search(re.sub(r"[._]", "-", local)):
        return 0, cat or "", "hors_cible", f"adresse de service hors cible ({local}@)"
    if segment == "mairie" and DOMAINE_PAS_MAIRIE.match(email.split("@")[-1]):
        return 0, cat or "", ta, f"pas une mairie (@{email.split('@')[-1]})"
    if segment == "mairie" and email.endswith("@paris.fr") and not re.match(r"(ddct-ma|(web)?mairie)\d", local):
        return 0, cat or "", ta, f"service de la Ville de Paris, pas une mairie d'arrondissement ({local}@)"
    if cat == "autre" and segment in PAR_PERSONNE and source.startswith("Drive") and ta not in ("generique", "service"):
        return 0, cat, ta, f"poste sans rapport : {titre}"
    if base < 0:  # pas d'intitulé : on juge l'adresse
        base = {"service": 85, "generique": 70, "nominative": 60, "autre": 55}[ta]
        if ta == "service":
            cat = "service_" + re.sub(r"[^a-z]", "", LOCAL_CIBLE.search(re.sub(r"[._]", "-", local)).group(0))[:20]
    elif cat in DECIDEURS.get(segment, set()):
        base = min(100, base + 10)
    return base, cat, ta, ""
