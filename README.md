# Multi-Language Learning OS

A lightweight, offline-first study system you can actually run day to day. Combines realistic scheduling, spaced repetition (SRS), comprehensible input/output, and optional memory-palace techniques for discrete memory tasks.

## What this is

A single-file web app (`index.html`) with no build step, no install, no account, and no paid services. Open it in any browser and it works entirely offline. All data lives in your browser's `localStorage` — export JSON anytime to back it up.

It enforces the hard truths from the spec:
- **1 primary language** gets 70–80% of effort; others stay in **maintenance mode** (10–15 min/day).
- Memory palaces are only for arbitrary discrete items (vocab, gender/articles, irregular forms, scripts, phonetics) — never a substitute for input, retrieval, speaking, or listening.
- Explicit rules for keeping / reducing / pausing / dropping a language.

## Quick start (under 60 minutes)

1. Open `index.html` in your browser.
2. **Languages** → add your languages. Mark exactly one as `primary`; the rest `maintenance`.
3. **Settings** → set your daily minutes and confirm the primary language.
4. **SRS Cards** → add your first cards (recognition, production, sentence, grammar, pronunciation).
5. **Memory Palace** → add discrete items only (optional).
6. **Dashboard** → pick a language, log today's session (SRS / input / output / palace), watch the due-card count.
7. **7-Day Plan** → follow the concrete day-by-day tasks.
8. **Weekly Review** → run the scorecard each Sunday; decide keep / reduce / pause / drop.

## Files

| File | Purpose |
|------|---------|
| `index.html` | The study app (single file, offline, localStorage) |
| `README.md` | This file |
| `templates/4-week-starter-plan.md` | Copy-paste 4-week plan |
| `templates/daily-dashboard-template.md` | Daily log template |
| `templates/srs-card-schema.md` | SRS card fields & rules |
| `templates/memory-palace-protocol.md` | Palace build/review/stop rules |
| `templates/weekly-review-template.md` | Weekly scorecard + decisions |
| `templates/maintenance-mode-rules.md` | MED rules + interference |
| `templates/first-7-days.md` | Concrete day-by-day setup |

## Data & backup

- Data is stored in-browser (`localStorage`). It persists until you clear it.
- Use **Settings → Export data (JSON)** to download a backup. Re-import with **Import data (JSON)**.
- To move to another device/browser, export → import.

## Git

This is a git repo. To back it up to GitHub:

```bash
git add .
git commit -m "Initial release: Multi-Language Learning OS"
git remote add origin git@github.com:YOU/multi-language-learning-os.git
git push -u origin master
```

> Note: SSH/HTTPS push is blocked on this machine per your environment notes. Create the GitHub repo and push from a machine with auth, or use a PAT over HTTPS.

## Acceptance criteria (from spec)

- [ ] Set up in under 60 minutes — single HTML file, open and go.
- [ ] Every day has a clear default task — dashboard time blocks + 7-day plan.
- [ ] Distinguishes primary vs maintenance languages — mode chip on every language.
- [ ] Memory palaces only where appropriate — discrete items only, with stop rules.
- [ ] Includes input, output, and retrieval — log types cover SRS/input/output/palace.
- [ ] Explicit rules for dropping or pausing a language — weekly review scorecard.
