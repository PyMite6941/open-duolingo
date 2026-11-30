# language-study — what we're building and why

**One line:** an open-source, self-hostable language-learning app whose daily lesson queue adapts to each learner, built only from openly licensed, per-item-cited content.

**Why.** Popular course apps are closed: their content can't be inspected, corrected or extended, their scheduling can't be tuned, and your progress lives on someone else's server. Open sentence corpora (Tatoeba) and dictionaries (CC-CEDICT) already cover dozens of languages. What's missing is an engine that turns them into short, personalised daily sessions — and is honest about how well it's working.

**What "open" means here**
- Code: MIT. Runs locally with one command; no accounts, no paid APIs, no telemetry.
- Content: every item carries its source URL, author and license. Content lives in plain JSON in the repo and can be edited, imported and exported without code changes.
- Data: learner progress is a local JSON file you can export/import.

**What "personalised" means here** (and how it's measured — see [EVALUATION.md](EVALUATION.md))
- Placement sets the starting point per course.
- Every answer updates an ability estimate per skill and a review date per item.
- Each session is built from *your* due reviews, *your* frontier of new material (your topics first), and *your* recurring mistakes, sized to *your* time budget, at exercise types picked to keep you near *your* target success rate.

**Out of scope:** memory-palace techniques (excluded entirely); copying any commercial course's branding, UI, mascots or content.

---

## PRD (v0.1)

### Users
Self-learners running it for themselves or a small group (multiple local profiles, no auth). Primary persona: an English speaker learning Mandarin, 10 min/day. Secondary: anyone learning English from one of 25 languages (every course is reversible).

### Scope

| # | Area | v0.1 requirement | Status |
|---|---|---|---|
| 1 | Onboarding | Pick "I speak" + "I want to learn" (any direction), goal (travel / conversation / reading / exam / media), 5/10/15/20 min/day, interest topics | ✅ |
| 1 | Placement | 12-question adaptive test → ability estimate; easy items seeded as "known" | ✅ |
| 2 | Exercises | multiple choice (both directions), word bank, sentence ordering, fill-in-blank, matching, typed translation (both directions), listening choice + dictation (device TTS) | ✅ (speaking deferred) |
| 2 | Feedback | immediate correct/incorrect, error-type explanation, expected answer, transliteration, source citation, retry at session end | ✅ |
| 3 | Learner model | per-skill ability + uncertainty, per-item FSRS state, error history, response time, personal item difficulty | ✅ |
| 3 | Session generator | ~70% due review / ~20% new frontier / ~10% weak; time-budget sizing; interleaving; target success 80–85% | ✅ |
| 4 | Content/CMS | courses → skills → lessons → items; CSV/JSON import & export; review queue (draft/imported/reviewed/rejected); versioning; source + license per item | ✅ |
| 4 | AI-assisted drafting | prompt templates + human-review checklist ([CONTENT.md](CONTENT.md)); no in-app AI calls | ✅ docs only |
| 5 | Motivation | XP, levels, daily goal, streak + streak freezes, weekly leagues (promote only), **opt-in** hearts, mastery map, weekly report | ✅ |
| 6 | Self-host | `./run.sh`, seed content committed, tests, docs | ✅ |
| — | Interfaces | web UI and terminal (`tux`) over the same server engine | ✅ |

### Content coverage
- **Mandarin ↔ English** — hand-structured curriculum: 10 skills, ~200 items (120 CC-CEDICT words + 80 Tatoeba sentences with auto pinyin).
- **24 more languages ↔ English** (Europe, Asia, Africa, Americas) — auto-built from Tatoeba: up to 250 sentences in 5 length-graded skills. Languages with too little open data for a real course (under 150 items) are not shipped; Amharic, Yoruba, Zulu, Haitian Creole and Quechua are left out for now.
- All imported items start as `imported` (unreviewed).

### Non-functional
- No network access needed at runtime (content is local; TTS uses the device's voices).
- Accessible: keyboard answering (1–9, Enter), focus styles, `lang`/`dir` on every text (RTL for Arabic/Persian), light/dark.
- Data safety: atomic writes; learner DB schema versioned with migrations.

### Acceptance criteria
- [x] A new user can onboard, take a placement test, and get a personalised daily session.
- [x] Every answer updates the learner model and review schedule.
- [x] The session generator respects time budget and target difficulty.
- [x] Content can be authored and imported without code changes.
- [x] The app runs locally with one command (`./run.sh`).
- [x] No memory-palace features.
- [x] No copied commercial-course assets or content; all content cited.
- [x] Personalisation is explained in plain language (Progress screen, [ALGORITHM.md](ALGORITHM.md)) and measurable (`/api/metrics`).
