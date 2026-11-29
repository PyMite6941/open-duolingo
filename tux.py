#!/usr/bin/env python3
"""
tux.py — Python interface for Multi-Language Learning OS.

Shares the same data store as the Node.js app: /data/store.json
Can run as:
  1. A CLI:   python tux.py add-language Mandarin maintenance 10
              python tux.py log --lang <id> --type srs --minutes 20
              python tux.py export
  2. A local web server (Express-compatible API on /api): python tux.py --server
"""
import argparse
import json
import os
import sys
import uuid
from datetime import date, datetime, timedelta

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
STORE_FILE = os.path.join(DATA_DIR, 'store.json')


def ensure_store():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(STORE_FILE):
        with open(STORE_FILE, 'w', encoding='utf-8') as f:
            json.dump({
                "languages": [],
                "cards": [],
                "palace": [],
                "log": [],
                "settings": {"primary": "", "minutesPerDay": 60, "srsIntervalBase": 1}
            }, f, indent=2)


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


# ---------- Commands ----------

def cmd_add_language(args):
    store = load()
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
    print(json.dumps(lang, indent=2))


def cmd_list_languages(args):
    store = load()
    for l in store["languages"]:
        print(f"{l['id']} | {l['name']} ({l['level']}) | {l['mode']} | {l['minutesPerDay']} min/day | {l.get('goal', '-')}")


def cmd_add_card(args):
    store = load()
    card = {
        "id": uid(),
        "langId": args.lang,
        "type": args.type,
        "front": args.front,
        "back": args.back,
        "sentence": args.sentence or "",
        "audio": args.audio or "",
        "source": args.source or "",
        "tags": args.tags or "",
        "palaceHook": args.palace or "",
        "nextReview": today_str(),
        "interval": 1,
        "ease": 2.5
    }
    store["cards"].append(card)
    save(store)
    print(json.dumps(card, indent=2))


def cmd_log(args):
    store = load()
    entry = {
        "id": uid(),
        "date": args.date or today_str(),
        "langId": args.lang,
        "type": args.type,
        "minutes": args.minutes,
        "energy": args.energy,
        "notes": args.notes or ""
    }
    store["log"].append(entry)
    save(store)
    print(json.dumps(entry, indent=2))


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
    palace_due = [p for p in store["palace"] if not p.get("nextReview") or p["nextReview"] <= now]
    print(f"Languages: {len(store['languages'])}")
    print(f"SRS cards due: {len(due)}")
    print(f"Palace reviews due: {len(palace_due)}")
    total = sum(l.get("minutesPerDay", 0) for l in store["languages"])
    print(f"Target min/day: {total}")
    print()
    print("Languages:")
    for l in store["languages"]:
        print(f"  {l['name']} ({l['level']}) - {l['mode']} - {l['minutesPerDay']} min/day")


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


# ---------- Optional web server (shares /data/store.json) ----------

