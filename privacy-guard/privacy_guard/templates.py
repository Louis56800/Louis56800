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


FR_PREV = """Objet : Demande préventive — accès (art. 15), effacement (art. 17), opposition à la prospection (art. 21) — RGPD

Madame, Monsieur, Délégué à la protection des données,

Je ne sais pas si vous traitez des données me concernant. Sur le fondement du RGPD, je vous demande :
1. (art. 15) de me confirmer si vous traitez des données personnelles me concernant, et le cas échéant d'en fournir une copie, de préciser leur origine (source), leurs finalités et les destinataires ;
2. (art. 17) d'effacer l'ensemble de ces données, et de ne pas en recréer ;
3. (art. 21) de cesser toute prospection, vente, location ou partage de ces données ;
4. (art. 19) de notifier cet effacement aux destinataires auxquels vous les avez communiquées.

Identifiants permettant de me retrouver :
{identifiers}

Si vous ne détenez aucune donnée me concernant, merci de me le confirmer. Conformément à l'article 12.3, je vous remercie de me répondre sous un mois. Si vous avez un doute raisonnable sur mon identité, indiquez-moi le moyen le moins intrusif de la confirmer ; je ne joindrai pas de pièce d'identité sans demande motivée.

À défaut de réponse satisfaisante, je saisirai la CNIL ou l'autorité de contrôle compétente.

Cordialement,
{full_name}
"""

EN_PREV = """Subject: Preventive request — access (Art. 15), erasure (Art. 17), objection to marketing (Art. 21) — GDPR

Dear Data Protection Officer,

I do not know whether you process data about me. Under the GDPR, I request that you:
1. (Art. 15) confirm whether you process personal data about me and, if so, provide a copy and state its source, purposes and recipients;
2. (Art. 17) erase all such data and not recreate it;
3. (Art. 21) stop any marketing, sale, rental or sharing of this data;
4. (Art. 19) notify the recipients of this erasure.

Identifiers to locate my records:
{identifiers}

If you hold no data about me, please confirm this. Per Article 12(3), please reply within one month. If you have reasonable doubts about my identity, tell me the least intrusive way to verify it; I will not attach ID documents unless you justify the request.

Failing a satisfactory answer, I will lodge a complaint with the competent supervisory authority.

Kind regards,
{full_name}
"""


def render(profile, lang="fr", preventive=False):
    ids = []
    for k, label in (("emails", "Email"), ("phones", "Téléphone" if lang == "fr" else "Phone"),
                     ("addresses", "Adresse" if lang == "fr" else "Address")):
        for v in profile.get(k, []):
            ids.append(f"  - {label} : {v}")
    for n in profile.get("aliases", []):
        ids.append(f"  - {'Autre nom' if lang == 'fr' else 'Also known as'} : {n}")
    if profile.get("birthdate"):
        ids.append(f"  - {'Date de naissance' if lang == 'fr' else 'Date of birth'} : {profile['birthdate']}")
    t = ({"fr": FR_PREV, "en": EN_PREV, "ccpa": EN_PREV} if preventive else {"fr": FR, "en": EN, "ccpa": CCPA})[lang]
    full = f"{profile['first_name']} {profile['last_name']}"
    body = t.format(identifiers="\n".join(ids), full_name=full)
    subject, _, rest = body.partition("\n\n")
    return subject.split(":", 1)[1].strip(), rest.strip()
