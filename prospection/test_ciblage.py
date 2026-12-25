"""Vérifie les règles de ciblage : python3 test_ciblage.py"""
from types import SimpleNamespace

import pandas as pd

from build import raison_archivage
from ciblage import score_contact
from export import salutation
from charger import R, remis_en_face
from zone import adresses_officielles, commune_sure, origine_inconnue, propre, situe, une_par_structure

CAS = [  # segment, email, intitulé, gardé ?
    ("mairie", "mairie@ville.fr", "", True), ("mairie", "fetes@ville.fr", "", True),
    ("mairie", "communedemomas@orange.fr", "", True), ("mairie", "st-marcellin@wanadoo.fr", "", True),
    ("mairie", "x@a.fr", "Adjointe au Maire", True), ("mairie", "x@a.fr", "Adjoint aux travaux et aux fêtes", True),
    ("mairie", "x@a.fr", "Maire Adjoint Aux Affaires Sociales et au Logement", False),
    ("mairie", "ddct-ma05-accueil@paris.fr", "", True), ("mairie", "webmairie9@paris.fr", "", True), ("mairie", "dfpe-samf14@paris.fr", "", False),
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
    ("mairie", "ecole.musique@ville.fr", "", False), ("mairie", "vie.associative@ville.fr", "", True), ("mairie", "casvp-s05@ville.fr", "", False),
    ("mairie", "mairie-testville-sur-ecole@x.fr", "", True), ("theatre", "atelier@theatre.fr", "", True),
    ("ehpad", "ccas@ville.fr", "", True), ("ehpad", "residence.soleil@x.fr", "", True),
    ("creche", "creche62@x.com", "", True),
    # Fichiers de personnes : féminins, pluriels et racines reconnus ; un poste sans rapport est écarté, sauf si l'adresse est celle de la société.
    ("seminaire", "a.durand@x.fr", "Responsable événements", True), ("entreprise_evenementielle", "a.durand@x.fr", "Dirigeante", True),
    ("prod_av", "a.durand@x.fr", "Co-fondatrice", True), ("theatre", "a.durand@x.fr", "Programmatrice", True), ("theatre", "a.durand@x.fr", "Responsable", True),
    ("musee", "a.durand@x.fr", "Chef du service financier", False), ("musee", "a.durand@x.fr", "Cheffe de la fabrication", False),
    ("prod_av", "a.durand@x.fr", "Responsable comptabilité", False), ("prod_av", "contact@x.fr", "Photographe", True), ("comite_fetes", "a.durand@x.fr", "Trésorière", True),
    ("prod_av", "a.durand@x.fr", "Productrice", True), ("prod_av", "a.durand@x.fr", "Cogérant", True), ("prod_av", "a.durand@x.fr", "Chef d’entreprise", True),
    ("festival", "a.durand@x.fr", "Déléguée générale", True), ("festival", "a.durand@x.fr", "Coordinatrice", True), ("musee", "a.durand@x.fr", "Direction", True),
    ("musee", "a.durand@x.fr", "Direction technique", False), ("musee", "a.durand@x.fr", "Cultural Department Manager", True), ("theatre", "a.durand@x.fr", "Responsable artistique", True),
]
for seg, email, titre, garde in CAS:
    raison = score_contact(seg, email, titre, "", "Drive : fichier de personnes")[3]
    assert (raison == "") == garde, (seg, email, titre, raison)
assert not score_contact("festival", "a.durand@x.fr", "Responsable billetterie", "", "OSINT : site x.fr")[3], "lu sur le site du festival : gardé, faute de mieux"
assert score_contact("theatre", "a@x.fr", "Régisseur lumière", "")[3] and not score_contact("theatre", "a@x.fr", "Régisseuse générale", "")[3]
for f in ("Directeur", "Directrice"):
    assert score_contact("theatre", "a@x.fr", f"{f} technique", "")[3], f
    assert score_contact("theatre", "a@x.fr", f"{f} artistique", "")[1] == "programmation", f
