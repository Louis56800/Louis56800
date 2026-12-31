#!/usr/bin/env python3
"""Modèle public de contrat de cession : site/assets/modeles/contrat-cession-spectacle.docx puis .pdf.

À relancer après un changement du texte : python3 outils/modele-contrat.py   (paquet python-docx et LibreOffice)
"""
import datetime
import pathlib
import subprocess
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

DOSSIER = pathlib.Path(__file__).resolve().parent.parent / 'site/assets/modeles'
P = 'LE PRODUCTEUR'
O = 'L\'ORGANISATEUR'
ARTICLES = [
    ('Objet', [f'{P} cède à {O} le droit d\'exploitation du spectacle « [titre] », créé par [auteur ou compagnie], pour [nombre] représentation(s).']),
    ('Date, lieu et horaires', ['Date : [date]. Lieu : [nom et adresse].', 'Arrivée de l\'équipe : [heure]. Début : [heure]. Durée : [minutes].', 'En plein air, solution de repli couverte : [lieu, ou « aucune »].']),
    ('Prix', [f'{O} verse au {P[3:]} la somme de [montant] € [HT, plus TVA au taux de … % / net, avec la mention qui dispense de TVA].', 'Ce prix comprend les salaires et les cotisations des artistes et des techniciens.']),
    ('Voyages, repas et hébergement', ['Voyages : [compris / en plus : montant]. Repas : [compris / fournis par l\'organisateur]. Hébergement : [compris / fourni par l\'organisateur / sans objet].']),
    ('Paiement', ['Virement dans les 30 jours après la représentation, sur facture. [Pour une collectivité : facture déposée sur Chorus Pro, service …, engagement …]', 'Acompte : [aucun / montant et date].', '[Pénalités de retard : taux et indemnité forfaitaire de 40 € prévus par la loi.]']),
    ('Technique et accueil', [f'La fiche technique est jointe au contrat. {O} signale toute difficulté au moins 15 jours avant la date.', f'{O} fournit : [électricité, scène, son, lumière, loge, stationnement]. Personne présente sur place : [nom et téléphone].']),
    ('Ce que fait le producteur', [f'{P} fournit le spectacle, en est responsable sur le plan artistique et emploie les artistes et les techniciens. Il déclare et paie les salaires et les cotisations.']),
    ('Ce que fait l\'organisateur', [f'{O} fournit le lieu en ordre de marche, accueille le public et assure la sécurité. Il obtient les autorisations nécessaires.', 'Il déclare la représentation aux sociétés d\'auteurs (Sacem, SACD) et paie les droits.']),
    ('Assurances', [f'{P} assure sa responsabilité civile professionnelle et son matériel. {O} assure sa responsabilité civile et le lieu. Chacun fournit son attestation sur demande.']),
    ('Annulation et report', ['Toute annulation se fait par écrit.', 'Si l\'organisateur annule, il verse : [… % du prix de … à … jours avant la date ; … % à moins de … jours].', 'Si le producteur annule, il [rembourse les sommes reçues et propose une autre date].', 'Un report accepté par écrit par les deux parties remplace l\'annulation.']),
    ('Force majeure, pluie et interdiction', ['Aucune indemnité n\'est due en cas de force majeure au sens de l\'article 1218 du Code civil.', 'Pluie ou vent rendant le spectacle dangereux, sans repli couvert : [report / annulation, et qui paie les frais engagés].', 'Interdiction par arrêté du maire ou du préfet : [date de report : … / part du prix due : … %].']),
    ('Images', ['Photos et extraits de moins de trois minutes : [autorisés pour la communication de l\'organisateur / interdits sans accord écrit]. Tout autre enregistrement demande un accord écrit.']),
    ('Litiges', ['Le contrat suit le droit français. Les parties cherchent d\'abord un accord amiable. À défaut, le tribunal compétent est saisi.']),
]


