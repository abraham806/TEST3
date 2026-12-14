# Imposition vinyle

Outil web (HTML/JS statique, sans build) qui simule l'imposition de plusieurs fichiers sur un rouleau de vinyle et compare les laizes en stock pour trouver la plus économique.

Ce dossier est indépendant du thème Shopify du dépôt.

## V1
- Les fichiers sont simulés par des rectangles colorés (largeur × hauteur en cm, quantité).
- Stock de laizes avec prix au mètre linéaire (FCFA) et stock restant, tous deux facultatifs.
- Réglages : espacement, marges latérales, amorce, longueur max par plaque, rotation à 90°.
- Emboîtement MaxRects testé avec plusieurs ordres de tri ; on garde celui qui consomme le moins de longueur.
- Comparaison par laize (longueur, surface, utilisation, chute, coût, stock) et recommandation : coût le plus bas si tous les prix sont saisis, sinon surface la plus faible.
- Aperçu SVG du rouleau avec règles, zoom, export SVG et impression.

## Lancer
Les modules ES demandent un serveur local :

```
cd imposition-vinyle
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Tests
```
node --test imposition-vinyle/tests/packer.test.mjs
```