assert score_contact("seminaire", "a@x.fr", "Organisatrice d’événements", "")[0] > score_contact("seminaire", "a@x.fr", "Présidente", "")[0]
SECTEURS = [  # segment, secteur LinkedIn, société, intitulé, gardé ?
    ("musee", "Retail Luxury Goods and Jewelry", "Joaillerie Martin", "Directeur", False), ("musee", "Museums, Historical Sites, and Zoos", "Les Salles", "CEO", True),
    ("musee", "Government Administration", "Ville de X", "Directrice des musées", True), ("musee", "Government Administration", "Ville de X", "Directeur jeunesse", False),
    ("prod_av", "Cosmetics", "Crèmes Martin", "Co-founder", False), ("prod_av", "?", "Martin Films", "Gérant", True), ("prod_av", "Media Production", "Martin", "Gérant", True),
    ("theatre", "Real Estate", "OPERA IMMOBILIER", "Directeur", False), ("theatre", "?", "Opéra de X", "Directrice", True), ("festival", "Musicians", "Nuits de X", "Directeur de production", True),
    ("entreprise_evenementielle", "Software Development", "Martin Labs", "Directeur général", False), ("entreprise_evenementielle", "?", "Martin Events", "Directeur", True),
    ("seminaire", "Cosmetics", "Crèmes Martin", "Responsable événementiel", True),
]
x = SimpleNamespace(segment="seminaire", sous_type="", organisation="Martin", fonction="", source="Drive", domaine="instagram.com", site_web="", note_source="", email="lea@instagram.com")
assert raison_archivage(x, "autre", set()), "l'outil de recherche a deviné l'adresse sur le domaine d'un réseau social"
for seg, secteur, societe, titre, garde in SECTEURS:
    x = SimpleNamespace(segment=seg, sous_type=secteur, organisation=societe, fonction=titre, source="Drive : fichier de personnes", domaine="x.fr", site_web="", note_source=f"secteur LinkedIn : {secteur}", email="a@x.fr")
    assert (raison_archivage(x, "nominative", set()) == "") == garde, (seg, secteur, societe, titre)
ACCENTS = [("GÃ©rante", "Gérante"), ("Chef dâ€™Ã©dition Ã\xa0 Paris", "Chef d’édition à Paris"), ("Château L'Âge d'Or – ÉTÉ", "Château L'Âge d'Or – ÉTÉ"), ("CÅ“ur", "Cœur")]
for brut, attendu in ACCENTS:
    assert R(nom=brut)["nom"] == attendu, R(nom=brut)["nom"]
GENS = ["Léa Morel", "Paul Petit", "Anne Roy", "Marc Leroy", "Zoé Blanc", "Luc Garnier", "Eva Simon", "Hugo Faure"]
def en_face(*mails):  # à qui le fichier attribue chaque adresse, une fois corrigé
    f = pd.DataFrame({"email": list(mails) + [""] * (len(GENS) - len(mails)), "firstName": [g.split()[0] for g in GENS], "lastName": [g.split()[1] for g in GENS]})
    return [f"{x.firstName} {x.lastName}".strip() for x in remis_en_face(f, "email").itertuples()]
