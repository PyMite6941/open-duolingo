#!/usr/bin/env python3
"""
tux.py — Python CLI for Multi-Language Learning OS.

Shares the same data store as the Node.js web app: data/store.json (one level up
from this file, i.e. the project's data/ directory).

Usage examples:
  python src/tux.py add-language Mandarin --mode primary --minutes 45 --goal conversation
  python src/tux.py add-language French --mode maintenance --minutes 15 --goal travel
  python src/tux.py list-languages
  python src/tux.py add-card --lang <id> --type recognition --front "nǐ hǎo" --back "hello"
  python src/tux.py list-cards --lang <id>
  python src/tux.py due-cards
  python src/tux.py log --lang <id> --type srs --minutes 20 --energy 4
  python src/tux.py dashboard
  python src/tux.py weekly
  python src/tux.py fluency-test <id> 85
  python src/tux.py export --out backup.json
  python src/tux.py import backup.json
"""
import argparse
import json
import os
import sys
import uuid
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, '..', 'data')
STORE_FILE = os.path.join(DATA_DIR, 'store.json')


def ensure_store():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(STORE_FILE):
        seed = {
            "languages": [],
            "cards": [],
            "log": [],
            "settings": {"primary": "", "minutesPerDay": 60, "srsIntervalBase": 1},
            "friends": [],
            "callPartners": []
        }
        with open(STORE_FILE, 'w', encoding='utf-8') as f:
            json.dump(seed, f, indent=2)
def load():
    ensure_store()
    with open(STORE_FILE, 'r', encoding='utf-8') as f:
        return json.load(f)


def save(store):
    with open(STORE_FILE, 'w', encoding='utf-8') as f:
        json.dump(store, f, indent=2)


def uid():
    return str(uuid.uuid4())


def today_str():
    return date.today().isoformat()


def short_id(uid_str):
    return uid_str[:8]


def resolve_lang(store, lang_ref):
    matches = [l for l in store["languages"] if l["id"] == lang_ref or l["id"].startswith(lang_ref)]
    if not matches:
        return None, None
    return matches[0]["id"], matches[0]["name"]


# ---------- Commands ----------

def cmd_add_language(args):
    store = load()
    # Prevent more than one primary
    if args.mode == "primary":
        for l in store["languages"]:
            l["mode"] = "maintenance"
    lang = {
        "id": uid(),
        "name": args.name,
        "level": args.level or "",
        "mode": args.mode,
        "minutesPerDay": args.minutes or (45 if args.mode == "primary" else 15),
        "goal": args.goal or ""
    }
    store["languages"].append(lang)
    save(store)
    print(f"Added language: {lang['name']} [{lang['mode']}] {lang['minutesPerDay']} min/day (id: {short_id(lang['id'])})")
    if lang["mode"] == "primary":
        print("  (set as primary; all other languages moved to maintenance)")


def cmd_list_languages(args):
    store = load()
    if not store["languages"]:
        print("No languages yet. Add one:  tux add-language <name> --mode primary|maintenance")
        return
    print(f"{'ID':<10} {'Name':<15} {'Level':<8} {'Mode':<14} {'Min/Day':<8} {'Goal'}")
    print("-" * 70)
    for l in store["languages"]:
        print(f"{short_id(l['id']):<10} {l['name']:<15} {l['level']:<8} {l['mode']:<14} {l['minutesPerDay']:<8} {l.get('goal', '-')}")


def cmd_edit_language(args):
    store = load()
    for l in store["languages"]:
        if l["id"] == args.id or l["id"].startswith(args.id):
            if args.name: l["name"] = args.name
            if args.level: l["level"] = args.level
            if args.mode:
                l["mode"] = args.mode
                if args.mode == "primary":
                    for other in store["languages"]:
                        if other["id"] != l["id"]:
                            other["mode"] = "maintenance"
            if args.minutes is not None: l["minutesPerDay"] = args.minutes
            if args.goal: l["goal"] = args.goal
            save(store)
            print(f"Updated language: {l['name']} [{l['mode']}] {l['minutesPerDay']} min/day")
            return
    print(f"Language not found: {args.id}")


def cmd_delete_language(args):
    store = load()
    store["languages"] = [l for l in store["languages"] if not (l["id"] == args.id or l["id"].startswith(args.id))]
    remaining_ids = [l["id"] for l in store["languages"]]
    store["cards"] = [c for c in store["cards"] if c["langId"] in remaining_ids]
    store["log"] = [e for e in store["log"] if e["langId"] in remaining_ids]
    save(store)
    print(f"Deleted language {args.id} and its cards and log entries.")


