"""Vérifie les règles de ciblage : python3 test_ciblage.py"""
import pandas as pd

from ciblage import score_contact
from export import salutation
from zone import commune_sure, origine_inconnue, propre, une_par_structure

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
    ("mairie", "c.dupont@ch-ville.fr", "", False), ("mairie", "policemunicipale@ville.fr", "", False),
    ("mairie", "ecole.musique@ville.fr", "", False), ("mairie", "casvp-s05@ville.fr", "", False),
    ("mairie", "mairie-testville-sur-ecole@x.fr", "", True), ("theatre", "atelier@theatre.fr", "", True),
    ("ehpad", "ccas@ville.fr", "", True), ("ehpad", "residence.soleil@x.fr", "", True),
    ("creche", "creche62@x.com", "", True),
]
for seg, email, titre, garde in CAS:
    raison = score_contact(seg, email, titre, "")[3]
    assert (raison == "") == garde, (seg, email, titre, raison)
SALUTATIONS = [  # fonction, civilité, prénom, nom, attendu
    ("Maire (destinataire de l'adresse générique)", "Mme", "Claire", "Durand", "Madame la Maire"),
    ("", "Mme", "Géraldine", "DURAND-MARTIN", "Madame Durand-Martin"), ("", "M.", "Jean", "de La Tour", "Monsieur de La Tour"),
    ("", "M.", "", "GROUPE LOISIRS", "Madame, Monsieur"), ("", "", "Laure", "Durand", "Bonjour"), ("", "", "", "", "Madame, Monsieur"),
]
for *x, attendu in SALUTATIONS:
    assert salutation(*x) == attendu, (x, salutation(*x))
d = propre(pd.DataFrame([{"segment": "Mairie", "email": e, "title": "", "civilite": "", "firstName": "", "lastName": "", "company": c, "city": "VILLE TEST"}
                         for e, c in (("a@ville.fr", "MAIRIE"), ("b@ville.fr", "Mairie de Ville Test"), ("c@ville.fr", "CABINET MEDICAL"), ("police.municipale@ville.fr", "MAIRIE"))]))
assert list(d["company"]) == ["Mairie - Ville Test", "Mairie de Ville Test"], list(d["company"])
COMITES = [("Comité des Fêtes de Ville Test", True), ("Foyer rural – Ville Test", True), ("THEATRE DE VILLE TEST", False), ("BOIS ENERGIE", False)]
d = propre(pd.DataFrame([{"segment": "Comité des fêtes", "email": f"a{i}@x.fr", "title": "", "civilite": "", "firstName": "", "lastName": "", "company": c, "city": "VILLE TEST"}
                         for i, (c, _) in enumerate(COMITES)]))
assert list(d["company"]) == [c for c, garde in COMITES if garde], list(d["company"])
COMMUNES = [  # nom officiel, société, ville, nom à écrire dans l'objet
    ("Saint-Fargeau-Ponthierry", "MAIRIE", "ST FARGEAU PONTHIERRY", "Saint-Fargeau-Ponthierry"), ("Le Mée-sur-Seine", "Mairie - Le Mée-Sur-Seine", "", "Le Mée-sur-Seine"),
    ("Fontainebleau", "Association fêtes et animation – Samois-sur-Seine", "Samois-sur-Seine", ""), ("", "Mairie - Beautheil", "BEAUTHEIL", ""),
]
for *x, attendu in COMMUNES:
    assert commune_sure(*x) == attendu, (x, commune_sure(*x))
# Un message par lieu : même identifiant, ou même nom, même ville et même code postal ; un nom vide ne rapproche rien.
LIEUX = [("1", "Mairie A", "A", "77000", 1), ("1", "Mairie A", "A", "77000", 2), ("2", "Château", "", "95780", 1), ("3", "Château", "", "95780", 2), ("4", "Château", "B", "95000", 1), ("5", "", "", "95780", 1), ("6", "", "", "95780", 2)]
d = une_par_structure(pd.DataFrame(LIEUX, columns=["structure_id", "company", "city", "zipCode", "rang_structure"]))
assert sorted(d["structure_id"]) == ["1", "2", "4", "5", "6"], list(d["structure_id"])
PARC, F2021, ANNUAIRE = "Drive : BDD Parc attraction, zoo, animation", "Drive : export-34265 (fichier entreprises 2021)", "Annuaire de l'administration (service-public.fr)"
ORIGINES = [  # email, société, dirigeant, sources, à part ?
    ("contact@film.fr", "ALDO MOREAU", "", F2021, False), ("chayafilms@film.fr", "CHAYA FILMS", "Durand", F2021, False),
    ("julien@film.fr", "VELOURS", "Durand", F2021, True), ("aldo.moreau@film.fr", "ALDO MOREAU", "", F2021, True),
    ("julie.durand@parc.fr", "PARC TEST", "", f"{F2021} + {PARC}", True), ("parctest@parc.fr", "PARC TEST", "", PARC, False),
    ("julie.durand@parc.fr", "PARC TEST", "", f"{PARC} + OSINT : site parc.fr", False), ("julie.durand@ville.fr", "Mairie", "", ANNUAIRE, False),
    ("julie.durand@ville.fr", "Mairie", "", "", False),
]
r = list(origine_inconnue(pd.DataFrame([{"email": e, "company": c, "firstName": "", "lastName": n, "sources": s} for e, c, n, s, _ in ORIGINES])))
assert r == [x[-1] for x in ORIGINES], r
print("ok", len(CAS) + len(SALUTATIONS) + 1 + len(COMITES) + len(COMMUNES) + len(LIEUX) + len(ORIGINES), "cas")
