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

## Programming courses

Python, JavaScript and Rust are taught from scratch, with the same adaptive engine (placement, FSRS reviews, weak-spot practice). Five kinds of exercise:

| Exercise | You… |
|---|---|
| Predict the output | pick or type what the program prints |
| Fill the blank | choose the missing keyword or operator |
| Order the lines | arrange shuffled lines into a working program |
| Spot the bug | pick the broken line, then see the fix and why |
| Write the code | solve a plain-English task in an editor, with Run and the tests visible |

Code runs **in your browser only**, inside a Web Worker. Nothing is executed on the server.

| Language | Runtime | Write-the-code is checked by |
|---|---|---|
| JavaScript | the browser's own engine | running the tests |
| Python | [Pyodide](https://pyodide.org) (~10 MB, downloaded the first time you press Run) | running the tests |
| Rust | none yet | comparing with the reference answers. A different correct solution may be marked wrong, and the feedback says so |

In `tux`, write-the-code is checked against the reference answers.

Every snippet was run with the real toolchain at build time (python, node, rustc), so outputs, bugs and fixes are verified rather than hand-typed. Items are written in `content/code-src/<language>/*.txt`, and `python tools/build_code.py python javascript rust` rebuilds `content/pairs/<language>-eng.json`. The file format is documented at the top of `tools/build_code.py`.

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
| `tools/build_code.py` | builds and verifies the programming courses from `content/code-src/` |
| `test/` | `npm test` |
| `docs/` | PRD, architecture, schema, API, algorithm, evaluation, content guide, plan |

## Content & licenses

- Sentences: [Tatoeba](https://tatoeba.org), **CC BY 2.0 FR** — each item links to its sentence and names its contributor.
- Mandarin words, pinyin, segmentation: [CC-CEDICT](https://cc-cedict.org), **CC BY-SA 4.0**.
- Japanese typing dictionary: [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) (EDRDG) via jmdict-simplified, **CC BY-SA 4.0**.
- Programming exercises: written for this project, **CC BY-SA 4.0**. Each cites the reference page it teaches from: [Python docs](https://docs.python.org/3/tutorial/), [MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript), or [The Rust Programming Language](https://doc.rust-lang.org/book/).
- Python in the browser: [Pyodide](https://pyodide.org), MPL-2.0, loaded from jsDelivr on demand.
- Code: MIT.

Rebuild content from the sources: `python tools/build_content.py --all` (downloads are cached in `.cache/`). See [docs/CONTENT.md](docs/CONTENT.md) to author, import and review items.

## Docs

[PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Schema](docs/SCHEMA.md) · [API](docs/API.md) · [Algorithm](docs/ALGORITHM.md) · [Evaluation](docs/EVALUATION.md) · [Content guide](docs/CONTENT.md) · [Plan & backlog](docs/PLAN.md)
