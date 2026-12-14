# Imposition vinyle

Application web (HTML/JS statique, sans étape de build) qui place plusieurs fichiers sur un rouleau de vinyle et compare les laizes disponibles pour trouver la plus économique. Ce dossier est indépendant du thème Shopify du dépôt.

## Fonctionnalités
- **Fichiers** : import de PDF (une ligne par page, rotation de page prise en compte), PNG et JPG (résolution lue dans le fichier, 150 dpi par défaut) et SVG (unités width/height ou viewBox). Glisser-déposer ou bouton d'import. Vignettes dans la liste et dans l'aperçu.
- **Rectangles de simulation** : pour tester un format sans fichier.
- **Dimensions** modifiables en cm, avec ratio fixe ou libre pour les fichiers importés ; quantité par fichier.
- **Laizes de vinyle** avec prix au mètre linéaire (FCFA), facultatif.
- **Réglages** : espacement, marges latérales, longueur du rouleau (l'imposition passe sur un rouleau suivant au-delà), rotation à 90°.
- **Comparaison** par laize (menu déroulant dans la colonne de gauche, avec la fiche de la laize choisie : libellés à gauche, valeurs à droite) : chute, coût, longueur (et nombre de rouleaux), taux d'utilisation, surface. La laize recommandée est celle qui laisse **la plus petite surface de chute** ; à chute égale (moins de 0,01 m² d'écart), la moins chère, puis la plus courte. Les laizes trop étroites sont écartées.
- **Aperçu** du rouleau sur toute la hauteur de l'écran, sur la moitié droite de l'écran ; à gauche : boutons du projet, laize, fiche et boutons d'export en bas (fichiers, laizes et réglages dans la fenêtre « Paramètres »), avec règles, marges, vignettes et zoom.
- **Export PDF d'impression** : une page par rouleau, au format laize × longueur, fichiers d'origine intégrés en vectoriel (PDF) ou en image (PNG/JPG, SVG rendu à 300 dpi), contour de découpe toujours inclus en ton direct `CutContour` (magenta, 0,25 pt) pour les imprimantes-découpeuses. Une page PDF ne peut pas dépasser 5,08 m : au-delà, il faut régler la longueur du rouleau.
- **Plan** exportable en SVG ou imprimable.
- **Sauvegarde** automatique dans le navigateur (saisie et fichiers), et projet complet enregistrable/réouvrable en `.json`.

## Lancer
Les modules ES demandent un serveur local :

```
cd imposition-vinyle
npm start            # ou : python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Tests
```
cd imposition-vinyle
npm install
npx playwright install chromium
npm test             # moteur d'emboîtement et export PDF
npm run test:e2e     # parcours complet dans Chromium (25 scénarios)
```

## Organisation
- `js/packer.js` : emboîtement MaxRects (plusieurs ordres de tri, on garde le plus court) et comparaison des laizes.
- `js/export.js` : génération du PDF d'impression (pdf-lib).
- `js/files.js` : lecture des fichiers, vignettes (pdf.js), stockage IndexedDB.
- `js/app.js` : interface.
- `vendor/` : pdf-lib 1.17.1 (MIT) et pdf.js 4.10.38 (Apache 2.0), embarqués pour fonctionner hors ligne.
