---
type: Architecture Component
title: Database, Ingestion & Classification
description: SQLite schema, multi-format document parsing, free local rules, optional Claude AI, and screenplay parser.
resource: src/db.js
tags: [sqlite, ingestion, rules, ai, screenplay]
status: draft
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-07T14:17:00Z
---

# Database, Ingestion & Classification

## Local SQLite Source of Truth (`src/db.js`)
* Uses `sql.js` (pure WASM SQLite persisted to disk, zero native rebuild required).
* Core tables: `settings`, `documents`, `scenes`, `elements`, `history`, plus `shoot_days` (created lazily).
* `loose_board_panels` in `settings` stores sliced storyboard panel images (`dataUrl`, `shotId`, `caption`) from uploaded storyboard screenshots.

## Document Ingestion (`src/ingest.js`)
* Parses `pdf` (`pdf-parse`), `docx` (`mammoth`), `xlsx`/`csv` (`xlsx`), `txt`, and `eml`.
* Hashes file contents to prevent duplicate imports.
* Images are accepted but not analyzed; scanned PDFs have no OCR.

## Rules-First Classification & Breakdown (`src/rules.js` & `src/ai.js`)
* **Token-Saving Rule**: Free local rules always run first. AI (`src/ai.js` via `fetch` to Claude `claude-sonnet-5-5`) is strictly optional and only used when the user clicks "Improve with AI" or when rules are unsure and an API key exists.
* `src/rules.js` classifies documents via scene headings, column headers, and keywords, and breaks down scenes using keyword lists and a personal dictionary (never-tag / always-tag words).
* `src/ai.js` exports `STAGES` and provides optional Claude classification and scene breakdown.

## Deterministic Screenplay Parser (`src/script.js`)
* Parses approved scripts into scenes, extracting `int_ext`, `location`, `tod` (time of day), `characters`, and length in `eighths` of a page.

## 2-Tier Storyboard Frame Matching (`src/main.js`, `src/pdf_storyboard.js`, `src/vision_matcher.js`, `src/clip_matcher.js`)
* **Tier 1A — Outer-Margin PNG OCR (`src/main.js`)**: `sliceStoryboardImage()` keeps clean artwork crops for schedule display while 2x-upscaling and OCR'ing the white label band **above** each detected box (frame IDs like `1-1`, `2-6`) and caption band **below** each box (printed scene descriptions), clamping against neighbor rows. Only IDs present in `scheduleFrameIds` lock directly into `byId`; any garbled/missing IDs pass through with `contextDataUrl` (artwork + label + caption) to Tier 2.
* **Tier 1B — PDF Image + Coordinate Extraction (`src/pdf_storyboard.js`)**: Uses `pdfjs-dist` + a pure-JS PNG encoder to extract embedded PDF storyboard images paired directly with their exact adjacent `(x, y)` PDF vector text labels and captions.
* **Tier 2A — Two-Pass Gemini Vision (`src/vision_matcher.js`)**: Uses `gemini-3.5-flash-lite` (auto-loaded from gitignored `.env.local` or `GEMINI_API_KEY`). Pass 1 inspects batches of 8 panels to extract structured visual breakdowns; Pass 2 aligns all panels globally against full shooting-schedule fields (`int_ext`, `location`, `tod`, `characters`, `frameNotes`, `requirements`, `description`), runs a contradiction self-audit, and injects saved few-shot user corrections from SQLite `panel_match_memory`.
* **Tier 2B/C — Offline Fallbacks (`src/local_llm.js`, `src/clip_matcher.js`)**: Falls back automatically to local Ollama Vision → 4-signal local CLIP fusion (`Xenova/clip-vit-base-patch32` + caption semantic/lexical + script-order prior + `hungarianMax`).
