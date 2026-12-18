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
| E | Action de braquage · entrer dans un magasin · ordre au partenaire |
| F | Monter dans la voiture la plus proche (volée), descendre |
| H | Klaxon |
| Espace | À pied : utiliser l'arme (frapper / tirer) · braquage · en voiture : drift / coup de portière |
| G · 1/2/3/4 | Changer d'arme |
| M / Tab | Carte de la ville et contrats |
| Échap | Pause |

La manette est prise en charge.

## Contenu

Ville ouverte d'environ 1 km, **re-générée à chaque partie** (relief 3D, emplacements des braquages, des planques et des magasins), avec quatre quartiers (centre-ville, plage, zone industrielle, marina).

**Terrain 3D en relief** : vraies collines, routes en pente, voitures qui s'inclinent. **Caméra libre** à la souris / au stick droit.

**Cinq types de braquage** tirés au sort : crochetage de coffre, piratage (mini-jeu), casse de vitrines, braquage à main armée (arme requise), fourgon blindé. Chaque local est un vrai bâtiment fermé dont le toit se masque quand on entre. Contrats bonus (silencieux, éclair, sans casse).

**Armes** : poings, batte, pistolet, fusil — à acheter à l'armurerie. La police riposte au flingue à partir de 3 étoiles, et ses voitures peuvent être neutralisées. Plus d'étoiles = plus de voitures, plus rapides.

**Magasins ouverts** (repères colorés sur la carte) pour dépenser l'argent : armurerie (armes), garage (améliorations moteur/blindage/discrétion), concessionnaire (voitures à garder), boutique (apparence). Entrer avec E.

Cinq planques et deux extractions de secours (hélicoptère et bateau, 25 % de commission) ; une planque est grillée si la police te suit. On peut voler n'importe quelle voiture. Vitesse de pointe ~180 km/h. Trois météos, circulation et piétons qui se renouvellent autour du joueur. Sauvegarde en localStorage, audio entièrement généré (Web Audio API).

## Rendu

Étalonnage cinéma (contraste chaud/froid, aberration chromatique, grain, vignettage), halo sur les néons et les fenêtres, façades en relief (corniches d'étage, angles, toits détaillés), interface « jeu » anguleuse, et retours d'impact (ralenti bref sur les chocs, flash rouge de dégâts, vibration manette, fumée de pneus).

## Performances

La ville est découpée en zones fusionnées par matériau et masquées selon la distance. Trois qualités :
- **Automatique** (par défaut) : relief + halo + ombres, la résolution s'adapte aux images par seconde.
- **Haute** : ajoute l'occlusion ambiante (ombres de contact) — demande une bonne carte graphique.
- **Basse** : sans halo, ombres, occlusion ni détail de toits — pour un PC modeste.

Tous les personnages (joueur, partenaire, piétons, gardes) et les véhicules sont **générés par code** (géométrie) : aucun fichier externe, donc rien d'autre à inclure que ce dossier. Les piétons ont des teints, cheveux et habits variés.
