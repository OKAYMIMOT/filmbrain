---
type: Architecture Component
title: Planning, Rates & Compliance
description: First-pass scheduler, call sheets, budget estimator, union/freelance rate cards, compliance rules, shot lists, and revision diffs.
resource: src/scheduler.js
tags: [scheduler, budget, ratecard, callsheet, compliance, revisions]
status: draft
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-04T22:00:00Z
---

# Planning, Rates & Compliance

## First-Pass Scheduler (`src/scheduler.js` & `src/sun.js`)
* Heuristic scheduler: groups by location, separates day and night, caps pages per day, skips weekends, moves days around cast unavailability, places night days last, and emits warnings.
* `src/sun.js` computes sunrise and sunset by date and lat/lon.
* **Limitations**: No meal breaks, turnaround math, child-labor hours, daylight windows, or company-move time. Python/OR-Tools solver is planned later.

## Call Sheets (`src/callsheet.js`)
* Generates draft call sheet HTML; PDF export runs in `src/main.js` via Electron `printToPDF`.
* **Limitations**: Address and hospital currently show `"TO CONFIRM"`, per-person call times use a fixed 60-minute offset, and weather (Open-Meteo) is not yet wired.

## Budget & Rate Card (`src/budget.js` & `src/ratecard.js`)
* `src/budget.js` estimates from schedule and breakdown with a 10% contingency and supports what-if scene cuts. Currently counts one of each rate-card role per day plus a rough meal headcount.
* `src/ratecard.js` models **Los Angeles** (default) and partial **NYC** rates using 8h straight time, 1.5x for hours 9–12, and 2x after (10h day = 11 hour-equivalents; 12h day = 14). Supports per-role overrides.
* **Rate Provenance**:
  * Strongest: Gaffer, key grip, grip, key costumer (IATSE AICP chart, effective 2026-10-01).
  * Expired/Stale: DGA commercial rates (expired 2026-11-30), Production Designer & Craft Service (2022-25), SAG-AFTRA principal session fee ($855.20, pre-2026-04-01; use/holding fees not modeled).
  * Secondary/Low Confidence: Camera/sound (cmsproductions.com), Teamsters 399, Location Manager, Hair/Makeup, Wardrobe Stylist.

## Compliance, Shot Lists & Revisions
* `src/compliance.js`: Keyword rules raising a permit, safety, and paperwork checklist (drafts for human verification, not legal advice).
* `src/shotlist.js`: Starter coverage generator (master, singles, over-the-shoulder, prop inserts).
* `src/revisions.js`: Scene diff between script versions, affected shoot days, and revision color (IPC handler exists; UI not yet built).
* `src/local_llm.js`: Deterministic natural-language command parser (`parseCrewCallInstruction()`, `shiftDayCrewCall()`) supporting per-day crew call changes and full day timeline shifting (`Production Call`, `Breakfast RTS`, `General Crew Call`, `SHOOT`, `Lunch`, `Camera Wrap`, `Crew Out`, and `timing.slots`) without affecting other days.
* `src/text_clean.js`: PDF split-word kerning cleanup (`cleanPdfSpacing`), applied inside `esc()` in `figma-plugin/schedule_html.js` so all HTML/PDF export fields heal split words.
* `figma-plugin/schedule_html.js`: Standalone HTML/PDF schedule exporter with per-day `@media print` page breaks and clean exports (no FilmBrain or timestamp watermarks).
