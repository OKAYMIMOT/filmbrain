---
type: Chronological Log
title: FilmBrain Development Log
description: Reverse-chronological log of architecture, schema, and session changes for FilmBrain.
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-07T14:17:00Z
---

# FilmBrain Development Log

## 2026-12-09 - OKF `/update` Audit
* **Accomplished**:
  * Audited `knowledge/` against recent commits (`cb7b2df`..`0690c63`).
  * Updated [planning_and_rates.md](/backend/planning_and_rates.md) to document `src/local_llm.js` (per-day crew call shifting), `src/text_clean.js` (PDF split-word kerning cleanup), and `figma-plugin/schedule_html.js` (per-day print page breaks and clean exports).

## 2026-12-08 - Project Title Placeholder Fix (`9a1e0d0`)
* **Accomplished**:
  * Changed `#title` input in `renderer/index.html` from `value="Untitled"` to `value="" placeholder="Untitled"` so users can type a project title immediately without clearing prefilled text.
  * Verified all `15` `npm test` suites pass; committed (`9a1e0d0`) and pushed to `origin/main`.

## 2026-12-08 - Per-Day Crew Call Shifting, Page Breaks, PDF Kerning Cleanup & Watermark Removal (`cb7b2df`..`7b576e4`)
* **Accomplished**:
  * **Per-Day Crew Call AI Direction (`cb7b2df`)**: Added deterministic `parseCrewCallInstruction()` and `shiftDayCrewCall()` in `src/local_llm.js` so commands like `"change day 2 call time to 8am"` shift that day's full timeline (`Production Call`, `Breakfast RTS`, `General Crew Call`, `SHOOT`, `Lunch`, `Camera Wrap`, `Crew Out`, and `timing.slots`) without touching other days, displayed live in `renderer/index.html`.
  * **Per-Day Page Breaks (`58cf263`)**: Updated `@media print` in `figma-plugin/schedule_html.js` so every new shoot day starts cleanly on a new page in PDF and print.
  * **PDF Split-Word Cleanup & Clean Exports (`9094019`, `e4a2ff3`)**: Added `src/text_clean.js` (`cleanPdfSpacing`) + `src/text_clean.test.js` to heal PDF kerning splits (`P ost-game` → `Post-game`, `W erth-es q ue` → `Werth-esque`, `P ELTING` → `PELTING`, `collector ’ s` → `collector’s`) across ingest and all exports, and stripped all visible FilmBrain watermarks and generated timestamps from HTML, PDF, XLSX, and Google Sheets.
  * **Slash Dates (`7b576e4`)**: Formatted schedule dates in `renderer/index.html` as `MM/DD/YYYY` (`12/25/2026`) matching all exports.
  * **Global AGY Sync**: Created private `OKAYMIMOT/agy-workspace`, updated `sync_agy.py`, and set `OKAYMIMOT/harborlight` to private.
* **Current State**:
  * All `15` `npm test` suites and `3` `test/local_llm.test.js` tests pass; `main` is synced at `7b576e4`.
* **Next Step**: **Make the "Worth a quick look" counter clickable to expand the warning list, or rebuild the portable Windows binary (`npm run dist`).**

## 2026-12-08 - Verified Storyboard Frame Matching Complete (`3e98d50`, `025549d`)
* **Accomplished**:
  * Audited live `project.db` (`39/39` matched frames exact) and fixed the remaining 3 edge cases:
    * Validated OCR `shotId`s against `scheduleFrameIds` in `src/main.js` so garbled OCR IDs (e.g. `4C-2`, `44-6X`) fall through to Two-Pass Gemini Vision (`gemini-3.5-flash-lite`, auto-loaded from gitignored `.env.local`) instead of sitting trapped in `byId`.
    * Populated Review Frames dropdowns with script-sorted exact frame IDs + descriptions (`1-1`, `1-2`, `26-1`, etc.), persisted `matchedId` from Gemini Vision, and sorted panels in natural ascending order (`compareScriptOrder`) regardless of drop order.
    * Removed the user-facing Gemini API key input and cleared the example placeholder text in `#ai-prompt` (`renderer/index.html`).
  * User confirmed live end-to-end verification succeeded (`"THAT WORKED!"`).
