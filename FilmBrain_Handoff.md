# FilmBrain: Project Handoff (written 2026-12-04)

Give the next AI this file AND `filmbrain.zip` (the code). This file contains no code.

## 1. Goal
The owner is building a desktop app for his own company that automates as much as possible of a **large, multi-day commercial film production**: the production team and AD team's backend and planning (breakdowns, schedules, call sheets, shot lists, storyboards, budget, compliance, revisions). He drags and drops any shoot document into the app, and it works out what the document is, where the shoot is in the production process, and what it affects.

## 2. Rules agreed with the owner (keep these)
- One local SQLite database is the source of truth. Every document is generated from it.
- **AI proposes, the human approves.** Nothing is written to the project until approved. Money, contracts, safety and anything sent to cast or crew always need an explicit human click.
- Local-first, single user for now. Windows and Mac via Electron.
- **He wants to avoid spending Claude API tokens.** Free local rules run first. AI is an optional button ("Improve with AI") and must never be required.
- He approved the free and accessible choices I recommended (see section 7).
- Honest limits: schedules and documents can be near fully automated. Budgets, safety and contracts are drafts for humans to verify. Storyboards are for planning only.
- Every generated rate, date or compliance item must show its source and confidence. Never present a guess as fact.

## 3. Stack as built (deviations from the original plan)
- Electron + **plain JavaScript** + a single **vanilla HTML renderer** (`renderer/index.html`). The plan said React/TypeScript. This was changed to avoid a build step. It can be upgraded later.
- SQLite via `better-sqlite3` (needs `npm run rebuild`). Parsing: `pdf-parse`, `mammoth`, `xlsx`.
- Claude API is called with plain `fetch` in `src/ai.js` (model string `claude-sonnet-5-5`; verify it is current).
- Python and OR-Tools solver: **not built**.

## 4. What exists in the code
Run: `npm install && npm run rebuild && npm start`. Tests: `npm test` (all pass in the sandbox).

| File | What it does |
|---|---|
| `src/main.js` | Electron main process, all IPC handlers, project settings (region, hours, rate overrides, dictionary) |
| `src/db.js` | Schema: settings, documents, scenes, elements, history (plus `shoot_days`, created lazily) |
| `src/ingest.js` | Reads pdf/docx/xlsx/csv/txt/eml, hashes to prevent duplicates, classifies, stores |
| `src/rules.js` | **Free** classifier (scene headings, column headers, keywords) and breakdown (keyword lists, personal dictionary) |
| `src/ai.js` | Optional Claude classifier and scene breakdown. Exports `STAGES` |
| `src/script.js` | Deterministic screenplay parser: scenes, interior/exterior, location, time of day, characters, length in eighths |
| `src/scheduler.js` | First-pass scheduler: groups by location, separates day and night, caps pages per day, skips weekends, moves days around cast unavailability, night days last, warnings |
| `src/sun.js` | Sunrise and sunset by date and lat/lon |
| `src/callsheet.js` | Draft call sheet HTML. PDF export is in `main.js` via `printToPDF` |
| `src/budget.js` | Estimate from schedule and breakdown, contingency 10%, what-if scene cuts |
| `src/ratecard.js` | Researched rate card, region switch, 10 or 12 hour day math, per-role overrides |
| `src/compliance.js` | Keyword rules that raise a permit, safety and paperwork checklist |
| `src/shotlist.js` | Starter coverage: master, singles, over-the-shoulder, prop inserts |
| `src/revisions.js` | Scene diff between script versions, affected shoot days, revision color |
| `renderer/index.html` | Tabs: Inbox, Scenes, Schedule, Reports, Stage, Settings |
| `figma-plugin/` | Figma schedule builder; imports ROP workbook event timings and creates editable schedule pages |

Workflow: drop file, rules classify it (AI only if unsure and a key exists), the Inbox shows type and confidence, the user approves or changes the type, an approved script is parsed into scenes, "Break down scenes" proposes elements, the user accepts or removes each, "Build schedule" produces days and warnings, each day can export a draft call sheet PDF, and Reports gives budget, compliance and shot list.

