---
type: Chronological Log
title: FilmBrain Development Log
description: Reverse-chronological log of architecture, schema, and session changes for FilmBrain.
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-04T22:00:00Z
---

# FilmBrain Development Log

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