* **Current State**:
  * All `14` `npm test` suites pass; `main` is synced and verified.
* **Next Step**: **Rebuild the portable Windows binary (`npm run dist`) if needed for desktop shortcut distribution, or proceed to the next FilmBrain feature.**

## 2026-12-08 - Exact Outer-Margin Storyboard Label & Caption OCR Fix
* **Accomplished**:
  * Inspected live `project.db` and real storyboard PNG (`Screenshot 2026-12-06 153636.png`) and found the root cause of frame mismatches: `detectStoryboardPanels` cropped tightly around only the drawing box, slicing off the printed frame numbers (`1-1`, `1-2`, `1-3`, `2-1`, `2-2`, `2-6`) sitting *above* each panel and the printed scene descriptions sitting *below* each panel.
  * Fixed `sliceStoryboardImage` in `src/main.js` to keep the clean artwork crop for `dataUrl` while cropping & 2x-upscaling the exact white label band **above** each box and caption band **below** each box (clamped against neighbor rows) for Tesseract OCR, plus saving `contextDataUrl` (artwork + label + caption) for Gemini Vision (`src/vision_matcher.js`) if any panel ever lacks an OCR `shotId`.
  * Verified live on `Screenshot 2026-12-06 153636.png`: 6/6 panels extracted exact `shotId`s (`1-1`, `1-2`, `1-3`, `2-1`, `2-2`, `2-6`) and verbatim scene descriptions; all `14` `npm test` suites pass.

## 2026-12-08 - Full Schedule Context, Two-Pass Describe-Align-Verify & Correction Memory
* **Accomplished**:
  * **Upgrade 1 (Full Shooting Schedule Context)**: Fixed `src/main.js` so `allFrames` passes `int_ext`, `location`, `tod`, `characters`, `frameNotes` (`fr.frame`), `requirements` (props/gear), and clean `description` (never raw JSON `scItem.body`) to both Gemini Vision and local CLIP fusion (`src/clip_matcher.js`).
  * **Upgrade 2 (Two-Pass Describe → Align → Self-Verify)**: Upgraded `src/vision_matcher.js` so Pass 1 inspects focused batches of `8` panels (extracting `visibleId`, `shotType`, `intExt`, `setting`, `subjectsAndProps`, `action`, `visibleText`) and Pass 2 performs global alignment against all shooting-schedule fields plus an explicit contradiction self-audit.
  * **Upgrade 3 (SQLite Correction Memory)**: Added `panel_match_memory` in `src/main.js` so user frame locks in Review Frames are stored with their visual summary and automatically injected as few-shot training examples into future Gemini Vision runs.
  * Expanded `src/vision_matcher.test.js` to verify Pass 1/Pass 2 batching, full schedule field injection, and few-shot memory; all `14` `npm test` suites pass.

## 2026-12-08 - 2-Tier Storyboard Matching: PDF Coordinate Extraction + Gemini 2.5 Flash Holistic Vision
* **Accomplished**:
  * Built **Tier 1 (`src/pdf_storyboard.js`)**: Uses `pdfjs-dist` + a pure-JS PNG encoder to extract embedded storyboard panel images from PDF files paired directly with their exact adjacent `(x, y)` PDF vector text labels & captions (`pairImagesWithText`), wired into `approve` in `src/main.js`.
  * Built **Tier 2 (`src/vision_matcher.js`)**: Holistic **Gemini 2.5 Flash** Vision matcher (`matchPanelsWithGemini`) that sends all numbered storyboard panels + the complete script-ordered scene list in a single multimodal JSON call so the model reads printed/handwritten labels, understands sketches, and resolves the entire shoot globally.
  * Wired the priority cascade in `src/local_llm.js` (`Gemini 2.5 Flash Vision` → `Ollama Vision` → `4-signal Local CLIP Fusion` → `GGUF text LLM`) and added an encrypted Gemini API key setting (`safeStorage` + `GEMINI_API_KEY` env fallback) in `src/main.js`, `src/preload.js`, and `renderer/index.html`.
  * Added `src/vision_matcher.test.js` and `src/pdf_storyboard.test.js` to `npm test`; all `14` test suites pass.

