# Architecture

```
            ┌──────────────┐        ┌──────────────┐
            │  Web UI      │        │  tux (CLI)   │      views only — no grading
            │ src/public/  │        │ src/tux.py   │      or scheduling logic
            └──────┬───────┘        └──────┬───────┘
                   │      HTTP JSON API    │
                   └──────────┬────────────┘
                     ┌────────▼─────────┐
                     │  src/server.js   │  Express routes (thin)
                     └────────┬─────────┘
                     ┌────────▼─────────┐
                     │ engine/service.js│  orchestration
                     └─┬──────┬──────┬──┘
     ┌─────────────────┘      │      └───────────────────┐
┌────▼──────────┐   ┌─────────▼──────────────┐   ┌───────▼────────┐
│ content.js    │   │ model.js     (ability) │   │ learner.js     │
│ CONTENT DB    │   │ fsrs.js      (reviews) │   │ LEARNER DB     │
│ content/*.json│   │ session.js   (queue)   │   │ data/learner.  │
│ (committed)   │   │ placement.js           │   │   json         │
└────▲──────────┘   │ exercises.js answers.js│   │ (gitignored)   │
     │              │ gamification reports   │   └────────────────┘
┌────┴──────────────┴────────────────────────┘
│ tools/build_content.py  ← Tatoeba exports + CC-CEDICT (cached in .cache/)
└───────────────────────────────────────────
```

## Two databases

| | Content DB | Learner DB |
|---|---|---|
| Where | `content/` (committed) | `data/learner.json` (gitignored) |
| Holds | languages, sources, curricula, pairs → skills → lessons → items | profiles, settings, per-course learner models, attempts, sessions, XP/streak/league |
| Written by | `tools/build_content.py`, the Content screen, `tux content import` | the engine, after every answer |
| Format | one JSON file per language pair | one JSON file, `schemaVersion` + migrations |

A **pair** file (`content/pairs/cmn-eng.json`) stores each item in both languages, so it yields two courses: `cmn_from_eng` and `eng_from_cmn`.

## Stack choice

- **Node 18+ / Express, JSON files.** Zero services to run, one dependency, trivially self-hostable and backup-able. Fine for a single user or a small group. If it ever needs concurrent writers or many users, the two modules that touch disk (`content.js`, `learner.js`) are the only things to swap for SQLite/Postgres.
- **Vanilla JS web UI.** No build step.
- **Python stdlib** for the terminal client and the content builder (bz2/gzip/urllib are built in).
- **Device speech synthesis** for audio — free, offline, no API keys; listening exercises are only offered when a voice for that language exists.

## Request flow (one answer)

1. UI posts `{exerciseId, answer, ms}` to `/api/sessions/:id/answer`.
2. `session.grade` checks it against the exercise's private key (keys never leave the server).
3. `session.applyAttempt` updates skill ability, personal item difficulty, calibration, the FSRS schedule (once per item per day) and the error log.
4. `gamification.recordAnswer` updates XP / streak / league / hearts.
5. The attempt is appended to the log; a wrong answer gets a retry queued at the end of the session.
6. The learner DB is written atomically; feedback is returned.
