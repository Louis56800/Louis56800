"""Modèles de demande RGPD : art. 15 (accès), 17 (effacement), 21 (opposition)."""

FR = """Objet : Demande d'effacement de mes données personnelles (art. 17 RGPD) et d'opposition (art. 21)

Madame, Monsieur, Délégué à la protection des données,

Je vous demande, sur le fondement des articles 17 et 21 du Règlement (UE) 2016/679 (RGPD), de supprimer l'ensemble des données personnelles me concernant que vous détenez ou traitez, et de cesser toute prospection, vente, location ou partage de ces données.

Identifiants permettant de me retrouver :
{identifiers}

Je vous demande également, au titre de l'article 15, de me confirmer si des données me concernant sont traitées, d'en préciser la source, et de m'indiquer les tiers auxquels elles ont été communiquées, afin que l'effacement soit répercuté à ces destinataires (art. 19).

Conformément à l'article 12.3, je vous remercie de me répondre sous un mois. Si vous avez un doute raisonnable sur mon identité, merci de m'indiquer le moyen le moins intrusif de la confirmer ; je ne joindrai pas de pièce d'identité sans votre demande motivée.

À défaut de réponse satisfaisante, je saisirai la CNIL ou l'autorité de contrôle compétente.

Cordialement,
{full_name}
"""

EN = """Subject: Erasure request (GDPR Art. 17) and objection to processing (Art. 21)

Dear Data Protection Officer,

Under Articles 17 and 21 of Regulation (EU) 2016/679 (GDPR), I request that you erase all personal data you hold or process about me, and stop any marketing, sale, rental or sharing of this data.

Identifiers to locate my records:
{identifiers}

Under Article 15, please also confirm whether you process my data, state its source, and list the third parties it was disclosed to, so that erasure can be passed on to them (Art. 19).

Per Article 12(3), please reply within one month. If you have reasonable doubts about my identity, tell me the least intrusive way to verify it; I will not attach ID documents unless you justify the request.

Failing a satisfactory answer, I will lodge a complaint with the competent supervisory authority.

Kind regards,
{full_name}
"""

CCPA = """Subject: Request to Delete and Opt-Out of Sale/Sharing (CCPA/CPRA)

To the Privacy Team,

I request that you delete all personal information you hold about me, and opt me out of any sale or sharing of my personal information. I also ask you to confirm the categories of data held and to notify service providers and third parties to whom it was disclosed.

Identifiers to locate my records:
{identifiers}

Please confirm completion within 45 days. If you need to verify my identity, tell me the minimum information required.

Sincerely,
{full_name}
"""


def render(profile, lang="fr"):
    ids = []
    for k, label in (("emails", "Email"), ("phones", "Téléphone" if lang == "fr" else "Phone"),
                     ("addresses", "Adresse" if lang == "fr" else "Address")):
        for v in profile.get(k, []):
            ids.append(f"  - {label} : {v}")
    for n in profile.get("aliases", []):
        ids.append(f"  - {'Autre nom' if lang == 'fr' else 'Also known as'} : {n}")
    if profile.get("birthdate"):
        ids.append(f"  - {'Date de naissance' if lang == 'fr' else 'Date of birth'} : {profile['birthdate']}")
    t = {"fr": FR, "en": EN, "ccpa": CCPA}[lang]
    full = f"{profile['first_name']} {profile['last_name']}"
    body = t.format(identifiers="\n".join(ids), full_name=full)
    subject, _, rest = body.partition("\n\n")
    return subject.split(":", 1)[1].strip(), rest.strip()
