"""Vérifie les règles de ciblage : python3 test_ciblage.py"""
from ciblage import score_contact

CAS = [  # segment, email, intitulé, gardé ?
    ("mairie", "mairie@ville.fr", "", True), ("mairie", "fetes@ville.fr", "", True),
    ("mairie", "communedemomas@orange.fr", "", True), ("mairie", "st-marcellin@wanadoo.fr", "", True),
    ("mairie", "x@a.fr", "Adjointe au Maire", True), ("mairie", "x@a.fr", "Adjoint aux travaux et aux fêtes", True),
    ("mairie", "x@a.fr", "Maire Adjoint Aux Affaires Sociales et au Logement", False),
    ("mairie", "x@a.fr", "Conseiller délégué au sport", False),
    ("mairie", "x@a.fr", "1er Adjoint au Maire, délégations : Administration Générale, RH, Commerce, Évènements", True),
    ("mairie", "x@a.fr", "Maire-Adjoint en charge des finances et des grands projets", False),
    ("musee", "x@a.fr", "Adjoint du directeur de la Cité de l'économie", True),
    ("hotel_luxe", "administratif@hotel.com", "", True),
    ("mairie", "finances@ville.fr", "", False), ("mairie", "services.techniques@ville.fr", "", False),
    ("mairie", "ccas@ville.fr", "", False), ("mairie", "petite.enfance@ville.fr", "", False),
    ("mairie", "bibliothequevalencin@x.org", "", False), ("mediatheque", "bibliotheque@x.fr", "", True),
    ("mairie", "service.urbanisme@ville.fr", "", False), ("mairie", "communication@ville.fr", "", True),
    ("mairie", "c.dupont@ch-ville.fr", "", False),
    ("ehpad", "ccas@ville.fr", "", True), ("ehpad", "residence.soleil@x.fr", "", True),
    ("creche", "creche62@x.com", "", True),
]
for seg, email, titre, garde in CAS:
    raison = score_contact(seg, email, titre, "")[3]
    assert (raison == "") == garde, (seg, email, titre, raison)
print("ok", len(CAS), "cas")
