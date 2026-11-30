# language-study

Open-source, self-hostable language learning with **adaptive daily sessions** over **openly licensed, per-item-cited content**. Web UI and a terminal client (`tux`) share one engine.

- **25 languages ↔ English, both directions** — Europe, Asia, Africa, the Americas. Learn Mandarin from English or English from Mandarin.
- **Mandarin ↔ English deep course** — 10 skills, ~200 items: CC-CEDICT words with pinyin plus Tatoeba example sentences.
- **Personalised** — placement test, per-skill ability model, FSRS spaced repetition, a 70/20/10 review/new/weak mix sized to your daily minutes, and exercise types chosen to keep you at ~82% success.
- **Honest** — every item links to its source; the Progress screen shows whether personalisation is actually working (success vs target, retention, time to mastery).
- **No lock-in** — content is JSON in the repo, progress is one local file, no accounts, no paid APIs.

## Run it

Requires Node ≥ 18 and Python 3.

```bash
./install.sh        # once
./run.sh            # web UI → http://localhost:3000
./run.sh tux        # same lessons in the terminal
```

Windows without bash: `npm install`, then `python src/run.py`.

## Terminal client

```bash
python src/tux.py                         # menu
python src/tux.py courses --from eng
python src/tux.py enroll cmn_from_eng --goal travel --minutes 10 --interests food,travel
python src/tux.py learn
python src/tux.py progress | report | metrics
python src/tux.py content import my-items.csv --pair cmn-eng
python src/tux.py content review --pair cmn-eng
```

`tux` starts the server in the background if it isn't running.

## Typing other writing systems

Every answer box works on any keyboard — no OS input method needed:

| Language | How you type |
|---|---|
| Russian, Ukrainian | phonetic (`privet` → привет) or the ЙЦУКЕН layout |
| Greek | Greek layout, `;` before a vowel for the accent, final ς automatic |
| Hindi, Bengali | phonetic plus word suggestions (`bolte` → बोलते) |
| Korean | 2-set (dubeolsik) — jamo compose into syllables |
| Japanese | romaji → かな, then pick 漢字 |
| Mandarin | pinyin → pick 汉字 (pinyin answers are accepted too) |
| Vietnamese | Telex (`vieetj` → việt) |
| Arabic, Persian, Thai | standard layouts |

There's an on-screen keyboard (⌨) for each, and an accent row for Latin-script languages. "How to type" under the box lists the keys. The choice is saved per language; "System keyboard" turns it off.

Answers also forgive the usual variants (हिन्दी = हिंदी, hoà = hòa, Arabic vowel marks optional). Missing accents and answers written in Latin letters (`privet`) are accepted but scheduled like a typo, so learning the script still pays off. In `tux`, Latin input is converted for you and shown for confirmation.

The rules live in `src/engine/ime.js`, which is shared by the server and the browser. The pickers' dictionaries (`content/ime/`) come from `python tools/build_ime.py`.

## Layout

| Path | What |
|---|---|
| `content/` | **content DB** — languages, sources, curricula, `pairs/*.json` (committed) |
| `data/learner.json` | **learner DB** — profiles, progress, attempt log (gitignored, created on first run) |
| `src/engine/` | learner model, FSRS, session generator, placement, grading, gamification, reports |
| `src/server.js` | JSON API |
| `src/public/` | web UI |
| `src/tux.py` | terminal UI |
| `tools/build_content.py` | builds `content/pairs/` from Tatoeba + CC-CEDICT |
| `tools/build_ime.py` | builds the typing dictionaries in `content/ime/` |
| `test/` | `npm test` |
| `docs/` | PRD, architecture, schema, API, algorithm, evaluation, content guide, plan |

## Content & licenses

- Sentences: [Tatoeba](https://tatoeba.org), **CC BY 2.0 FR** — each item links to its sentence and names its contributor.
- Mandarin words, pinyin, segmentation: [CC-CEDICT](https://cc-cedict.org), **CC BY-SA 4.0**.
- Japanese typing dictionary: [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) (EDRDG) via jmdict-simplified, **CC BY-SA 4.0**.
- Code: MIT.

Rebuild content from the sources: `python tools/build_content.py --all` (downloads are cached in `.cache/`). See [docs/CONTENT.md](docs/CONTENT.md) to author, import and review items.

## Docs

[PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Schema](docs/SCHEMA.md) · [API](docs/API.md) · [Algorithm](docs/ALGORITHM.md) · [Evaluation](docs/EVALUATION.md) · [Content guide](docs/CONTENT.md) · [Plan & backlog](docs/PLAN.md)
