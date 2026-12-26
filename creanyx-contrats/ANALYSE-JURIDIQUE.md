# Analyse des contrats existants et améliorations apportées

Contrats étudiés : I-TRACING, SOMNIRA (Bal de l'Éclipse), Association Cowprod&Cie, Mairie de Pensol, Mairie de Chéronnac.

> Cette analyse n'est pas un conseil juridique. Faites relire le modèle (`app/js/contract.js`) une fois par un avocat ou par votre syndicat professionnel (par exemple le PROFEDIM ou le SYNAVI, qui proposent des contrats types).

## 1. Erreurs relevées dans les contrats actuels

| Problème | Exemple | Correction dans l'outil |
|---|---|---|
| Jours de la semaine faux | « SAMEDIE 27 septembre 2026 » (c'est un dimanche), « Lundi 25 octobre 2026 » (dimanche), « Lindi » | Date de rédaction calculée automatiquement |
| Code postal incohérent | Pensol : 84440 en en-tête, 87440 dans le corps | Une seule saisie, réutilisée partout |
| Fautes qui changent le sens | « L'ORGANISATEUR **nous** pourra arguer » au lieu de « ne pourra », « D'eux-mêmes » | Clause réécrite |
| Chorus proposé à des clients privés | SOMNIRA, I-TRACING | Chorus Pro mentionné seulement pour les organismes publics |
| Clauses présentes dans certains contrats seulement | Annulation par CREANYX, obligations logistiques | Clauses générées de manière systématique |
| Montant non sécurisé | « 550€ », « 550，00€ » | Montant formaté et écrit en lettres |

## 2. Améliorations juridiques intégrées

1. **Licences d'entrepreneur de spectacles** : cat. 2 (PLATESV-D-2024-001109) et cat. 3 (PLATESV-D-2024-001110) figurent désormais sur chaque contrat. Les récépissés datent du 12/02/2024 : une licence est valable 5 ans, pensez à la renouveler avant **février 2029**.
2. **Clause employeur** (la plus importante) : l'ancien texte demandait à l'Acheteur de vérifier les assurances des artistes. Dans un contrat de cession, c'est le producteur (CREANYX) qui est l'employeur du plateau : il paie salaires et cotisations. Clause réécrite dans ce sens, avec une garantie quand une compagnie partenaire joue (Arthus Spectacle, etc.).
3. **TVA** : mention « TVA non applicable, article 293 B du CGI » (franchise en base). Le seuil pour les prestations de services est d'environ 37 500 € de chiffre d'affaires annuel : vérifiez le montant en vigueur avec votre comptable. Si vous le dépassez, il faudra passer en HT + TVA (taux réduit de 5,5 % pour la plupart des cessions de spectacles vivants).
4. **Pénalités de retard** : les 10 % par mois sont supprimés, car un juge pourrait les réduire et ils sont illégaux pour une collectivité. À la place :
   - privé et associations : taux BCE + 10 points et **indemnité forfaitaire de 40 €** (obligatoire, art. L. 441-10 du Code de commerce) ;
   - public : délai légal de 30 jours, intérêts moratoires (BCE + 8 points) et 40 € (Code de la commande publique), facture sur **Chorus Pro** (obligatoire).
5. **Tribunal compétent** : une clause désignant le tribunal de commerce n'est valable qu'entre commerçants.
   - entreprise : tribunal de commerce de Vannes ;
   - association : juridiction compétente de droit commun ;
   - public : tribunal administratif.

   Une phase amiable de 30 jours est ajoutée dans les trois cas.
6. **Annulation progressive** : au lieu du « tout ou rien », un barème réglable (par défaut 0 % au-delà de 30 jours, 50 % entre 30 et 15 jours, 100 % à moins de 15 jours), avec les dates calculées. Le report est prévu par avenant, sans indemnité.
7. **Modification par avenant écrit** : cela correspond au nouveau circuit de l'outil (demande du client → nouvelle version → nouvelle signature).
8. **Force majeure** : définition de l'article 1218 du Code civil. La grève ou la pénurie d'essence ne sont plus citées automatiquement, alors qu'elles se retournaient souvent contre vous. La maladie d'un artiste indispensable est assimilée à de la force majeure à condition d'être justifiée. La règle des intempéries en plein air est précisée.
9. **Captation et image** : option « photos et vidéos courtes autorisées pour la communication de l'organisateur, avec mention © CREANYX » ou interdiction totale.
10. **Nouveaux articles** : conditions techniques et accueil (loges, stationnement, interlocuteur sur place), défraiements détaillés, sécurité du lieu recevant du public, SACEM/SACD, mention « Production CREANYX », données personnelles (RGPD), clause d'intégralité, signature électronique (art. 1366-1367 du Code civil).
11. **Pas d'acompte**, conformément aux usages du métier, et c'est écrit noir sur blanc.
12. **Interdiction par les autorités** (facultatif, rubrique 6 du formulaire) : sans ce choix, un arrêté est un cas de force majeure et le client ne doit rien. Deux suites peuvent être écrites à la signature : une date de report au même prix, ou l'annulation avec un pourcentage du prix pour les frais déjà engagés. Chacune peut viser une seule partie, par exemple le feu d'artifice : le reste a lieu. Pour une commune, le report est rédigé comme une clause de réexamen (art. R. 2194-1 du Code de la commande publique), et le pourcentage doit rester proche des frais réels. À faire relire par votre conseil avant le premier contrat important.

## 3. Points à vérifier de votre côté

- **Adresse du siège** : vos contrats indiquent *Ploërmel*, mais le Kbis et les récépissés de licence indiquent *Taupont* (même code postal 56800). Mettez l'adresse du Kbis dans *Réglages* : elle doit être identique partout.
- **E-mail et téléphone** de CREANYX : ils sont vides par défaut, à renseigner dans *Réglages* s'ils doivent apparaître.
- **Assurance RC professionnelle** : le contrat indique que CREANYX en a une. Vérifiez qu'elle couvre bien les prestations d'animation et les compagnies partenaires.
- **Valeur de la signature** : c'est une « signature électronique simple » au sens d'eIDAS, avec dossier de preuve. Elle suffit pour ce type de contrat. Pour des montants importants, on pourra ajouter plus tard une vérification par code envoyé par e-mail.
