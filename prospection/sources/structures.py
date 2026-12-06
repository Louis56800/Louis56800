"""Structures cibles connues par les registres publics, avec ou sans email.

Sert à deux choses :
  - la liste « à compléter » : structures ciblées dont on n'a encore aucun email (téléphone, site, adresse) ;
  - les cibles de l'OSINT : sites web officiels à lire pour y trouver les contacts publiés.

Chaque fonction `structures_*` renvoie un DataFrame avec les colonnes de COLS_STRUCT.
Pour ajouter un registre : écrire une fonction ici et l'ajouter à REGISTRES (en bas).
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import pandas as pd

from charger import _json_list, cp_fmt, rd_csv, tel_fmt

COLS_STRUCT = ["org_id", "organisation", "segment", "sous_type", "adresse", "cp", "ville", "code_insee",
               "telephone", "site_web", "capacite", "registre"]


def _h(*parts) -> str:
    return hashlib.md5("|".join(str(p) for p in parts).encode()).hexdigest()[:10]


def _df(rows) -> pd.DataFrame:
    return pd.DataFrame(rows, columns=COLS_STRUCT).fillna("")


def structures_annuaire(raw: Path) -> pd.DataFrame:
    """Mairies et intercommunalités (annuaire de l'administration)."""
    rows = []
    for x in json.load(open(raw / "open" / "annuaire_admin.json")):
        types = [p.get("type_service_local") for p in _json_list(x.get("pivot"))]
        t = "mairie" if "mairie" in types else "epci" if "epci" in types else None
        if not t:
            continue
        adr = (_json_list(x.get("adresse")) or [{}])[0]
        insee = x.get("code_insee_commune") or ""
        rows.append({
            "org_id": f"mairie:{insee}" if t == "mairie" and insee else f"sp:{x.get('id')}",
            "organisation": x.get("nom", ""), "segment": "mairie" if t == "mairie" else "interco",
            "sous_type": "Mairie" if t == "mairie" else "Intercommunalité",
            "adresse": " ".join(filter(None, [adr.get("numero_voie"), adr.get("complement1")])),
            "cp": cp_fmt(adr.get("code_postal")), "ville": adr.get("nom_commune", ""), "code_insee": insee,
            "telephone": tel_fmt((_json_list(x.get("telephone")) or [{}])[0].get("valeur", "")),
            "site_web": (_json_list(x.get("site_internet")) or [{}])[0].get("valeur", ""),
            "registre": "Annuaire de l'administration"})
    return _df(rows)


def structures_hebergements(raw: Path) -> pd.DataFrame:
    """Hébergements classés (Atout France) : campings 3-5★, villages de vacances, parcs résidentiels, hôtels 4-5★."""
    d = rd_csv(raw / "open" / "hebergements_classes.csv", sep=";", dtype=str)
    rows = []
    for _, x in d.iterrows():
        typ, cl = x["TYPOLOGIE ÉTABLISSEMENT"], x["CLASSEMENT"]
        etoiles = int(re.search(r"\d", cl).group(0)) if re.search(r"\d", cl) else 0
        if typ == "CAMPING" and etoiles >= 3:
            seg, cap = "camping", x["NOMBRE D'EMPLACEMENTS"]
        elif typ in ("VILLAGE DE VACANCES", "PARC RÉSIDENTIEL DE LOISIRS"):
            seg, cap = "camping", x["CAPACITÉ D'ACCUEIL (PERSONNES)"]
        elif typ == "HÔTEL DE TOURISME" and etoiles >= 4:
            seg, cap = "hotel_luxe", x["NOMBRE DE CHAMBRES"]
        else:
            continue
        cp = cp_fmt(x["CODE POSTAL"])
        rows.append({"org_id": f"heb:{_h(x['NOM COMMERCIAL'], cp)}", "organisation": x["NOM COMMERCIAL"].title(),
                     "segment": seg, "sous_type": f"{typ.title()} {cl}".strip(), "adresse": x["ADRESSE"], "cp": cp,
                     "ville": x["COMMUNE"].title(), "site_web": x["SITE INTERNET"] if x["SITE INTERNET"] != "-" else "",
                     "capacite": cap if cap != "-" else "", "registre": "Hébergements classés (Atout France)"})
    return _df(rows)


def structures_musees(raw: Path) -> pd.DataFrame:
    d = rd_csv(raw / "open" / "museofile.csv", sep="|", dtype=str)
    rows = [{"org_id": f"museo:{x['Identifiant']}", "organisation": x["Nom_officiel"], "segment": "musee",
             "sous_type": "Musée de France", "adresse": x["Adresse"], "cp": cp_fmt(x["Code_postal"]), "ville": x["Ville"],
             "telephone": tel_fmt(x["Telephone"]), "site_web": x["URL"], "registre": "Muséofile (Musées de France)"}
            for _, x in d.iterrows()]
    return _df(rows)


def structures_festivals(raw: Path) -> pd.DataFrame:
    d = rd_csv(raw / "open" / "festivals.csv", sep=";", dtype=str, encoding="utf-8-sig")
    d.columns = [c.replace("﻿", "") for c in d.columns]
    rows = [{"org_id": f"fest:{x['Identifiant']}", "organisation": x["Nom du festival"], "segment": "festival",
             "sous_type": x["Discipline dominante"], "adresse": x["Adresse postale"],
             "cp": cp_fmt(x["Code postal (de la commune principale de déroulement)"]),
             "ville": x["Commune principale de déroulement"], "code_insee": x["Code Insee commune"],
             "site_web": x["Site internet du festival"], "registre": "Liste des festivals (ministère de la Culture)"}
            for _, x in d.iterrows()]
    return _df(rows)


def structures_associations(raw: Path) -> pd.DataFrame:
    """Associations actives du RNA retenues par sources/rna_filtre.py (comités des fêtes, APE, unions commerciales…)."""
    p = raw / "open" / "rna_cibles.csv"
    if not p.exists():
        return _df([])
    d = rd_csv(p, dtype=str)
    st = {"comite_fetes": "Comité des fêtes / animation", "ecole": "Association de parents d'élèves / amicale laïque",
          "union_commerciale": "Union commerciale", "assoc_historique": "Association historique / reconstitution",
          "mjc": "MJC / foyer / centre social", "festival": "Association organisatrice de festival",
          "office_tourisme": "Office de tourisme / syndicat d'initiative", "convention_geek": "Association de culture geek"}
    rows = [{"org_id": f"rna:{x['rna']}", "organisation": x["titre"].strip('"').title(), "segment": x["segment"],
             "sous_type": st.get(x["segment"], ""), "adresse": x["adresse"], "cp": cp_fmt(x["cp"]),
             "ville": x["ville"].title(), "code_insee": x["code_insee"], "site_web": x["site_web"],
             "registre": "Répertoire national des associations"} for _, x in d.iterrows()]
    return _df(rows)


def structures_ehpad(raw: Path) -> pd.DataFrame:
    d = rd_csv(raw / "open" / "finess_enrichi.csv", dtype=str, low_memory=False)
    d = d[d["libcategetab"].str.contains("personnes âgées dépendantes|Résidences autonomie", case=False)]
    rows = [{"org_id": f"finess:{x['finess_et']}", "organisation": x["rs"].title(), "segment": "ehpad",
             "sous_type": "EHPAD" if "dépendantes" in x["libcategetab"] else "Résidence autonomie",
             "adresse": x["adresse_finale"], "cp": cp_fmt(x["code_postal"]), "ville": x["ville"].title(),
             "telephone": tel_fmt(x["telephone"]), "site_web": x["site_web"], "capacite": x["capacité_totale"],
             "registre": "FINESS (établissements médico-sociaux)"} for _, x in d.loc[:, ~d.columns.duplicated()].iterrows()]
    return _df(rows)


def structures_basilic(raw: Path) -> pd.DataFrame:
    """Base des lieux culturels (ministère de la Culture) : théâtres, scènes labellisées, opéras, centres culturels,
    bibliothèques. Pas d'email ni de site : utile pour la liste « à compléter »."""
    p = raw / "open" / "basilic.csv"
    if not p.exists():
        return _df([])
    d = rd_csv(p, sep=";", dtype=str, encoding="utf-8-sig")
    seg = {"Théâtre": "theatre", "Scène": "theatre", "Opéra": "theatre", "Centre culturel": "theatre",
           "Centre de création artistique": "theatre", "Centre de création musicale": "theatre",
           "Bibliothèque": "mediatheque"}
    d = d[d["Type équipement ou lieu"].isin(seg)]
    rows = [{"org_id": f"basilic:{x['Ident'] or _h(x['Nom'], x['Code Postal'])}", "organisation": x["Nom"],
             "segment": seg[x["Type équipement ou lieu"]],
             "sous_type": x["Label et appellation"] or x["Type équipement ou lieu"], "adresse": x["Adresse"],
             "cp": cp_fmt(x["Code Postal"]), "ville": x["libelle_geographique"], "code_insee": x["code_insee"],
             "capacite": x["Jauge_du_theatre"], "registre": "Basilic (lieux culturels, ministère de la Culture)"}
            for _, x in d.iterrows()]
    return _df(rows)


def structures_universites(raw: Path) -> pd.DataFrame:
    """Établissements d'enseignement supérieur (ministère) : service culturel, vie étudiante, BDE."""
    p = raw / "open" / "esr_etablissements.csv"
    if not p.exists():
        return _df([])
    d = rd_csv(p, sep=";", dtype=str)
    rows = [{"org_id": f"esr:{x['etablissement_id_paysage']}", "organisation": x["uo_lib"], "segment": "universite",
             "sous_type": x["type_d_etablissement"], "adresse": x["adresse_uai"], "cp": cp_fmt(x["code_postal_uai"]),
             "ville": x["com_nom"], "code_insee": x["com_code"], "telephone": tel_fmt(x["numero_telephone_uai"]),
             "site_web": x["url"], "registre": "Établissements d'enseignement supérieur (ministère)"}
            for _, x in d.iterrows()]
    return _df(rows)


def structures_centres_commerciaux(raw: Path) -> pd.DataFrame:
    """Centres commerciaux connus de Wikidata (nom, site officiel, commune). Liste partielle : aucun registre public
    complet des centres commerciaux n'existe."""
    p = raw / "open" / "wikidata_centres_commerciaux.csv"
    if not p.exists():
        return _df([])
    d = rd_csv(p, dtype=str).drop_duplicates("item")
    rows = [{"org_id": f"wd:{x['item'].rsplit('/', 1)[-1]}", "organisation": x["nom"][:1].upper() + x["nom"][1:],
             "segment": "centre_commercial", "sous_type": "Centre commercial", "code_insee": x["insee"],
             "site_web": x["site"], "registre": "Wikidata (centres commerciaux)"} for _, x in d.iterrows()]
    return _df(rows)


REGISTRES = [structures_annuaire, structures_hebergements, structures_musees, structures_festivals,
             structures_associations, structures_ehpad, structures_basilic, structures_universites,
             structures_centres_commerciaux]


def toutes_structures(raw: Path) -> pd.DataFrame:
    return pd.concat([f(raw) for f in REGISTRES], ignore_index=True).drop_duplicates("org_id")
