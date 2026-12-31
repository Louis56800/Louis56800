#!/usr/bin/env python3
"""Observatoire des prix : chiffres des pages /observatoire-prix-spectacles/ et /prix-feu-artifice/.

À relancer une fois par an. Télécharger le fichier Parquet de
https://www.data.gouv.fr/datasets/donnees-essentielles-de-la-commande-publique-consolidees-format-tabulaire
puis : python3 observatoire.py decp.parquet   (paquets pandas et pyarrow)
"""
import sys
import pandas as pd

COLONNES = ['uid', 'acheteur_nom', 'titulaire_nom', 'objet', 'montant', 'codeCPV', 'dureeMois', 'offresRecues', 'dateNotification',
            'acheteur_departement_code', 'acheteur_population', 'acheteur_categorie', 'donneesActuelles']
FEU = r"feux? d.? ?artifice|(?:spectacles?|tirs?|prestations?) pyrotechni"
HORS_FEU = 'munition|défense|airbag|militaire|désamor|cartouche|dépollution|contrôle technique|diagnostic|déchets|sécurisation|drone'
HORS_SPECTACLE = 'travaux|maîtrise|construction|gardiennage|sécuri|nettoy|location|fourniture|patinoire|manège|chalet|illumination|artifice|pyro|garde-corps|mission|accompagnement|structuration'
AUTRES = {'Spectacle de drones': (r'drones?.{0,25}(?:spectacle|lumineu|show)|spectacle.{0,25}drones?', 'artifice|pyro|travaux|formation|inspection'),
          'Son et lumière, projections': (r'son et lumi|mapping|vid[ée]oprojection', HORS_SPECTACLE + '|drone'),
          'Déambulations et arts de la rue': (r'arts de la rue|d[ée]ambulation|spectacles? de rue|fanfare', HORS_SPECTACLE + '|mapping')}


def seul(x):
    """Un contrat publié deux fois (même acheteur, même titulaire, même montant, même jour) compte une fois."""
    return x.drop_duplicates('uid').drop_duplicates(['acheteur_nom', 'titulaire_nom', 'montant', 'jour'])


def resume(s):
    """Nombre, premier quart, milieu, troisième quart, arrondis à 100 €."""
    return [len(s)] + [int(round(v, -2)) for v in s.quantile([.25, .5, .75])]


if __name__ == '__main__':
    d = pd.read_parquet(sys.argv[1], columns=COLONNES)
    d['jour'] = pd.to_datetime(d.dateNotification, errors='coerce')
    for c in ('montant', 'dureeMois', 'offresRecues', 'acheteur_population'):
        d[c] = pd.to_numeric(d[c], errors='coerce')
    # un contrat d'un an ou moins : le montant est celui d'une seule édition
    d = d[d.donneesActuelles.astype(str).str.lower().isin(['true', '1', 'oui']) & (d.jour >= '2023-01-01') & d.montant.between(1000, 1e6) & (d.dureeMois <= 12)]
    objet = d.objet.fillna('').str.lower()
    feu = seul(d[(objet.str.contains(FEU) | d.codeCPV.fillna('').str.startswith('92360')) & ~objet.str.contains(HORS_FEU)])
    print('Feux d’artifice', resume(feu.montant), feu.jour.min().date(), feu.jour.max().date())
    communes = feu[feu.acheteur_categorie.astype(str).str.startswith('Commune')]
    print('dont communes', resume(communes.montant))
    for tranche, g in communes.groupby(pd.cut(communes.acheteur_population, [0, 5000, 10000, 20000, 50000, 100000, 5e6]), observed=False):
        print('  ', tranche, resume(g.montant) if len(g) else 0)
    offres = feu.offresRecues[feu.offresRecues > 0]
    print('une seule offre :', round((offres == 1).mean() * 100), '% de', len(offres))
    print('signés en mai et juin :', round(feu.jour.dt.month.isin([5, 6]).mean() * 100), '%')
    for nom, (oui, non) in AUTRES.items():
        x = seul(d[objet.str.contains(oui) & ~objet.str.contains(non)])
        print(nom, resume(x.montant))
