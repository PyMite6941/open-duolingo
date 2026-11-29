# Multi-Language Learning OS

Lightweight study system: **one primary language** (learning, 70–80% of effort) + **maintenance mode** for everything else (e.g. maintain French while learning Mandarin). Two interfaces share the **same data store at `/data/`**: a Node.js web app and a Python CLI (`tux.py`).

## Structure

| Path | Purpose |
|------|---------|
| `src/server.js` | Node.js/Express web server (REST API + static UI) |
| `src/public/` | Web UI: `index.html`, `style.css`, `app.js` |
| `tux.py` | Python CLI / optional local API server (shares `/data/store.json`) |
| `data/` | Shared persistent store (`store.json`) — created on first run, gitignored |
| `templates/` | Copy-paste spec deliverables (4-week plan, dashboard, SRS schema, palace protocol, weekly review, maintenance rules, first 7 days) |
| `docs/` | GitHub Pages landing page |
| `install.sh` | One-time setup (Node check + `npm install`) |
| `run.sh` | Start the web server (`http://localhost:3000`) |

## Quick start (under 60 minutes)

```bash
# 1. Install (requires Node.js >= 18)
./install.sh

# 2. Run the web app
./run.sh
# open http://localhost:3000
```

Or use the Python CLI (same `/data/store.json`):

```bash
python tux.py add-language Mandarin --mode primary --minutes 45
python tux.py add-language French --mode maintenance --minutes 15
python tux.py log --lang <id> --type srs --minutes 20 --energy 4
python tux.py dashboard
python tux.py weekly
python tux.py export   # backup store.json
```

## Example: learn Mandarin, maintain French

- **Mandarin (primary):** 30–40 min/day — SRS + graded-reader input + speaking/writing output
- **French (maintenance):** 10–15 min/day — due SRS cards only + one input task
- **Memory palace:** Mandarin tones/characters only (discrete items)
- **Weekly review:** keep / reduce / pause / drop per language

## Data & backup

All data lives in `/data/store.json` — the one shared spot for both the Node.js web app and the Python CLI. The `data/` directory is created on first run and is gitignored so your personal study data is never committed.

Export from the web UI Settings or via `python tux.py export`. Re-import to move between devices.

## Git

```bash
git add .
git commit -m "Multi-Language Learning OS: Node.js web app + Python CLI, shared /data/ store"
git remote add origin git@github.com:YOU/multi-language-learning-os.git
git push -u origin master
```

> SSH/HTTPS push is blocked on this machine per your environment notes. Create the GitHub repo and push from a machine with auth (PAT over HTTPS or SSH key).

## Acceptance criteria

- [ ] Set up in under 60 minutes — `./install.sh` then `./run.sh`
- [ ] Every day has a clear default task — dashboard time blocks + 7-day plan
- [ ] Distinguishes primary vs maintenance languages — mode chip on every language
- [ ] Memory palaces only where appropriate — discrete items only, with stop rules
- [ ] Includes input, output, and retrieval — log types cover SRS/input/output/palace
- [ ] Explicit rules for dropping or pausing a language — weekly review scorecard
- [ ] One shared data store — Node.js web app and Python CLI both use `/data/store.json`
