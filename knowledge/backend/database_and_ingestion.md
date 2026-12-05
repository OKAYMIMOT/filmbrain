---
type: Architecture Component
title: Database, Ingestion & Classification
description: SQLite schema, multi-format document parsing, free local rules, optional Claude AI, and screenplay parser.
resource: src/db.js
tags: [sqlite, ingestion, rules, ai, screenplay]
status: draft
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-04T22:00:00Z
---

# Database, Ingestion & Classification

## Local SQLite Source of Truth (`src/db.js`)
* Uses `better-sqlite3` (requires `npm run rebuild` for Electron).
* Core tables: `settings`, `documents`, `scenes`, `elements`, `history`, plus `shoot_days` (created lazily).
* **Known Bug**: `loadScenes()` returns scenes across all approved script documents, causing duplicates when a revised script is approved. Approving a revised script must supersede or replace the older version.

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
