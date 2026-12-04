# API

Base `http://localhost:3000/api`. JSON in/out. Errors: `{ "error": "message" }` with 4xx/5xx. The active profile is implicit (local app, no auth).

## Catalogue
| | | |
|---|---|---|
| GET | `/languages` | language catalogue |
| GET | `/sources` | source registry (licenses, attribution) |
| GET | `/courses` | `[{id, learn, from, learnName, fromName, items, skills, coverage, mode, reviewed, regions}]` |
| GET | `/courses/:id` | skills (with item counts), sources |

## Profile & onboarding
| | | |
|---|---|---|
| GET | `/me` | profile, settings, enrolled courses, game summary, option lists |
| PUT | `/me/settings` | `{name?, dailyMinutes?, targetSuccess?, retention?, hearts?, showTranslit?, tts?, goal?, interests?}` |
| POST | `/me/courses` | enrol/update `{courseId, goal, interests[], dailyMinutes}` → sets active |
| POST | `/me/courses/:id/activate` | switch course |
| GET/POST | `/profiles` | list / create `{name}` |
| POST | `/profiles/:id/activate` | switch profile |

## Placement
| | | |
|---|---|---|
| POST | `/placement` | `{courseId?, caps?}` → `{placementId, length, index, exercise}` |
| POST | `/placement/:id/answer` | `{answer, ms}` → `{placementId, feedback, index, exercise | null, result | null}` |
| POST | `/placement/skip` | start as a beginner |

## Sessions
| | | |
|---|---|---|
| POST | `/sessions` | `{minutes?, mode?: daily|review, caps?: {tts, typing}}` → `{sessionId, plan, estMinutes, exercises[]}` |
| POST | `/sessions/:id/answer` | `{exerciseId, answer, ms}` → feedback (below) |
| POST | `/sessions/:id/complete` | `{rating?: 1-5}` → `{stats, bonus, accuracy, game}` (callable again to add a rating) |

**Exercise (public shape)** — `id, type, itemId|itemIds, skill, mode, isNew, retryOf?, followupOf?, p, instruction, prompt{text, lang, translit}?, audio{text, bcp47}?, options[{id, text, lang, translit}]?, tiles[]?, joiner?, hint?, answerLang?, left[]/right[]?`

**Answer formats** — choice: option id · tiles: array of tile strings · typed: string · match: `{mistakes: [itemId…]}` (items mismatched on the first try).

**Feedback** — `correct, typo, note, errorType, explanation, expected, reveal{learn, from, source, license}, results[], xp, retry (exercise|null), heartsOut, removed[], game`

`errorType` ∈ `blank, word_order, missing_word, extra_word, wrong_word, tone, wrong_choice, meaning`.

## Progress & evaluation
| | | |
|---|---|---|
| GET | `/progress?courseId=` | mastery map, due/new counts, next focus, game |
| GET | `/report/weekly?courseId=` | minutes, active days, success, retention, new items, mastery, focus |
| GET | `/metrics?courseId=` | success vs target, calibration, retention buckets, time-to-mastery, engagement, rating |

## Content (CMS)
| | | |
|---|---|---|
| GET | `/content/pairs` | pairs with skills and status counts |
| GET | `/content/pairs/:pair/items?status=&skill=&q=&limit=&offset=` | browse / review queue |
| POST | `/content/pairs/:pair/items` | create or upsert one item or an array |
| PUT | `/content/pairs/:pair/items/:id` | edit (version +1; keeps source unless replaced) |
| DELETE | `/content/pairs/:pair/items/:id` | delete |
| POST | `/content/import` | `{pair, format: csv|json, data}` → `{created, updated, errors[{row, errors}]}` |
| GET | `/content/export/:pair` | full pair JSON |
| GET | `/content/validate/:pair` | `{problems[]}` |
| POST | `/content/reload` | re-read `content/` after editing files by hand |

## Learner data
`GET /export` (whole learner DB) · `POST /import` (replace it).