def variable(par, texte):
    """Écrit le texte ; ce qui est entre crochets est surligné, car à remplir."""
    reste = texte
    while '[' in reste:
        avant, suite = reste.split('[', 1)
        champ, reste = suite.split(']', 1)
        par.add_run(avant)
        r = par.add_run(f'[{champ}]')
        fond = OxmlElement('w:shd')
        for k, v in (('val', 'clear'), ('color', 'auto'), ('fill', 'FFF0C2')):
            fond.set(qn(f'w:{k}'), v)
        r._r.get_or_add_rPr().append(fond)
    par.add_run(reste)


d = Document()
s = d.sections[0]
s.page_width, s.page_height = Cm(21), Cm(29.7)
s.left_margin = s.right_margin = Cm(2.2)
s.top_margin = s.bottom_margin = Cm(2)
n = d.styles['Normal']
n.font.name, n.font.size = 'Arial', Pt(10.5)
n.paragraph_format.space_after = Pt(5)
for nom, taille in (('Title', 20), ('Heading 1', 12)):
    t = d.styles[nom]
    t.font.name, t.font.size, t.font.bold, t.font.color.rgb = 'Arial', Pt(taille), True, RGBColor(0x1e, 0x17, 0x11)
    t.element.rPr.rFonts.attrib.clear()
    t.element.rPr.rFonts.set(qn('w:ascii'), 'Arial')
    t.element.rPr.rFonts.set(qn('w:hAnsi'), 'Arial')
d.styles['Heading 1'].paragraph_format.space_before = Pt(11)
d.styles['Heading 1'].paragraph_format.space_after = Pt(3)
d.styles['Normal'].element.get_or_add_rPr().append(OxmlElement('w:lang'))
d.styles['Normal'].element.rPr.find(qn('w:lang')).set(qn('w:val'), 'fr-FR')

d.add_paragraph('Contrat de cession du droit d\'exploitation d\'un spectacle', 'Title')
variable(d.add_paragraph(), 'Remplacez chaque passage entre [crochets], puis supprimez cette phrase. Ce modèle convient à une cession simple en France ; il ne remplace pas l\'avis d\'un juriste.')
d.add_heading('Entre', 1)
variable(d.add_paragraph(), f'{P} : [nom, forme juridique], [adresse], SIRET [numéro], code APE [code], licence d\'entrepreneur de spectacles n° [numéro, catégorie 2], représenté par [nom et qualité].')
variable(d.add_paragraph(), f'{O} : [nom, forme juridique], [adresse], SIRET [numéro], représenté par [nom et qualité], licence éventuelle n° [numéro].')
for i, (titre, lignes) in enumerate(ARTICLES, 1):
    d.add_heading(f'{i}. {titre}', 1)
    for x in lignes:
        variable(d.add_paragraph(), x)
fin = d.add_paragraph()
fin.paragraph_format.space_before = Pt(14)
fin.paragraph_format.keep_with_next = True
variable(fin, 'Fait à [ville], le [date], en deux exemplaires.')
tab = d.add_table(1, 2)
for c, qui in zip(tab.rows[0].cells, (P, O)):
    variable(c.paragraphs[0], f'Pour {qui}\n[nom, qualité et signature]')
pied = s.footer.paragraphs[0]
pied.alignment = WD_ALIGN_PARAGRAPH.CENTER
pied.add_run('Modèle gratuit proposé par CREANYX : creanyx.fr/modele-contrat-cession-spectacle').font.size = Pt(8)
d.core_properties.title = 'Modèle de contrat de cession de spectacle'
d.core_properties.author = 'CREANYX'
d.core_properties.created = d.core_properties.modified = datetime.datetime(2026, 12, 31)

DOSSIER.mkdir(parents=True, exist_ok=True)
f = DOSSIER / 'contrat-cession-spectacle.docx'
d.save(f)
subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', str(DOSSIER), str(f)], check=True, stdout=subprocess.DEVNULL)
