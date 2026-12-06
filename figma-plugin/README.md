# FilmBrain Schedule Builder for Figma

## Install for a personal test

1. Download or clone the FilmBrain repository.
2. In Figma, open **Plugins → Development → Import plugin from manifest…**.
3. Select `figma-plugin/manifest.json`.
4. Open the editable storyboard file, then run **FilmBrain Schedule Builder** from **Plugins → Development**.
5. Drop the production PDFs or the provided Excel schedule into the first panel. The Excel importer reads the day tabs, shot rows, and embedded storyboard images.
6. Build the schedule. Figma creates editable pages on a new **FilmBrain Schedule** page and keeps an image slot beside every shot.

The page layout follows the six-column reference: frame IDs, reserved storyboard image area, scene description, cast, times, and scene requirements. SET/SHOOT bands use the template gray, red shoot labels, Rockwell when available, and green wardrobe callouts. If a storyboard image is not available, the image column stays open for later placement.

The XLSX download preserves the Figma page appearance as one image per workbook tab. Use FilmBrain's Google Sheets or desktop XLSX export when you need cell-by-cell editable data.