### Figma ROP schedule import
- `figma-plugin/rop_schedule.js` reads day/date headers, shot IDs, SET/SHOOT blocks, call times, meals, moves and wrap rows from imported XLSX tabs.
- When a workbook contains a schedule, the plugin keeps its source day assignments and times; it does not replace them with generated timing estimates. Missing source times display as `TBD`.
- Storyboard-only input still uses heuristic times and the generated pages are marked for AD review.
- Run `node figma-plugin/rop_schedule.test.js` for the parser and generated-workbook round-trip test.
- The supplied TaylorMade PDF sample was parsed and its source scenes/timings were verified; its paired XLSX has image-only pages rather than cell text. The PDF sample is outside this checkout, and the live Figma rendering still needs validation with the development plugin. Figma regeneration also still clears the generated schedule page and can discard manual edits.
- The Figma PDF importer recognizes the supplied ROP-style layout, preserving numbered and unnumbered scene rows and source call/SET/SHOOT, meal, move, and wrap times. Conventional shot-list PDFs remain supported; schedule PDFs with no recognizable ROP layout fall back to shot-list parsing and estimated timings.
- HTML, PDF, and editable XLSX exports use the six-column layout, with the FRAMES heading spanning its ID and artwork columns. Storyboard XLSX image anchors are matched to shot IDs in the same or preceding row; loose image files must carry a scene-shot ID in the filename (for example `1-1.jpg`). Matched artwork is embedded in desktop HTML/PDF/XLSX and Figma page/HTML exports. The Figma plugin can also export ID-matched frame screenshots to a user-selected folder with ID-based filenames and places the same captures on generated schedule pages. Google Sheets does not embed images. PDF input extracts schedule text but not embedded artwork. Image-only XLSX sheets are preserved as page images by workbook import but cannot be parsed into schedule rows. Missing times stay `TBD`; imported versus estimated timing is labeled. Desktop import accepts PDF, DOCX, XLS/XLSX/XLSM, CSV/TSV, TXT/Fountain/FDX/Markdown/EML/JSON/HTML, and PNG/JPG/WebP. PDF and DOCX images are not extracted; images without explicit IDs are never auto-assigned.
- The new schedule HTML/PDF, editable XLSX, Google Sheets layout, and ROP parser tests are included in `npm test`. No real client ROP file was available, so validate the import against the production workbook before relying on its parsing conventions.

## 5. Research done (rate card)
All figures are **Los Angeles unless noted**, with 8 hours at straight time, 1.5x for hours 9-12, and 2x after. A 10-hour day is 11 hour-equivalents and a 12-hour day is 14.

- DGA commercial daily rates (Director $1,841, UPM $1,052, 1st AD $1,280, 2nd AD $750): **expired 2026-11-30, new rates not found.** DGA's real overtime table differs from the formula used, so these are approximate.
- Camera, sound (IATSE Local 600, AICP/CPA scale, 2025-26): taken from a third-party summary (cmsproductions.com), not the union sheet.
- Gaffer, key grip, grip, key costumer (IATSE AICP chart, effective 2026-10-01): strongest data.
- Production designer ($1,169.47 daily) and craft service ($50.26/hr): from the 2022-25 agreement. **Stale.**
- Script supervisor $55.36/hr: Local 871 feature scale. Commercial rate is likely higher.
- Teamsters 399 (captain $63.58, driver $54.38) and location manager ($957.58 daily): secondary sources.
- Hair/makeup ($900) and wardrobe stylist ($1,000): undated freelance survey. Low confidence.
- NYC: camera, script supervisor and location manager only (secondary summary). Everything else falls back to LA and is flagged.
- SAG-AFTRA principal session fee **$855.20** comes from an example in SAG-AFTRA's payment-structure guide (probably the year ending 2026-03-31). The 2026-04-01 rate is higher and was not found. Use and holding fees can far exceed session fees (guide examples: $10,000 streaming and $13,500 national cable for one year) and **are not modeled**.
- Useful sources: icg600.com Central-Region rate card, dga.org commercial rates PDFs, iatse728.org AICP wage charts, storiara.com crew rate lookup, sagaftra.org commercials contract pages.
- Not researched: LA production assistants, electrics/best boy, extras' current rates, any region besides LA and NYC, fringes and payroll taxes.

## 6. Known issues and untested areas (fix first)
1. **The Electron app has never been launched.** The sandbox had no network, so `npm install` never ran. Only pure modules are tested. Expect small wiring bugs.
2. **Duplicate scenes bug:** scenes are stored per script document. If two script versions are approved, `loadScenes()` returns both. Approving a revised script must replace or supersede the older version, and the revision diff screen depends on this.
3. **API key is stored in plain text** in SQLite settings. Move it to Electron `safeStorage`.
4. Call sheets: address and hospital show "TO CONFIRM" because the UI has no fields for them. Per-person call times use a fixed 60-minute offset. Location coordinates are typed by hand. No weather.
5. Scheduler is a heuristic. It has no meal breaks, no turnaround math beyond "night days last," no child-labor hours, no daylight windows for exteriors, and no company-move time.
6. The budget counts one of each rate-card crew role per day and a rough meal headcount. Real crew sizes need an input.
7. Stage dashboard required-document lists are placeholders.
8. The personal dictionary (never-tag and always-tag words) works in code but has **no UI**. The revision diff has an IPC handler but **no UI**.
9. Images are accepted but not analyzed. Scanned PDFs have no OCR.

