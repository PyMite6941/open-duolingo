# Data model

JSON documents, not tables — but the entities map 1:1 to the brief's model. Field names are as stored.

## Content DB (`content/`)

**Language** — `content/languages.json`
`code` (ISO 639-3) · `name` · `native` · `regions[]` · `bcp47` (TTS locale) · `script` · `rtl` · `segment` (`space` | `cedict` | `none`)

**ContentSource** — `content/sources.json`
`id` · `name` · `url` · `downloads` · `license` · `licenseUrl` · `attribution` · `use`

**Course** — derived, not stored: every pair yields `<learn>_from_<from>` in both directions.

**Pair file** — `content/pairs/<lang>-eng.json`
`schemaVersion` · `pair[2]` · `title` · `mode` (`curriculum` | `auto` | `authored`) · `generatedAt` · `generator` · `sources[]` · `stats` · `skills[]` · `lessons[]` · `items[]`

**SkillTag / Unit** — `skills[]`
`id` · `name` · `order` · `cefr` · `cefrEstimated` · `topics[]` · `description`

**Lesson** — `lessons[]`
`id` · `skill` · `title` · `order` · `items[]` (item ids, teaching order)

**Item** (the brief's Item + Exercise source)
| field | meaning |
|---|---|
| `id` | stable across rebuilds: `t<tatoeba id>`, `w<headword>`, `u…` for user items |
| `kind` | `word` \| `sentence` |
| `text{lang: string}` | canonical text in each language |
| `accept{lang: string[]}` | all accepted answers (first = canonical) |
| `translit{lang}` | romanisation, e.g. pinyin; `translitSource` says how it was made |
| `tokens{lang: string[]}` | word tiles for word-bank / ordering |
| `skill`, `topics[]` | skill tag; interest topics |
| `cefr`, `cefrEstimated` | level and whether it's an estimate |
| `difficulty` | prior on a logit scale (≈ −3 easy … +3 hard) |
| `source{id, refs[{url, sentence, author, entry, lang}]}` | per-item citation |
| `license`, `author` | per-item license and author |
| `reviewStatus` | `draft` \| `imported` \| `reviewed` \| `rejected` (rejected items are never taught) |
| `version`, `updatedAt` | bumped on every edit |

Exercises are **generated** from items at session time (`engine/exercises.js`), so one item yields up to 10 exercise types.

**Programming pairs** — `mode: "code"`. Languages with `type: "code"` in `languages.json` also carry `runtime` (`worker` \| `pyodide` \| `null`). They yield one course only (`python_from_eng`, never the reverse). Items are built by `tools/build_code.py` and carry `verified: "executed"`. `kind` is `predict` \| `fill` \| `order` \| `bug` \| `write`; `text.eng` is the task and `text.<lang>` the correct code. Each item also has a `code` object, whose shape depends on the kind:

| kind | `code` fields | exercise types |
|---|---|---|
| `predict` | `source`, `output`, `wrong[]`, `explain` | `code_predict_mc`, `code_predict` |
| `fill` | `source` (with `___`), `answer`, `accept[]`, `wrong[]`, `output` | `code_fill` |
| `order` | `lines[]`, `alt[]`, `output` | `code_order` |
| `bug` | `lines[]`, `bug` (1-based line), `fix`, `why`, `expect`, `actual` | `code_bug` |
| `write` | `solution`, `tests`, `starter`, `accept[]` | `code_write` |

For `code_write`, the browser runs `tests` and reports `{code, run:{ran, passed}}`. If `ran` is false (no runtime, or `tux`), the server compares the submitted code with `accept[]`, ignoring whitespace and comments.

## Learner DB (`data/learner.json`)

```
{ schemaVersion, activeProfile, profiles{}, attempts[], sessions[] }
```

**User / LearnerProfile** — `profiles[id]`
`id` · `name` · `createdAt` · `settings{dailyMinutes, targetSuccess, retention, hearts, showTranslit, tts}` · `activeCourse` · `courses{}` · `game{}`

**Goal + per-course learner model** — `profiles[id].courses[courseId]`
`goal` · `interests[]` · `placement{done, theta, at, answers, correct}` · `calibration` · `ratings[]`
`skills[skillId]` → `{theta, n, lastSeen, masteredAt}` (mastery estimate + uncertainty = 1/√(1+n))
`items[itemId]` → **ReviewState + ErrorLog**: `{seen, correct, bPersonal, fsrs{S, D, last, due, reps, lapses}, errors{type: count}, lastError, history[{at, correct, type}], fromPlacement}`

**Attempt** — `attempts[]`
`id, profileId, courseId, sessionId, itemId, skill, type, mode (review|new|followup|weak|placement), correct, typo, errorType, retry, p (predicted), grade (FSRS 1–4), ms, at, elapsedDays, answer`

**DailySession** — `sessions[]`
`id, kind (session|placement), profileId, courseId, createdAt, minutes, plan{…}, exercises[] (with private keys), done{}, retries, xp, completedAt, stats{}`

**Gamification** — `profiles[id].game`
`xp · days{YYYY-MM-DD: {xp, ms, attempts, correct}} · streak{current, best, lastDay, freezes, frozenDays} · league{tier, weekStart, weekXp, history[]} · hearts{current, max, lastRefill}`

## Migrations

`engine/learner.js` has `SCHEMA_VERSION` and a `MIGRATIONS` map (`n → fn(db)`), applied in order on load. Content files carry `schemaVersion: 1`; the builder preserves `reviewed`/`rejected`/user items when it regenerates a pair.