def run_server(port):
    try:
        from http.server import HTTPServer, BaseHTTPRequestHandler
        import urllib.parse as urlparse
    except ImportError:
        print("Python stdlib http.server unavailable.")
        sys.exit(1)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass  # quiet

        def _send(self, code, body, ctype='application/json'):
            data = body if isinstance(body, bytes) else body.encode()
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _read(self):
            length = int(self.headers.get('Content-Length', 0))
            return self.rfile.read(length) if length else b''

        def do_GET(self):
            parsed = urlparse.urlparse(self.path)
            path = parsed.path
            qs = urlparse.parse_qs(parsed.query)
            store = load()

            if path == '/api/health':
                self._send(200, json.dumps({"ok": True, "time": datetime.now().isoformat()}))
            elif path == '/api/languages':
                self._send(200, json.dumps(store["languages"]))
            elif path == '/api/cards':
                cards = store["cards"]
                if qs.get('langId'):
                    cards = [c for c in cards if c['langId'] == qs['langId'][0]]
                if qs.get('type'):
                    cards = [c for c in cards if c['type'] == qs['type'][0]]
                if qs.get('status') == 'due':
                    cards = [c for c in cards if c['nextReview'] <= today_str()]
                self._send(200, json.dumps(cards))
            elif path == '/api/palace':
                palace = store["palace"]
                if qs.get('langId'):
                    palace = [p for p in palace if p.get('langId') == qs['langId'][0]]
                self._send(200, json.dumps(palace))
            elif path == '/api/log':
                log = store["log"]
                if qs.get('date'):
                    log = [e for e in log if e['date'] == qs['date'][0]]
                self._send(200, json.dumps(log))
            elif path == '/api/settings':
                self._send(200, json.dumps(store["settings"]))
            elif path == '/api/export':
                self._send(200, json.dumps(store, indent=2))
            else:
                self._send(404, json.dumps({"error": "not found"}))

        def do_POST(self):
            parsed = urlparse.urlparse(self.path)
            path = parsed.path
            body = json.loads(self._read() or b'{}')
            store = load()

            if path == '/api/languages':
                lang = {
                    "id": uid(),
                    "name": body.get("name", ""),
                    "level": body.get("level", ""),
                    "mode": body.get("mode", "primary"),
                    "minutesPerDay": body.get("minutesPerDay", 45),
                    "goal": body.get("goal", "")
                }
                store["languages"].append(lang)
                save(store)
                self._send(201, json.dumps(lang))
            elif path == '/api/cards':
                card = {
                    "id": uid(),
                    "langId": body.get("langId", ""),
                    "type": body.get("type", "recognition"),
                    "front": body.get("front", ""),
                    "back": body.get("back", ""),
                    "sentence": body.get("sentence", ""),
                    "audio": body.get("audio", ""),
                    "source": body.get("source", ""),
                    "tags": body.get("tags", ""),
                    "palaceHook": body.get("palaceHook", ""),
                    "nextReview": today_str(),
                    "interval": 1,
                    "ease": 2.5
                }
                store["cards"].append(card)
                save(store)
                self._send(201, json.dumps(card))
            elif path == '/api/palace':
                entry = {
                    "id": uid(),
                    "palace": body.get("palace", ""),
                    "locus": body.get("locus", ""),
                    "langId": body.get("langId", ""),
                    "item": body.get("item", ""),
                    "encoding": body.get("encoding", ""),
                    "nextReview": body.get("nextReview") or today_str()
                }
                store["palace"].append(entry)
                save(store)
                self._send(201, json.dumps(entry))
            elif path == '/api/log':
                entry = {
                    "id": uid(),
                    "date": body.get("date") or today_str(),
                    "langId": body.get("langId", ""),
                    "type": body.get("type", ""),
                    "minutes": body.get("minutes", 0),
                    "energy": body.get("energy", 3),
                    "notes": body.get("notes", "")
                }
                store["log"].append(entry)
                save(store)
                self._send(201, json.dumps(entry))
            elif path == '/api/import':
                save(body)
                self._send(200, json.dumps({"ok": True}))
            else:
                self._send(404, json.dumps({"error": "not found"}))

    httpd = HTTPServer(('127.0.0.1', port), Handler)
    print(f"Python server on http://127.0.0.1:{port} (data: {STORE_FILE})")
    httpd.serve_forever()


def main():
    parser = argparse.ArgumentParser(description="Multi-Language Learning OS — Python interface")
    sub = parser.add_subparsers(dest='cmd')

    p = sub.add_parser('add-language'); p.add_argument('name'); p.add_argument('--level', default=''); p.add_argument('--mode', default='primary'); p.add_argument('--minutes', type=int); p.add_argument('--goal', default='')
    sub.add_parser('list-languages')
    p = sub.add_parser('add-card'); p.add_argument('--lang', required=True); p.add_argument('--type', default='recognition'); p.add_argument('--front', required=True); p.add_argument('--back', required=True); p.add_argument('--sentence', default=''); p.add_argument('--audio', default=''); p.add_argument('--source', default=''); p.add_argument('--tags', default=''); p.add_argument('--palace', default='')
    p = sub.add_parser('log'); p.add_argument('--lang', required=True); p.add_argument('--type', required=True); p.add_argument('--minutes', type=int, required=True); p.add_argument('--energy', type=int, default=3); p.add_argument('--date'); p.add_argument('--notes', default='')
    sub.add_parser('dashboard')
    sub.add_parser('weekly')
    p = sub.add_parser('export'); p.add_argument('--out')
    p = sub.add_parser('import'); p.add_argument('file')
    p = sub.add_parser('server'); p.add_argument('--port', type=int, default=3001)

    args = parser.parse_args()
    if not args.cmd:
        parser.print_help(); return
    if args.cmd == 'server':
        run_server(args.port)
        return
    globals()['cmd_' + args.cmd.replace('-', '_')](args)


if __name__ == '__main__':
    main()