MAILS = ["lea.morel@a.fr", "ppetit@b.fr", "a.roy@c.fr", "mleroy@d.fr", "zoe.blanc@e.fr", "l.garnier@f.fr", "eva@g.fr", "hugo.faure@h.fr"]
assert en_face(*MAILS) == GENS
assert en_face(*MAILS[:2], *MAILS[3:]) == GENS[:2] + GENS[3:], "l'adresse d'Anne supprimée : les suivantes sont remontées d'une ligne"
assert en_face(MAILS[0], "contact@b.fr", *MAILS[2:]) == GENS, "adresse sans nom, entre deux lignes justes"
assert en_face(MAILS[0], "contact@b.fr", *MAILS[3:]) == ["Léa Morel", ""] + GENS[3:], "à l'endroit du décalage : on ne sait plus à qui elle est"
assert en_face("x@a.fr", "y@b.fr", "z@c.fr", "zoe.blanc@e.fr") == [""] * 4, "fichier sans rapport : aucun nom"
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
LIEUX = [("1", "Mairie A", "A", "77000", 1, "a.fr"), ("1", "Mairie A", "A", "77000", 2, "a.fr"), ("2", "Château", "", "95780", 1, "x.fr"), ("3", "Château", "", "95780", 2, "y.fr"),
         ("4", "Château", "B", "95000", 1, "z.fr"), ("5", "", "", "95780", 1, "v.fr"), ("6", "", "", "95780", 2, "w.fr"),
         # 7 : prestataire du lieu 8, dont la directrice est rangée sous un autre nom ; 9 : sa meilleure personne d'abord
         ("7", "Domaine de Martin", "", "78000", 1, "agence.com"), ("8", "Domaine de Martin", "", "78000", 2, "domainemartin.fr"), ("8", "Établissement public", "", "", 1, "domainemartin.fr"),
         ("9", "Durand", "C", "28000", 1, "orange.fr"), ("9", "Durand", "C", "28000", 2, "durand.fr"),
         # 10 et 11 : un théâtre et son festival, même domaine donc un seul message, au meilleur contact ; 12 et 13 : deux mairies d'une même intercommunalité
         ("10", "Théâtre du Lac", "D", "45000", 1, "theatredulac.fr"), ("11", "Festival du Lac", "E", "45100", 1, "theatredulac.fr"),
         ("12", "Mairie - F", "F", "51000", 1, "interco.fr"), ("13", "Mairie - G", "G", "51100", 1, "interco.fr")]
d = une_par_structure(pd.DataFrame(LIEUX, columns=["structure_id", "company", "city", "zipCode", "rang_structure", "email"]).assign(
    email=lambda x: "a@" + x["email"], score=lambda x: ["100" if i == "11" else "95" for i in x["structure_id"]],
    segment=lambda x: ["Mairie" if c.startswith("Mairie") else "Festival" for c in x["company"]]))
assert sorted(d["structure_id"], key=int) == ["1", "2", "4", "5", "6", "8", "9", "11", "12", "13"], list(d["structure_id"])
assert set(d["rang_structure"][d["structure_id"].isin(["1", "8", "9"])]) == {1}, d
# Mairies : l'annuaire de l'État remplace la piscine, une vieille adresse, la police ou la boîte d'une autre commune ; le service culture et
# les élus gardent leur adresse ; une commune absente de l'export est ajoutée, une commune fusionnée retirée ; rien d'autre ne bouge.
def ligne(k, email, sources="Annuaire de l'administration (service-public.fr)", rang=2, statut="valide"):
    return {"org_id": f"mairie:{k}", "email": email, "segment": "mairie", "sources": sources, "actif": True, "verif_statut": statut, "rang_structure": rang, "organisation": f"Mairie - {k}",
            "ville": k, "score_ciblage": 95} | dict.fromkeys(["prenom", "nom", "civilite", "fonction", "cp", "departement", "region", "telephone", "site_web", "population", "elu_culture"], "")
base = pd.DataFrame([ligne(k, f"mairie@{k}.fr") for k in "abcdefg"] + [ligne("h", "mairie@h.fr", statut="risque"), ligne("i", "service-etat-civil@i.fr"),
                     ligne("i", "dpd@i.fr", "Drive", 1), ligne("i", "communication@i.fr", "Drive", 3), ligne("i", "vie.associative@i.fr", "Drive", 4)])