def cmd_fluency_test(args):
    store = load()
    lang_id, lang_name = resolve_lang(store, args.id)
    if not lang_id:
        print(f"Error: language not found: {args.id}")
        sys.exit(1)
    score = args.score
    if score < 0 or score > 100:
        print("Error: score must be 0-100")
        sys.exit(1)
    for l in store["languages"]:
        if l["id"] == lang_id:
            l["fluency"] = score
            if score >= 80 and not l.get("goalReached", False):
                l["goalReached"] = True
                l["mode"] = "maintenance"
                l["minutesPerDay"] = 15
            save(store)
            print(f"Fluency test for {lang_name}: {score}/100")
            if l["goalReached"]:
                print(f"  GOAL REACHED! {lang_name} moved to maintenance mode (15 min/day).")
            else:
                print(f"  Not yet at goal threshold (80). Keep studying as primary.")
            return


def cmd_add_card(args):
    store = load()
    lang_id, lang_name = resolve_lang(store, args.lang)
    if not lang_id:
        print(f"Error: language not found: {args.lang}")
        sys.exit(1)
    card = {
        "id": uid(),
        "langId": lang_id,
        "type": args.type,
        "front": args.front,
        "back": args.back,
        "sentence": args.sentence or "",
        "audio": args.audio or "",
        "source": args.source or "",
        "tags": args.tags or "",
        "nextReview": today_str(),
        "interval": 1,
        "ease": 2.5
    }
    store["cards"].append(card)
    save(store)
    print(f"Added card [{short_id(card['id'])}] ({args.type}): {args.front} -> {args.back}")


def cmd_list_cards(args):
    store = load()
    cards = store["cards"]
    if args.lang:
        lang_id, _ = resolve_lang(store, args.lang)
        if not lang_id:
            print(f"Error: language not found: {args.lang}")
            return
        cards = [c for c in cards if c["langId"] == lang_id]
    if args.due:
        cards = [c for c in cards if c["nextReview"] <= today_str()]
    if not cards:
        print("No cards match.")
        return
    print(f"{'ID':<10} {'Lang':<12} {'Type':<14} {'Next Review':<12} {'Front'}")
    print("-" * 70)
    lang_map = {l["id"]: l["name"] for l in store["languages"]}
    for c in sorted(cards, key=lambda x: x["nextReview"]):
        lang_name = lang_map.get(c["langId"], "?")
        print(f"{short_id(c['id']):<10} {lang_name:<12} {c['type']:<14} {c['nextReview']:<12} {c['front']}")


def cmd_due_cards(args):
    store = load()
    now = today_str()
    due = [c for c in store["cards"] if c["nextReview"] <= now]
    if not due:
        print("No SRS cards due today.")
        return
    print(f"SRS cards due ({len(due)}):")
    lang_map = {l["id"]: l["name"] for l in store["languages"]}
    for c in sorted(due, key=lambda x: x["nextReview"]):
        lang_name = lang_map.get(c["langId"], "?")
        print(f"  [{short_id(c['id'])}] {lang_name} ({c['type']}): {c['front']} -> {c['back']}")


def cmd_log(args):
    store = load()
    lang_id, lang_name = resolve_lang(store, args.lang)
    if not lang_id:
        print(f"Error: language not found: {args.lang}")
        sys.exit(1)
    entry_date = args.date or today_str()
    entry = {
        "id": uid(),
        "date": entry_date,
        "langId": lang_id,
        "type": args.type,
        "minutes": args.minutes,
        "energy": args.energy,
        "notes": args.notes or ""
    }
    store["log"].append(entry)

    # Streak tracking: consecutive days with at least one log entry
    for l in store["languages"]:
        if l["id"] == lang_id:
            last = l.get("lastLogDate", "")
            streak = l.get("streak", 0)
            if entry_date == last:
                pass  # already logged today
            elif last:
                try:
                    last_date = date.fromisoformat(last)
                    entry_date_obj = date.fromisoformat(entry_date)
                    delta = (entry_date_obj - last_date).days
                    if delta == 1:
                        streak += 1
                    elif delta > 1:
                        streak = 1
                    else:
                        streak = 1  # same day edge case
                except ValueError:
                    streak = 1
            else:
                streak = 1
            l["streak"] = streak
            l["lastLogDate"] = entry_date
            break

    save(store)
    streak = next((l.get("streak", 0) for l in store["languages"] if l["id"] == lang_id), 0)
    streak_str = f" | streak: {streak} day{'s' if streak != 1 else ''}" if streak else ""
    print(f"Logged {args.type} for {lang_name}: {args.minutes} min, energy {args.energy}{streak_str}")


def cmd_export(args):
    store = load()
    out = args.out or "llos-export.json"
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(store, f, indent=2)
    print(f"Exported to {out}")


def cmd_import(args):
    with open(args.file, 'r', encoding='utf-8') as f:
        store = json.load(f)
    save(store)
    print(f"Imported {args.file}")


def cmd_dashboard(args):
    store = load()
    now = today_str()
    due = [c for c in store["cards"] if c["nextReview"] <= now]
    print("Multi-Language Learning OS — Dashboard")
    print("=" * 45)
    print(f"Languages: {len(store['languages'])}")
    print(f"SRS cards due: {len(due)}")
    total = sum(l.get("minutesPerDay", 0) for l in store["languages"])
    print(f"Target min/day: {total}")
    print()
    print("Languages:")
    for l in store["languages"]:
        marker = "PRIMARY" if l["mode"] == "primary" else "maint."
        streak = l.get("streak", 0)
        streak_str = f" | streak: {streak} day{'s' if streak != 1 else ''}" if streak else ""
        print(f"  {l['name']} ({l['level']}) - {marker} - {l['minutesPerDay']} min/day{streak_str}")


