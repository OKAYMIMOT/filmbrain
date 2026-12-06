# FilmBrain Schedule Builder for Figma

## Install for a personal test

1. Download or clone the FilmBrain repository.
2. In Figma, open **Plugins → Development → Import plugin from manifest…**.
3. Select `figma-plugin/manifest.json`.
4. Open the editable storyboard file, then run **FilmBrain Schedule Builder** from **Plugins → Development**.
5. Drop the production files into the first panel. XLSX/XLSM workbooks can be imported in two ways: **Import schedule workbook into Figma** preserves the workbook's cells, styling, layout, and embedded images as editable Figma layers; **Build schedule pages in Figma** uses the six-column template and preserves recognized ROP timings. Legacy XLS workbooks supply rows and timings but do not support embedded-art extraction. Recognized ROP-layout PDFs preserve scene rows and source event timings; conventional shot-list PDFs remain supported. PDF-embedded images are not extracted.
6. Use **Scan open Figma board** to capture frames whose names or text contain scene-shot IDs. **Save identified images to Desktop** lets you select Desktop (or another folder) and writes shot-labeled image files such as `1-1.png`. Build schedule pages to place the same captured frames beside matching shots, or import an XLSX/XLSM workbook to retain its original layout.

The schedule builder for PDF/CSV inputs remains available separately. Workbook import preserves the schedule's existing timing instead of regenerating it.

The generated page layout follows the six-column reference: frame IDs, storyboard image area, scene description, cast, times, and scene requirements. SET/SHOOT bands use the template gray, red shoot labels, Rockwell when available, and green wardrobe callouts. If artwork is unavailable, the image column stays open for later placement.

Board scanning only captures frames with a recognized scene-shot ID, and loose images are only matched by explicit ID. Workbook-anchored images retain their original cell positions. Unidentified loose images are never assigned by file order. If the browser file-system picker is unavailable, the plugin downloads a ZIP of ID-named PNG/JPG files instead; extract it to Desktop.

When an Excel run-of-production schedule is imported, FilmBrain preserves its
day tabs, shoot dates, call times, SET/SHOOT times, meal and wrap rows, and
scene grouping. It does not replace those values with generated timing
estimates. Missing source times display as `TBD`. Storyboard-only inputs still
use heuristic timing; those pages are marked **ESTIMATED TIMINGS · AD REVIEW
REQUIRED**. Confirm the imported schedule before distribution.

The XLSX download preserves the Figma page appearance as one image per workbook tab. Use FilmBrain's Google Sheets or desktop XLSX export when you need cell-by-cell editable data.

The desktop app can import an ROP-layout PDF directly, preserve its event timings, and merge separate storyboard images only when their scene IDs match. Drop in the PDF, optionally add storyboard files, and select **Build my schedule**. Missing source times stay missing and are flagged for review.

The desktop app reads shot IDs from storyboard spreadsheet rows and places embedded Excel images beside the matching IDs. Loose PNG/JPG/WebP images are matched by filename (for example `1-1.jpg`). Keep the scene-shot ID with each image; FilmBrain does not guess where unnumbered images belong. Image-only XLSX sheets are preserved as page images when imported as workbooks, but cannot be parsed into schedule rows; use the companion PDF or a text-based spreadsheet to build a schedule. The Figma plugin follows the same filename rule for loose PNG/JPG images; it does not assign unnumbered art by file order.

Before schedule construction, the desktop app now presents approved production rows for review and AD editing. Scene number, description, location, time of day, day assignment, and cast can be corrected. Source filenames remain visible so uncertain parsed values are not presented as source facts.

## Schedule exports

- **HTML** is a standalone, six-column schedule. Figma and desktop HTML embed matched storyboard images when available and show image placeholders when artwork is missing.
- **PDF** is a landscape letter print of the schedule. The Figma plugin exports its designed pages with available artwork; the desktop **Download PDF** action prints the schedule layout.
- **XLSX** from Figma is a visual page-image workbook, preserving the Figma layout and artwork. Desktop **Download Excel** is cell-editable and embeds matched PNG/JPEG storyboard images in the image column. Google Sheets remains editable but does not embed those images.
- All exports keep missing event times as `TBD`. Source-imported schedules are labeled; estimated schedules are marked for AD review. Confirm dates, times, locations, and warnings before distribution.
- Enter the full location address, nearest hospital, 1st AD details, and optional project logo in the Figma plugin before building. The logo is embedded in HTML and shown on the Figma pages.

The HTML/PDF layout uses the same six-column template. A day that exceeds one printed page can flow onto additional pages; verify page breaks and repeat headers before distributing long schedules.