## 2026-12-08 - Autonomous Multi-Signal Storyboard Frame Matching
* **Accomplished**:
  * Diagnosed three root causes of automatic storyboard frame mismatches: (1) `allFrames` was ordered by shuffled shoot-day instead of true script order, (2) `sliceStoryboardImage` only OCR'd the top-left 45% header and only matched `\d-\d` IDs, and (3) `clip_matcher.js` ignored panel OCR captions and scene characters.
  * Upgraded `src/clip_matcher.js` into a 4-signal local fusion engine (`fuseSignalMatrix`): multi-prompt Visual CLIP (`sketch` + `location/characters/action`), OCR caption semantic CLIP text-to-text similarity, OCR caption lexical overlap + expanded shot/scene ID extraction (`SC 4A`, `Scene 12-2`, `Shot 3`, `04.01`), and a true script-order monotonic prior (`compareScriptOrder`) fed into `hungarianMax`.
  * Upgraded `src/main.js` to OCR the full header + footer bands, combine printed text into `caption`, and pass `heading`, `location`, `characters`, and `description` into `matchPanelsWithClip`.
  * Expanded `src/clip_matcher.test.js` with unit tests for natural script-order sorting, expanded ID extraction, lexical similarity, and noisy-visual multi-signal fusion; all `12` `npm test` suites pass.

## 2026-12-08 - Verification, Commit & Push (`0e40d8c`)
* **Accomplished**:
  * Verified all `12` `npm test` suites pass (`script`, `ops`, `more`, `notes`, `risk`, `google`, `production_input`, `ingest`, `clip_matcher`, `schedule_xlsx`, `rop_schedule`, `schedule_html`).
  * Verified Electron desktop app boots cleanly via `npm start`.
  * Committed `src/clip_matcher.js`, `src/clip_matcher.test.js`, `src/local_llm.js`, `src/main.js`, `package.json`, `package-lock.json`, and `knowledge/` updates (`0e40d8c`) and pushed to `origin/main`.
* **Current State**:
  * `main` is clean and synced at `0e40d8c` with all 12 test suites passing.

## 2026-12-07 - Zero-Cost Local CLIP Storyboard Frame Matching
* **Accomplished**:
  * Diagnosed why `loose_board_panels` fell back to sequential matching: Ollama (`127.0.0.1:11434`) is not installed, `qwen2.5-3b-instruct-q4_k_m.gguf` is text-only, and OCR on pencil/ink storyboard drawings yields empty `shotId`s.
  * Built `src/clip_matcher.js` using `@huggingface/transformers` (`Xenova/clip-vit-base-patch32`, `q8` ONNX cached in `AppData\Roaming\filmbrain\hf-cache`) + `hungarianMax` (Hungarian algorithm) over deduplicated unique scenes — 100% local, `$0` API cost.
  * Updated `src/local_llm.js` (`matchPanelsWithLlm`) to run `matchPanelsWithClip` first (and removed paid Claude Vision calls), and replaced greedy sequential matching in `src/main.js` with a 3-pass global assignment (`byId`/CLIP -> global keyword + `nums()` scene-number scoring -> sequential fallback).
  * Added `src/clip_matcher.test.js` to `npm test` and verified live matching on `project.db` (`44` panels -> `44` unique scenes in `2.8s`).
* **Current State**:
  * All `12` `npm test` suites pass.
* **Next Steps**:
  1. Launch FilmBrain (`npm start`) and verify matched storyboard frames in the schedule UI and exports.

## 2026-12-06 - Export Parity (XLSX, PDF, Google Sheets) & Storyboard OCR
* **Accomplished**:
  * Fixed blank XLSX export in `src/schedule_xlsx.js` (malformed `<sheetPr pageSetUpPr fitToPage="1"/></sheetPr>` → `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`), added `#F4B183` Lunch row styling, stacked storyboard images cleanly inside Column B (`width: 185`, `height: 82`, `x: 12`), and removed the `140pt` row height cap.
  * Updated PDF export in `figma-plugin/schedule_html.js` and `src/main.js` with `print-color-adjust: exact`, `1100x850` landscape `BrowserWindow`, font/image load await, and continuous `@media print` day flow.
  * Added Google Drive image upload (`uploadDriveImage` → `https://lh3.googleusercontent.com/d/${id}` + `=IMAGE(...)`) and centered Column B alignment in `src/google.js` (requires Google Drive API enabled on project `820418244904`).
  * Standardized `(scene, shot)` frame sorting across `schedule_html.js`, `schedule_xlsx.js`, and `google.js`, and wired `tesseract.js` OCR into `src/ingest.js` for PNG/JPEG storyboard screenshots.
