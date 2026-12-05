---
type: Playbook
title: Handoff, Setup & Roadmap
description: Unpacking the source bundle, running tests, known issues to fix first, and the 12-step roadmap.
resource: FilmBrain_Handoff.md
tags: [setup, roadmap, handoff, testing]
status: draft
generated:
  by: antigravity/gemini-4-hydrogen
  at: 2026-12-04T22:00:00Z
---

# Handoff, Setup & Roadmap

## Setup & Running
If starting from `filmbrain_source.txt`, unpack it with Node.js 18+:
```powershell
node -e "const fs=require('fs'),p=require('path');const parts=fs.readFileSync('filmbrain_source.txt','utf8').split(/^=== FILE: (.+) ===\n/m);for(let i=1;i<parts.length;i+=2){fs.mkdirSync(p.dirname(parts[i]),{recursive:true});fs.writeFileSync(parts[i],parts[i+1])}"
```
Then install, rebuild native SQLite bindings for Electron, test, and start:
```powershell
cd filmbrain
npm install
npm run rebuild
npm test
npm start
```

## Immediate Priorities (Fix First)
1. **Launch & Debug**: The Electron app has never been launched; run it on a real script and fix any wiring bugs.
2. **Duplicate Scenes Bug**: Update `loadScenes()` / script approval so revised scripts supersede older versions.
3. **API Key Security**: Move Claude API key from plain-text SQLite settings to Electron `safeStorage`.

## Agreed Decisions & Open Questions
* **Decided**: Open-Meteo for weather (free, no key); Final Draft `.fdx` import first; CSV export for payroll/e-sign; PDFs for agency review.
* **Open**: Storyboard image generation provider (Flux via fal/Replicate vs. local GPU) and maps/hospital lookup (Google Maps vs. OpenStreetMap with mandatory human confirmation).

## 12-Step Roadmap (Summary)
1. Run/debug app + fix script version replacement.
2. Edit controls (click-to-edit, undo/history, dictionary UI, locks).
3. Call sheet completion (address, hospital, Open-Meteo weather, per-person call times).
4. Better scheduling (meals, turnaround, daylight, cover sets, OR-Tools).
5. Revision UI + affected-department notifications.
6. Shot lists & storyboards (image provider, reference consistency, animatics).
7. Budget depth (crew sizes, fringes, cast use/holding fees, refreshable rate-card data packs).
8. Compliance depth (permits, COI tracking, deal memos).
9. Operations (crew DB, equipment, catering, daily production reports).
10. Import/export (`.fdx`, Movie Magic, CSV, PDF).
11. Optional approval-gated natural-language assistant & risk engine.
12. Later: agency review portal, multi-user/cloud sync, app signing, React/TS upgrade, OCR.
