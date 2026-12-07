# Analyse d'Incogni et de ses concurrents → ce que reproduit privacy-guard

## 1. Comment fonctionne Incogni (d'après leurs pages et des tests tiers)
| Étape | Incogni | Sources |
|---|---|---|
| Mandat | Vous signez électroniquement une autorisation qui lui permet d'agir en votre nom (retrait, opposition, retrait de consentement). | [Security.org](https://www.security.org/data-removal/incogni/), [Surfshark/Incogni](https://surfshark.com/incogni) |
| Données fournies | Nom, email, parfois téléphone/adresse pour que les courtiers retrouvent votre fiche. | [Privacy.com](https://www.privacy.com/blog/what-is-incogni-data-removal-service) |
| Envoi | Démarrage < 24 h, envoi **automatique** d'emails (RGPD/CCPA…) à ~420 courtiers/sites de recherche de personnes de sa liste standard ; « suppressions personnalisées » pour d'autres sites sur les offres supérieures. | [Incogni](https://surfshark.com/incogni), [Security.org](https://www.security.org/data-removal/incogni/) |
| Répétition | Renvoi ~tous les 60 jours (courtiers publics) / 90 jours (privés), jusqu'à confirmation du courtier. | [Security.org](https://www.security.org/data-removal/incogni/) |
| Suivi | Tableau de bord par courtier : Envoyé / En cours / Terminé. | [CyberInsider](https://cyberinsider.com/data-removal/incogni-review/) |
| **Limites** | N'exige pas de preuve : s'appuie sur la réponse du courtier, pas de capture, peu de détail sur l'exposition réelle ; recollecte possible par les courtiers ; couverture < au nombre de courtiers existants (≥750 rien qu'aux USA). | [Fossbytes](https://fossbytes.com/incogni-review-2026/), [TheNextWeb](https://thenextweb.com/news/incogni-review-2026-plans-prices-coverage), [RestorePrivacy](https://restoreprivacy.com/?p=123969) |

## 2. Concurrents : différences utiles
- **DeleteMe** : cherche d'abord vos fiches (pas d'opt-out « à l'aveugle »), revue humaine, rapports trimestriels. Sa liste annoncée ≈ 850 sites, dont ~85 automatisés (chiffre d'un concurrent, à vérifier).
- **Optery** : scan avec **captures d'écran** des fiches trouvées ; seul à avoir un test indépendant cité (méthodologie non vérifiée).
- **Kanary** : rescans fréquents (15-30 jours), accompagnement.
- Source de la comparaison : [Kanary](https://www.kanary.com/blog/deleteme-v-optery-v-kanary), [Shielded Browsing](https://shieldedbrowsing.com/incogni-vs-deleteme-vs-optery/), [Valtik](https://www.valtikstudios.com/blog/data-broker-removal-services-compared-2026). Plusieurs sont des sites à affiliation : chiffres indicatifs.
- **Registre public** : la Californie publie son registre de courtiers (580-600+) et propose [DROP](https://privacy.ca.gov/drop/) (réservé aux résidents californiens, brokers tenus de supprimer sous 90 j). Le registre est importable dans l'outil (`registry-import`).
- **Droit français/UE** : art. 12.3/15/17/19/21 RGPD, réponse sous 1 mois, [modèle CNIL](https://www.cnil.fr/fr/modele/courrier/supprimer-des-donnees-personnelles), sanctions réelles (ex. [CALOGA 80 000 €](https://www.cnil.fr/fr/node/167220)). Démarchage téléphonique : opt-in depuis le 11/08/2026.

## 3. Ce que privacy-guard reproduit… et améliore
| Fonction d'un service payant | privacy-guard |
|---|---|
| Registre de courtiers + mandat | `brokers.json` + import de registres (CSV) ; le mandat est vous-même (vos propres emails, aucun tiers). |
| Envoi automatique, par courtier | Une demande **groupée par courtier** listant toutes les pages concernées, FR/EN/CCPA. |
| Renvois périodiques | Re-contrôle à 30 j, relance/mise en demeure, escalade CNIL après 3 tentatives. |
| Scan d'exposition (DeleteMe/Optery) | Plan de requêtes (identifiants × dorks × `site:` par courtier), **reprenable, plusieurs heures**, moteurs en rotation avec suivi de santé. |
| Pas de faux positifs | **Vérification du contenu** de chaque page (téléphone, email, nom + ville) avant toute action. |
| Preuve de suppression (absente chez Incogni) | **Re-vérification** : la page ne contient plus vos données → « supprimée (vérifié) ». |
| — (aucun ne le fait) | **Filtre des sites légitimes** : liste de base + import de VOS comptes (export du gestionnaire de mots de passe) → jamais de demande ; sites inconnus / annuaires inversés / pastes = validation humaine obligatoire. |

## 4. Limites assumées
- Pas de contournement de CAPTCHA ni de protections anti-bot : formulaires web pré-remplis, finis par vous.
- Un moteur de recherche gratuit limite le débit : d'où le mode « heures », les clés optionnelles (Brave, SearXNG) et la reprise.
- Les numéros de téléphone vendus en listes privées ne sont visibles sur aucun site : seule la demande de suppression/opposition aux entreprises qui vous appellent agit.
- Contacts DPO du registre : à valider par `discover` avant envoi réel.