* **Current State**:
  * All 11 `npm test` suites pass.

## 2026-12-06 - Local AI Direction, Undo Stack, Export Sync & Google Sheets OAuth
* **Accomplished**:
  * Fixed deterministic `swap_scenes` regex in `src/local_llm.js` (`switch scene 10 with scene 9`) and normalized string vs. object scene IDs.
  * Added Enter-to-submit on `#ai-prompt` and removed the unused `Rebuild` button in `renderer/index.html`.
  * Added `llmUndoStack` (20 snapshots) in `src/main.js` supporting `undo`, `change it back`, `revert`, `go back`, and `jirraffe`.
  * Rebuilt `d.locations` and `d.events` (`SHOOT` blocks, `timing.slots`, `Camera Wrap` / `Crew Out`) on `llmEditSchedule` edits—including same-day swaps—so HTML, PDF, and XLSX exports reflect all changes.
  * Updated `googleClientId()` in `src/main.js` (`820418244904-40ppqip1tdkhcsvfh2t4rh820dljkv0t.apps.googleusercontent.com`) and updated `googleWriteSchedule` to load full `shoot_days` with `events` from SQLite.
* **Current State**:
  * All 11 `npm test` suites and `test/local_llm.test.js` pass; `main` pushed at `0c108da`.
* **Next Steps**:
  1. Continue testing live exports and Google Sheets sync via `FilmBrain.lnk`.
* **Accomplished**:
  * Swapped `better-sqlite3` for `sql.js` (zero native compilation) and secured Claude API key with Electron `safeStorage`.
  * Fixed duplicate scenes bug when approving revised scripts (`superseded` status).
  * Built **AD Prep Notes → Schedule** (`src/notes.js`), **Prep Radar** (`src/risk.js`), and **Shot Difficulty Grading & 13-Hour Commercial Day** (`src/grading.js`) informed by 50 real `"SHOOT DAY"` emails.
  * Added Final Draft (`.fdx`) import (`src/ingest.js`), Open-Meteo weather (`src/weather.js`), Call Sheet fields, Revision Diff UI, Element Locks, Inline `+ Add`, and Personal Dictionary UI.
  * Verified all unit tests (`script`, `ops`, `more`, `notes`, `risk`, `grading`) and captured 6 end-to-end Playwright screenshots in `screenshots/`.
* **Current State**:
  * All features committed and pushed to `OKAYMIMOT/filmbrain` (`main`).
* **Next Steps**:
  1. Run `npm install-scripts approve electron; npm rebuild electron; npm start` locally to launch the Electron desktop window.
  2. Test with a live `.fdx` or `.pdf` script and export a draft Call Sheet PDF.

## 2026-12-04 - Project Handoff & OKF v0.2 Initialization
* **Accomplished**:
  * Cloned `OKAYMIMOT/filmbrain` containing `FilmBrain_Handoff.md` and `filmbrain_source.txt`.
  * Initialized the OKF v0.2 `knowledge/` bundle (`index.md`, `log.md`, `app/`, `backend/`, `playbooks/`).
  * Registered `filmbrain` in the master workspace portfolio catalog (`~/knowledge/index.md`).
* **Current State**:
  * Source code is bundled in `filmbrain_source.txt` (Electron + plain JS + vanilla HTML + `better-sqlite3`).
  * Pure modules have unit tests (`npm test`), but the Electron app has not yet been launched (`npm install && npm run rebuild && npm start`).
* **Next Steps**:
  1. Unpack `filmbrain_source.txt`, run `npm install && npm run rebuild && npm test && npm start`, and verify the Electron app boots.
  2. Fix duplicate scenes bug when approving revised scripts (`loadScenes()`).
  3. Move Claude API key from plain-text SQLite settings to Electron `safeStorage`.