def cmd_weekly(args):
    store = load()
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    ws = week_start.isoformat()
    week_log = [e for e in store["log"] if e["date"] >= ws]
    by_lang = {}
    for l in store["languages"]:
        by_lang[l["id"]] = {"name": l["name"], "mode": l["mode"], "minutes": 0,
                            "srs": 0, "input": 0, "output": 0, "entries": 0, "energy": 0}
    for e in week_log:
        b = by_lang.get(e["langId"])
        if not b:
            continue
        b["minutes"] += e["minutes"]
        b["entries"] += 1
        b["energy"] += e.get("energy", 3)
        if e["type"] == "srs":
            b["srs"] += 1
        elif e["type"] == "input":
            b["input"] += e["minutes"]
        elif e["type"] == "output":
            b["output"] += 1
    print(f"Weekly review (since {ws}):")
    for b in by_lang.values():
        avg = round(b["energy"] / b["entries"], 1) if b["entries"] else 0
        decision = "keep"
        if b["mode"] == "maintenance" and b["minutes"] < 10:
            decision = "reduce"
        if b["entries"] == 0:
            decision = "pause"
        print(f"  {b['name']} ({b['mode']}): {b['minutes']} min, SRS {b['srs']}, "
              f"input {b['input']}min, output {b['output']} reps, energy {avg} -> {decision.upper()}")






def main():
    parser = argparse.ArgumentParser(
        prog="tux",
        description="Multi-Language Learning OS — Python CLI (shares data/store.json with the web app)."
    )
    sub = parser.add_subparsers(dest="cmd", help="Available commands")

    p = sub.add_parser("add-language", help="Add a language")
    p.add_argument("name")
    p.add_argument("--level", default="", help="CEFR level (A1-C2)")
    p.add_argument("--mode", choices=["primary", "maintenance"], default="primary")
    p.add_argument("--minutes", type=int, help="Target minutes per day")
    p.add_argument("--goal", default="", help="Learning goal")

    p = sub.add_parser("list-languages", help="List all languages")

    p = sub.add_parser("edit-language", help="Edit a language")
    p.add_argument("id", help="Language id (short prefix ok)")
    p.add_argument("--name"); p.add_argument("--level"); p.add_argument("--mode", choices=["primary", "maintenance"])
    p.add_argument("--minutes", type=int); p.add_argument("--goal")

    p = sub.add_parser("delete-language", help="Delete a language and its data")
    p.add_argument("id", help="Language id (short prefix ok)")

    p = sub.add_parser("fluency-test", help="Record a fluency test score (0-100). Score >= 80 marks goal reached and moves to maintenance.")
    p.add_argument("id", help="Language id (short prefix ok)")
    p.add_argument("score", type=int, help="Fluency score 0-100")

    p = sub.add_parser("add-card", help="Add an SRS card")
    p.add_argument("--lang", required=True)
    p.add_argument("--type", choices=["recognition", "production", "sentence", "grammar", "pronunciation"], default="recognition")
    p.add_argument("--front", required=True)
    p.add_argument("--back", required=True)
    p.add_argument("--sentence", default="")
    p.add_argument("--audio", default="")
    p.add_argument("--source", default="")
    p.add_argument("--tags", default="")

    p = sub.add_parser("list-cards", help="List SRS cards")
    p.add_argument("--lang", help="Filter by language id")
    p.add_argument("--due", action="store_true", help="Show only due cards")

    p = sub.add_parser("due-cards", help="Show SRS cards due today")

    p = sub.add_parser("log", help="Log a study session")
    p.add_argument("--lang", required=True)
    p.add_argument("--type", required=True, choices=["srs", "input", "output", "review"])
    p.add_argument("--minutes", type=int, required=True)
    p.add_argument("--energy", type=int, default=3, help="Energy 1-5")
    p.add_argument("--date", default="")
    p.add_argument("--notes", default="")

    sub.add_parser("dashboard", help="Show dashboard summary")
    sub.add_parser("weekly", help="Show weekly review scorecard")

    p = sub.add_parser("export", help="Export data to JSON")
    p.add_argument("--out", default="llos-export.json")

    p = sub.add_parser("import", help="Import data from JSON")
    p.add_argument("file")

    p = sub.add_parser("clear", help="Clear all data")
    p.add_argument("--confirm", action="store_true")

    args = parser.parse_args()
    if not args.cmd:
        parser.print_help()
        print()
        print("Quick start:")
        print("  tux add-language Mandarin --mode primary --minutes 45")
        print("  tux add-language French --mode maintenance --minutes 15")
        print("  tux dashboard")
        return
    globals()["cmd_" + args.cmd.replace("-", "_")](args)


if __name__ == '__main__':
    main()
