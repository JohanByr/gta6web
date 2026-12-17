# Sunset Heist : Palmera Getaway

Jeu web 3D de braquage en duo et de fuite en voiture, en JavaScript (modules ES) et Three.js, sans build.

## Lancer le jeu

    python -m http.server 8000

Puis ouvrir http://localhost:8000.

## Commandes

| Touche | Action |
|---|---|
| ZQSD / flèches | Bouger, conduire |
| Souris (glisser) / stick droit | Tourner la caméra |
| Maj | Courir (fait du bruit) |
| E | Forcer le coffre, ordre au partenaire |
| F | Monter dans la voiture la plus proche (volée), descendre |
| H | Klaxon |
| Espace | À pied : coup de poing · près d'un coffre : crochetage · en voiture : drift / coup de portière |
| M / Tab | Carte de la ville et contrats |
| Échap | Pause |

La manette est prise en charge.

## Contenu

Une ville ouverte d'environ 1 km avec quatre quartiers (centre-ville, plage, zone industrielle, marina), quatre braquages libres (contrats bonus tirés au sort : silencieux, éclair, sans casse), cinq planques et deux extractions de secours (hélicoptère et bateau, 25 % de commission). Une planque est grillée si la police te suit jusque-là.

On peut voler n'importe quelle voiture (circulation ou garée) avec F, et frapper les passants à pied avec Espace. La voiture monte jusqu'à ~180 km/h au compteur (moteur à fond). Mini-carte orientée façon GPS : l'avant du joueur est toujours vers le haut.

Trois météos, circulation et piétons qui se renouvellent autour du joueur, police qui suit les routes, boutique d'améliorations (sauvegardée en localStorage) et audio entièrement généré avec la Web Audio API.

## Performances

La ville est découpée en zones fusionnées par matériau et masquées selon la distance. Le menu propose la qualité Automatique (la résolution s'adapte aux images par seconde), Haute ou Basse (sans halo ni ombres, pour un PC modeste).

Les modèles 3D animés et leurs crédits sont décrits dans `CREDITS.md`. Si un modèle ne charge pas, le jeu retombe sur des personnages simples en blocs.