RETENUES = [  # structure, type, email, intitulé, adresses attendues pour cette structure
    ("mairie:a", "Mairie", "60regiespiscine@a.fr", "Maire (destinataire de l'adresse générique)", ["mairie@a.fr"]), ("mairie:b", "Mairie", "culture@b.fr", "", ["culture@b.fr"]),
    ("mairie:c", "Mairie", "policemunicipale@c.fr", "", ["mairie@c.fr"]), ("mairie:d", "Mairie", "c.dupont@d.fr", "Maire de D", ["c.dupont@d.fr"]),
    ("mairie:e", "Mairie", "culturel@f.fr", "", ["mairie@e.fr"]), ("mairie:g", "Mairie", "m.durand@g.fr", "Adjointe à l'enfance", ["mairie@g.fr"]),
    ("mairie:h", "Mairie", "mairie.h@orange.fr", "Maire (destinataire de l'adresse générique)", ["mairie.h@orange.fr"]), ("mairie:i", "Mairie", "dpd@i.fr", "", ["communication@i.fr"]),
    ("nom:mairie|77120", "Mairie", "mairie.ancienne@wanadoo.fr", "", []), ("z", "Camping", "piscine@z.fr", "", ["piscine@z.fr"]),
]
d = adresses_officielles(pd.DataFrame([{"structure_id": s, "segment": g, "email": e, "title": t, "conseil": "x", "evenement": "y"} for s, g, e, t, _ in RETENUES]), base)
assert d.groupby("structure_id")["email"].agg(list).to_dict() == {**{s: v for s, *_, v in RETENUES if v}, "mairie:f": ["mairie@f.fr"]}, d[["structure_id", "email"]]
assert set(d["conseil"]) == {"x"} and set(d["evenement"]) == {"y"}
C = pd.DataFrame([("77288", "Melun", "77000", 1.0, "77"), ("75056", "Paris", "75001", 2.0, "75"), ("45234", "Saint-Denis", "45550", 3.0, "45"), ("93066", "Saint-Denis", "93200", 4.0, "93"), ("55039", "Beaumont-en-Verdunois", "", 5.0, "55")],
                 columns=["insee", "nom", "cp", "lat", "dep"]).assign(lon=0.0, pop=1)
VILLES = [("93066", "", "", "93"), ("", "77000", "", "77"), ("", "", "PARIS 8e Arrondissement", "75"), ("", "", "Saint-Denis", ""), ("", "45550", "St Denis", "45"), ("", "", "", ""),
          ("", "", "Paris", "77", "Ville de Melun"), ("", "", "Paris", "77", "Mairie - Melun"), ("", "", "Paris", "", "Mairie")]  # INSEE, code postal, ville (celle de la personne), département, mairie
d = situe(pd.DataFrame([{"code_insee": i, "cp": p, "zipCode": "", "city": v, "segment": "Mairie" if m else "Festival", "company": "".join(m), "cp_structure": ""} for i, p, v, _, *m in VILLES]), C)
assert list(d["dep"].fillna("")) == [x[3] for x in VILLES], d
COLLEGUES = [("Saint-Denis", "93200", "93"), ("Greater Paris Metropolitan Region", "77000", "77"), ("", "77000", "77"), ("Paris", "77000", "75"), ("Saint-Denis", "77000", ""), ("Chicago", "77000", "")]
d = situe(pd.DataFrame([{"code_insee": "", "cp": "", "zipCode": "", "city": v, "segment": "Festival", "company": "", "cp_structure": p} for v, p, _ in COLLEGUES]), C)
assert list(d["dep"].fillna("")) == [x[2] for x in COLLEGUES], "sans code postal : celui d'un collègue, si la ville est la même ou vague"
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
print("ok", len(CAS) + 8 + len(COLLEGUES) + len(SECTEURS) + len(ACCENTS) + len(SALUTATIONS) + 1 + len(COMITES) + len(COMMUNES) + len(LIEUX) + len(RETENUES) + 1 + len(VILLES) + len(ORIGINES), "cas")
