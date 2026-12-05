---
type: Architecture Component
title: Renderer and IPC Architecture
description: Single-page vanilla HTML UI, Electron main process, and the human-in-the-loop approval workflow.
resource: renderer/index.html
tags: [electron, ipc, ui, workflow]
status: draft
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-04T22:00:00Z
---

# Renderer and IPC Architecture

## Stack & Design Choice
* **Electron + Plain JavaScript + Vanilla HTML** (`renderer/index.html`) instead of React/TypeScript to avoid a build step.
* **Human-in-the-Loop Rule**: AI proposes, the human approves. Nothing is written to the project until explicitly approved; money, contracts, safety, and cast/crew communications always require a human click.

## UI Tabs (`renderer/index.html`)
1. **Inbox**: Drag-and-drop any shoot document (`pdf`, `docx`, `xlsx`, `csv`, `txt`, `eml`). Displays classified type, stage, confidence, summary, and reasoning. Users can reclassify, approve (which parses scripts into scenes), or reject.
2. **Scenes**: Triggers free local rules breakdown (`Break down scenes (free rules)`) or optional AI (`Improve with AI`). Users accept or remove proposed scene elements.
3. **Schedule**: Inputs start date, max pages/day, lat/lon, and cast unavailability. Builds shoot days with warnings and exports draft call sheet PDFs via Electron `printToPDF`.
4. **Reports**: Generates budget estimates, compliance checklists, shot lists, and rate cards.
5. **Stage**: Production stage dashboard (required-document lists are currently placeholders).
6. **Settings**: Region, 10/12-hour day length, rate overrides, personal dictionary, and optional Claude API key.

## Main Process (`src/main.js`)
* Hosts all Electron IPC handlers (`fb.*` bridge) and project settings.
* **Known Issue**: Claude API key is currently stored in plain text in SQLite settings; needs migration to Electron `safeStorage`.
