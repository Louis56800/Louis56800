# Règles du projet (CREANYX)

Ces skills sont installés pour le projet (`.claude/settings.json`) et s'appliquent en continu, à chaque tâche.

## Toujours actifs
- **caveman** (mode `lite`, fixé dans `.caveman.json`) : réponses courtes, sans remplissage, en phrases complètes en français. Ne jamais compresser le code, les commandes, les chiffres ni les messages d'erreur.
- **ponytail** : le plus petit changement qui règle complètement le problème ; réutiliser le code existant, la bibliothèque standard et les fonctions natives avant d'écrire du neuf.
- **context-mode** : les sorties volumineuses (logs, tests, gros JSON/CSV, pages web) passent par `ctx_execute` / `ctx_search` ; n'afficher que la réponse.
- **token-optimizer** : surveillance automatique du contexte. Lancer `/token-optimizer:quick` quand la session s'alourdit.

## Selon la tâche
- **Début de tâche** : `agent-skills:using-agent-skills` pour choisir le bon skill.
- **Code PHP/JS** : `agent-skills:incremental-implementation` + `agent-skills:test-driven-development` ; un bug → `agent-skills:debugging-and-error-recovery`.
- **Formulaires, API, données personnelles** : `agent-skills:security-and-hardening`.
- **Avant chaque commit** : `agent-skills:code-review-and-quality` (ou `ponytail:ponytail-review`), puis `agent-skills:git-workflow-and-versioning`.
- **Site public (pages, CSS, visuels)** : **Hallmark** est demandé pour tout le travail visuel de ce projet, y compris sur l'existant (`/hallmark audit`, `/hallmark redesign <chemin>`), avec `agent-skills:frontend-ui-engineering` et `agent-skills:accessibility-engineering`.
- **Vitesse du site** : `agent-skills:performance-optimization`.
- **Mise en ligne** : `agent-skills:shipping-and-launch`.

## Règles permanentes de Louis
- Ne jamais inventer une information : sinon `[[à compléter : …]]`.
- Zéro outil payant (seulement l'hébergement et le domaine).
- Site sécurisé, modulable, beau et commercialement attractif.
- Ne pas modifier le site WordPress actuel.
- Terminer chaque réponse par les liens de suivi (document de suivi, copie Drive, tableau des spectacles).
