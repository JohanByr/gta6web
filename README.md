# Sunset Heist : Palmera Getaway

Jeu web 3D de braquage en duo et de fuite en voiture, en JavaScript (modules ES) et Three.js, sans build.

## Lancer le jeu

    python -m http.server 8000

Puis ouvrir http://localhost:8000.

## Commandes

| Touche | Action |
|---|---|
| ZQSD / flèches | Bouger, conduire |
| Maj | Courir (fait du bruit) |
| E | Forcer le coffre, ordre au partenaire |
| F | Monter en voiture, descendre |
| H | Klaxon |
| Espace | Crochetage, drift, coup de portière |
| Échap | Pause |

La manette est prise en charge.

## Contenu

Trois quartiers, trois météos, police avec gyrophares, boutique d'améliorations (sauvegardée en localStorage) et audio entièrement généré avec la Web Audio API.

Les modèles 3D animés et leurs crédits sont décrits dans `CREDITS.md`. Si un modèle ne charge pas, le jeu retombe sur des personnages simples en blocs.