## 7. Decisions already made
- Weather: Open-Meteo (free, no key).
- Script import: add Final Draft `.fdx` first. Skip Movie Magic export for now.
- E-sign and payroll: use existing accounts and CSV export. Do not integrate yet.
- Agency review: send PDFs for now. Frame.io for video later.
- Rate card: owner asked me to research it. Region is interchangeable per job (LA now).

**Still open:** the image generation provider for storyboards (recommended a Flux-family model through fal or Replicate, which is paid per image; a free local model needs a strong GPU), and the maps and hospital source (Google Maps is most reliable but not free; OpenStreetMap is free but a wrong hospital on a call sheet is a safety risk, so it needs human confirmation).

## 8. What is left, in suggested order
1. **Run and debug the app** on a real script. Fix issue 2 (script versions).
2. **Edit controls:** click-to-edit elements, add item, undo and history list, the dictionary screen, "teach it" prompts when removing or adding, locks so regeneration never overwrites hand edits.
3. **Call sheet completion:** address, hospital and call-time fields, Open-Meteo weather, per-person call times, email sending (human click required).
4. **Better scheduling:** meal and turnaround rules, daylight windows, weather cover sets, schedule scenarios, then consider an OR-Tools solver in a Python helper.
5. **Revision UI** and the replace-version flow, with revision pages and notifying only affected departments.
6. **Shot lists and storyboards:** choose the image provider, then generate boards with reference images for consistent characters, then animatic with temp audio. Image analysis for dropped pictures.
7. **Budget depth:** crew size input, fringes, cast use and holding fees, more regions, a refreshable "data pack" format so rates carry a source and effective date and are flagged when stale.
8. **Compliance depth:** jurisdiction-specific permits, insurance certificate tracking, releases and deal-memo templates (drafts for human and legal review).
9. **Operations:** crew database, equipment orders, transport and catering plans, daily production reports with schedule re-forecasting, timecards and per-diems.
10. **Import and export:** `.fdx`, Movie Magic, CSV, PDF.
11. **Assistant layer:** natural-language commands ("move the diner scene to Thursday and show what breaks") and a risk engine. Keep it optional and approval-gated.
12. **Later:** agency and client review portal (needs hosting), multi-user and cloud sync, app signing, upgrading to React and TypeScript, OCR.

## 9. Notes for the next AI
- Keep all tests passing (`npm test`). Add a test with every new pure module.
- Prefer deterministic code over AI. Any AI feature must work without a key and be optional.
- Research current figures before using them. Rates, permits and laws change. Record source, date and confidence next to every figure.
- Confirm uncertain labels with the owner. Do not invent rates, dates or legal claims. Compliance output is a prompt for humans, not legal advice.
- Client scripts and briefs may be confidential. Check NDAs before sending any to an API.

## 10. Session handoff — 2026-12-05

### Work completed
- In `renderer/index.html`, added startup hydration for saved documents: the renderer calls `fb.docs()`, displays non-rejected files, and shows a saved-file count. The import flow now uses the same file-list renderer.
- `npm test` passed in the active checkout. After refreshing Electron, the live DOM contained five saved files and the Build button was enabled. `git diff --check -- renderer/index.html` passed.

### Unresolved runtime issue
- The Electron window still paints as a blank white surface after DevTools is closed, despite the renderer DOM loading and showing the saved files. No app JavaScript exception was observed; DevTools showed Electron's development CSP warning. The schedule was not built through the UI, so end-to-end schedule creation and exports remain unverified. Do not apply a speculative GPU workaround without confirming the cause.

### Workspace and launch status
- The active checkout for this session was `C:\Users\miles\.copilot\chats\5c97096d-6b3c-4a3e-b1ec-931df69357b7\filmbrain`, branch `main`. It has multiple uncommitted changes from prior work; preserve them.
- The user explicitly requested `cd C:\Users\miles\filmbrain` followed by `npm start`. That separate path exists and its `package.json` has `"start": "electron ."`, but the command was **not run in that directory**. An attempt to open Command Prompt through Computer Use was blocked. Do not claim that the requested launch was completed.
- The Electron process from the active checkout was still running (PID 39764) when last checked, but its window was blank. No Figma or Google Sheets actions were taken. Application-code changes remain uncommitted and unpushed; this handoff file is being saved separately for the next session.
- A prior integration commit `dc274312ce81a952f272a2d10fb1ba2e31652a94` exists on `copilot/rop-pdf-schedule-import`; it is separate from the dirty `main` checkout.

### Next actions
1. Follow the user's requested launch path, `C:\Users\miles\filmbrain`, and confirm which checkout is being tested before editing or committing anything.
2. Resolve the visible blank-renderer issue before claiming the app is ready. Once the UI paints, build the local schedule and verify imported source timings and exports.
3. Keep the existing dirty worktree intact; commit/push only with the intended branch and scope clear.
