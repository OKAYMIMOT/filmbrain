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

## Local CLIP Storyboard Frame Matcher (`src/clip_matcher.js` & `src/main.js`)
* **Zero-Cost Local Vision**: Uses `@huggingface/transformers` (`Xenova/clip-vit-base-patch32`, quantized ONNX cached in `userData/hf-cache`) to encode storyboard panel drawings and deduplicated scene/frame descriptions into normalized L2 embeddings, costing `$0` in API credits.
* **Optimal 1-to-1 Assignment (`hungarianMax`)**: Solves maximum-weight bipartite matching across the full `panels × uniqueScenes` cosine similarity matrix so panels never steal matches from later scenes.
* **3-Pass Global Matcher (`src/main.js`)**: (1) Exact `byId` / CLIP matches, (2) global `(frame, panel)` keyword + scene-number (`nums()`) scoring, and (3) sequential fallback only for remaining unmatched frames.
