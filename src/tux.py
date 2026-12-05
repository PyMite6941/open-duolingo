#!/usr/bin/env python3
"""
tux.py — terminal client for language-study.

Shows the same content and uses the same engine as the web app: it talks to the local server's API
(starting it in the background if needed). Nothing is graded or scheduled in this file.

    python src/tux.py                     # interactive menu
    python src/tux.py learn [--minutes 10]
    python src/tux.py placement [--skip]
    python src/tux.py progress | report | metrics
    python src/tux.py courses [--from eng]
    python src/tux.py enroll cmn_from_eng [--goal travel] [--minutes 10] [--interests food,travel]
    python src/tux.py use eng_from_cmn
    python src/tux.py settings [--minutes 15] [--hearts on|off] [--translit on|off] [--target 0.85]
    python src/tux.py profile [list | new NAME | use ID]
    python src/tux.py content import FILE --pair cmn-eng      # .csv or .json
    python src/tux.py content review --pair cmn-eng           # approve/reject imported items
    python src/tux.py content validate --pair cmn-eng
    python src/tux.py content export --pair cmn-eng > cmn-eng.json
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = os.environ.get("PORT", "3000")
BASE = f"http://localhost:{PORT}/api"

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8")
    except Exception:
        pass

USE_COLOR = sys.stdout.isatty() and os.environ.get("NO_COLOR") is None
if os.name == "nt" and USE_COLOR:
    os.system("")  # enable ANSI escapes on Windows terminals


def c(text, code):
    return f"\033[{code}m{text}\033[0m" if USE_COLOR else str(text)


bold = lambda t: c(t, "1")
dim = lambda t: c(t, "2")
green = lambda t: c(t, "32")
red = lambda t: c(t, "31")
blue = lambda t: c(t, "34")
yellow = lambda t: c(t, "33")


# ------------------------------------------------------------------------------ server + api
class ApiError(Exception):
    pass


def request(path, body=None, method=None, raw=False):
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method or ("POST" if body is not None else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read().decode("utf-8")
            if raw:
                return text
            return json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode("utf-8")).get("error")
        except Exception:
            msg = e.reason
        raise ApiError(msg)


def server_up():
    try:
        with urllib.request.urlopen(BASE + "/health", timeout=1) as r:
            return r.status == 200
    except Exception:
        return False


def ensure_server():
    if server_up():
        return
    print(dim(f"starting local server on port {PORT}…"))
    kwargs = {}
    if os.name == "nt":
        kwargs["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    log = open(os.path.join(ROOT, "data", "server.log"), "a") if os.path.isdir(os.path.join(ROOT, "data")) else subprocess.DEVNULL
    subprocess.Popen(["node", os.path.join(ROOT, "src", "server.js")], cwd=ROOT, env={**os.environ, "PORT": PORT},
                     stdout=log, stderr=log, stdin=subprocess.DEVNULL, **kwargs)
    for _ in range(40):
        if server_up():
            return
        time.sleep(0.25)
    sys.exit(red("could not start the server — run `npm install` first, or start it with ./run.sh"))


# ------------------------------------------------------------------------------ helpers
def ask(prompt, default=None):
    try:
        val = input(prompt).strip()
    except EOFError:
        raise KeyboardInterrupt  # input closed: stop cleanly instead of re-prompting forever
    return val or default


def pct(v):
    return "—" if v is None else f"{round(v * 100)}%"


def bar(frac, width=20):
    n = int(round(max(0, min(1, frac)) * width))
    return green("█" * n) + dim("░" * (width - n))


def show_text(card, settings):
    if not card:
        return ""
    out = bold(card["text"])
    if card.get("translit") and settings.get("showTranslit"):
        out += "  " + dim(card["translit"])
    return out


def header(me):
    g = me["game"]
    parts = [f"🔥 {g['streak']['current']}", f"⭐ {g['today']['xp']}/{g['today']['goalXp']} XP", f"Lv {g['level']}", f"🏅 {g['league']['name']}"]
    if g.get("hearts"):
        parts.append(f"❤ {g['hearts']['current']}/{g['hearts']['max']}")
    print(dim("  ·  ".join(parts)))


# ------------------------------------------------------------------------------ exercises
def run_exercise(ex, settings, index, total):
    """Render one exercise in the terminal, return (answer, ms)."""
    print()
    tag = " [new]" if ex.get("isNew") else " [retry]" if ex.get("retryOf") else ""
    print(dim(f"{index + 1}/{total}") + yellow(tag) + "  " + bold(ex["instruction"]))
    if ex.get("prompt"):
        print("   " + show_text(ex["prompt"], settings))
    if ex.get("hint"):
        print("   " + dim(ex["hint"]["text"]))
    start = time.time()
    t = ex["type"]
    if t.startswith("code_"):
        return run_code_exercise(ex, start)
    if ex.get("options"):
        for i, o in enumerate(ex["options"]):
            print(f"   {i + 1}) {show_text(o, settings)}")
        while True:
            v = ask("   > ", "")
            if v.isdigit() and 1 <= int(v) <= len(ex["options"]):
                return ex["options"][int(v) - 1]["id"], int((time.time() - start) * 1000)
            print(dim("   type the number of your answer"))
    if ex.get("tiles"):
        tiles = ex["tiles"]
        print("   " + "  ".join(f"{dim(str(i + 1))}:{t_}" for i, t_ in enumerate(tiles)))
        v = ask("   numbers in order (e.g. 3 1 2), or type the sentence > ", "")
        parts = v.split()
        if parts and all(p.isdigit() and 1 <= int(p) <= len(tiles) for p in parts):
            return [tiles[int(p) - 1] for p in parts], int((time.time() - start) * 1000)
        return v, int((time.time() - start) * 1000)
    if t == "match":
        letters = "abcdefgh"
        for i, (l, r) in enumerate(zip(ex["left"], ex["right"])):
            print(f"   {i + 1}) {show_text(l, settings):<30}   {letters[i]}) {show_text(r, settings)}")
        v = ask("   pairs (e.g. 1b 2a 3d 4c) > ", "")
        chosen = {}
        for tok in v.split():
            if len(tok) >= 2 and tok[:-1].isdigit() and tok[-1] in letters:
                chosen[int(tok[:-1]) - 1] = letters.index(tok[-1])
        mistakes = []
        for i, l in enumerate(ex["left"]):
            j = chosen.get(i)
            if j is None or j >= len(ex["right"]) or ex["right"][j]["id"] != l["id"]:
                mistakes.append(l["id"])
        return {"mistakes": mistakes}, int((time.time() - start) * 1000)
    lang = ex.get("answerLang")
    hint = " (characters or pinyin)" if lang == "cmn" else ""
    v = ask(f"   type your answer{hint} > ", "")
    return convert_offer(lang, v), int((time.time() - start) * 1000)


def print_code(text):
    print(dim("   ┌" + "─" * 40))
    for line in text.split("\n"):
        print(dim("   │ ") + line)
    print(dim("   └" + "─" * 40))


def read_block(prompt, end_on_blank):
    """Several lines of input. Output answers end on an empty line; code ends on a line with just '.'."""
    print(dim(f"   {prompt}"))
    lines = []
    while True:
        try:
            line = input("   | ")
        except EOFError:
            raise KeyboardInterrupt
        if (end_on_blank and line == "" and lines) or (not end_on_blank and line.strip() == "."):
            break
        lines.append(line)
    return "\n".join(lines)


def run_code_exercise(ex, start):
    ms = lambda: int((time.time() - start) * 1000)
    if ex.get("bugPick"):
        for o in ex["options"]:
            print(f"   {dim(str(o['line']).rjust(2))}  {o['text']}")
        valid = {str(o["line"]): o["id"] for o in ex["options"]}
        while True:
            v = ask("   line number > ", "")
            if v in valid:
                return valid[v], ms()
            print(dim("   type the number of the line with the bug"))
    if ex.get("code"):
        print_code(ex["code"]["text"])
    if ex.get("options"):
        for i, o in enumerate(ex["options"]):
            print(f"   {i + 1}) {o['text']}")
        while True:
            v = ask("   > ", "")
            if v.isdigit() and 1 <= int(v) <= len(ex["options"]):
                return ex["options"][int(v) - 1]["id"], ms()
            print(dim("   type the number of your answer"))
    if ex.get("tiles"):
        tiles = ex["tiles"]
        for i, line in enumerate(tiles):
            print(f"   {dim(str(i + 1).rjust(2))}: {line}")
        while True:
            parts = ask("   line numbers in order (e.g. 3 1 2) > ", "").split()
            if parts and all(p.isdigit() and 1 <= int(p) <= len(tiles) for p in parts):
                return [tiles[int(p) - 1] for p in parts], ms()
    if ex.get("answerKind") == "output":
        return read_block("type exactly what it prints (empty line to finish)", True), ms()
    if ex.get("editor"):
        print(dim("   tests:"))
        print_code(ex.get("tests", ""))
        print(dim("   (the terminal checks against the answer key; the web app runs your code against the tests)"))
        code = read_block("write your code (a line with just . to finish)", False)
        return {"code": code, "run": {"ran": False}}, ms()
    return ask("   > ", ""), ms()


def convert_offer(lang, typed):
    """Typed in Latin letters for a language with its own script/typing scheme: offer the converted text."""
    if not typed or lang == "cmn" or not typed.isascii() or not any(c.isalpha() for c in typed):
        return typed
    try:
        conv = request("/ime/convert", {"lang": lang, "text": typed})["text"]
    except ApiError:
        return typed
    if not conv or conv == typed:
        return typed
    pick = ask(f"   -> {bold(conv)}   {dim('[Enter] use this / k keep what I typed / or type a correction')} > ", "")
    if pick.lower() == "k":
        return typed
    return pick if pick else conv


def show_feedback(fb, ex, settings):
    if fb.get("correct"):
        print("   " + green("✓ correct") + (yellow("  (watch the spelling)") if fb.get("typo") else ""))
        if fb.get("typo") and fb.get("expected"):
            print("   " + dim("expected: ") + fb["expected"])
    else:
        print("   " + red("✗ not quite") + ("  " + fb["explanation"] if fb.get("explanation") else ""))
        if fb.get("expected"):
            print("   " + dim("correct: ") + bold(fb["expected"]))
        if fb.get("retry"):
            print("   " + dim("this one comes back at the end"))
    if fb.get("note"):
        print("   " + dim(fb["note"]))
    rv = fb.get("reveal") or {}
    learn = rv.get("learn") or {}
    if learn.get("translit") and settings.get("showTranslit"):
        print("   " + dim(f"{learn['text']} · {learn['translit']}"))
    src = rv.get("source") or {}
    refs = [r.get("url") for r in src.get("refs", []) if r.get("url")]
    if refs:
        print("   " + dim(f"source: {src.get('id')} {refs[0]} · {rv.get('license', '')}"))


# ------------------------------------------------------------------------------ commands
def cmd_learn(args):
    me = request("/me")
    if not me["activeCourse"]:
        print("No course yet — run: tux courses, then tux enroll <course id>")
        return
    if not me["course"]["placement"]["done"]:
        print("Placement first:")
        return cmd_placement(argparse.Namespace(skip=False))
    header(me)
    s = request("/sessions", {"minutes": args.minutes or me["settings"]["dailyMinutes"], "caps": {"tts": False, "typing": True}})
    plan = s["plan"]
    print(dim(f"session: {plan['review']} review · {plan['new']} new · {plan['weak']} tricky · ~{s['estMinutes']} min"))
    queue = list(s["exercises"])
    if not queue:
        print("Nothing to study right now — no reviews due and no new material.")
        return
    i = 0
    try:
        while i < len(queue):
            ex = queue[i]
            answer, ms = run_exercise(ex, me["settings"], i, len(queue))
            fb = request(f"/sessions/{s['sessionId']}/answer", {"exerciseId": ex["id"], "answer": answer, "ms": ms})
            show_feedback(fb, ex, me["settings"])
            if fb.get("retry"):
                queue.append(fb["retry"])
            if fb.get("heartsOut") and fb.get("removed"):
                removed = set(fb["removed"])
                queue = queue[: i + 1] + [e for e in queue[i + 1:] if not (e["id"] in removed and e["mode"] in ("new", "followup"))]
                print(yellow("   out of hearts — the rest of this session is review only"))
            i += 1
    except KeyboardInterrupt:
        print("\n" + dim("stopped early — progress so far is saved"))
    rating = ask("\nHow did that feel? 1–5 (enter to skip) > ", "")
    done = request(f"/sessions/{s['sessionId']}/complete", {"rating": int(rating) if rating and rating.isdigit() else None})
    st = done["stats"]
    print(bold(f"\nDone: {st['xp']} XP · {pct(done['accuracy'])} first-try · {st['newItems']} new items"))
    g = done["game"]
    print(dim(f"streak {g['streak']['current']} · level {g['level']} · {g['league']['name']} league ({g['league']['weekXp']} XP this week)"))


def cmd_placement(args):
    me = request("/me")
    if args.skip:
        r = request("/placement/skip", {})
        print("Starting from the beginning." if not r["knownItems"] else f"{r['knownItems']} items marked known.")
        return
    print(bold("Placement test") + dim(" — 12 adaptive questions; it gets harder or easier as you answer."))
    if (ask("Take it now? [Y/n] ", "y") or "y").lower().startswith("n"):
        request("/placement/skip", {})
        print("Starting from the beginning.")
        return
    cur = request("/placement", {"caps": {"tts": False}})
    while cur.get("exercise"):
        ex = cur["exercise"]
        answer, ms = run_exercise(ex, me["settings"], cur["index"], cur["length"])
        cur = request(f"/placement/{cur['placementId']}/answer", {"answer": answer, "ms": ms})
        print("   " + (green("✓") if cur["feedback"]["correct"] else red("✗ ") + dim(cur["feedback"]["expected"])))
    known = cur["result"]["knownItems"]
    print(bold("\nPlacement done. ") + (f"{known} items you already know will come back as quick reviews." if known else "We'll start from the beginning."))


def cmd_progress(_args):
    p = request("/progress")
    header(request("/me"))
    print(bold(p["title"]) + dim(f"  · goal {p['goal']} · {p['due']} due · {p['newAvailable']} new left"))
    for s in p["mastery"]:
        print(f"  {s['name'][:26]:<26} {bar(s['mastery'])} {pct(s['mastery']):>4}  {dim(str(s['seen']) + '/' + str(s['total']) + ' seen')}"
              + (yellow(f"  {s['due']} due") if s["due"] else ""))
    print("\n" + bold("Next focus: ") + p["focus"]["text"])


def cmd_report(_args):
    w = request("/report/weekly")
    print(bold("This week"))
    print(f"  {w['minutes']} min · {w['activeDays']}/7 days · {w['attempts']} answers · {w['newItems']} new items")
    print(f"  first-try success {pct(w['successRate'])} · retention {pct(w['retention'])}")
    print(bold("Next focus: ") + w["focus"]["text"])


def cmd_metrics(_args):
    m = request("/metrics")
    sr = m["successRate"]
    print(bold("Is personalisation working?"))
    print(f"  success: last 50 {pct(sr['last50'])} vs target {pct(sr['target'])} (overall {pct(sr['overall'])}, n={sr['n']})")
    print(f"  model predicted {pct(m['calibration']['meanPredicted'])} on average · drift {m['calibration']['drift']}")
    r = m["retention"]
    print("  retention: " + " · ".join(f"{k} {pct(v['rate'])} (n={v['n']})" for k, v in r.items()))
    ttm = ", ".join(f"{t['skill']} {t['days']}d" for t in m["timeToMastery"]) or "no skill mastered yet"
    print(f"  time to mastery: {ttm}")
    e = m["engagement"]
    print(f"  sessions {e['sessionsCompleted']}/{e['sessionsStarted']} completed · {e['activeDays14']} active days / 14")
    print(f"  rating {m['rating']['average'] or '—'} / 5 ({m['rating']['n']})")


def cmd_courses(args):
    courses = request("/courses")
    me = request("/me")
    enrolled = {e["courseId"] for e in me["enrolled"]}
    for co in courses:
        if args.src and co["from"] != args.src:
            continue
        mark = green("●") if co["id"] == me["activeCourse"] else blue("○") if co["id"] in enrolled else " "
        print(f" {mark} {co['id']:<14} {co['learnName']} from {co['fromName']:<12} {dim(str(co['items']) + ' items · ' + co['coverage'])}")
    print(dim("\nenroll with: tux enroll <id>   (every course has a reverse, e.g. cmn_from_eng / eng_from_cmn)"))


def cmd_enroll(args):
    me = request("/me")
    goal = args.goal
    while goal not in me["options"]["goals"]:
        if goal:
            print(dim(f"   pick one of: {', '.join(me['options']['goals'])}"))
        goal = ask(f"goal {me['options']['goals']} [conversation] > ", "conversation")
    minutes = args.minutes or int(ask("daily minutes [10] > ", "10"))
    interests = args.interests.split(",") if args.interests else [t for t in (ask(f"topics, comma separated {me['options']['topics']} > ", "") or "").split(",") if t]
    request("/me/courses", {"courseId": args.course, "goal": goal, "dailyMinutes": minutes, "interests": [t.strip() for t in interests]})
    print(green(f"enrolled in {args.course}"))
    cmd_placement(argparse.Namespace(skip=False))


def cmd_use(args):
    request(f"/me/courses/{args.course}/activate", {})
    print(green(f"now studying {args.course}"))


def onoff(v):
    return None if v is None else v.lower() in ("on", "yes", "true", "1")


def cmd_settings(args):
    patch = {k: v for k, v in {
        "dailyMinutes": args.minutes, "hearts": onoff(args.hearts), "showTranslit": onoff(args.translit),
        "targetSuccess": args.target, "goal": args.goal, "name": args.name,
    }.items() if v is not None}
    me = request("/me/settings", patch, method="PUT") if patch else request("/me")
    s = me["settings"]
    print(f"name {me['name']} · {s['dailyMinutes']} min/day · target {pct(s['targetSuccess'])} · retention {pct(s['retention'])}")
    print(f"hearts {'on' if s['hearts'] else 'off'} · transliteration {'on' if s['showTranslit'] else 'off'}")
    if me.get("course"):
        print(f"course {me['course']['courseId']} · goal {me['course']['goal']} · topics {', '.join(me['course']['interests']) or '—'}")


def cmd_profile(args):
    if args.action == "new":
        request("/profiles", {"name": args.value or "Learner"})
        print(green("created and switched — run: tux courses"))
    elif args.action == "use":
        request(f"/profiles/{args.value}/activate", {})
        print(green("switched"))
    else:
        data = request("/profiles")
        for p in data["profiles"]:
            print((green("● ") if p["id"] == data["active"] else "  ") + f"{p['id']}  {p['name']}  {dim(p['activeCourse'] or '')}")


def cmd_content(args):
    pair = args.pair
    if args.action == "import":
        path = args.file
        fmt = "json" if path.lower().endswith(".json") else "csv"
        with open(path, encoding="utf-8") as f:
            data = f.read()
        r = request("/content/import", {"pair": pair, "format": fmt, "data": data})
        print(green(f"created {r['created']}, updated {r['updated']}"))
        for e in r["errors"]:
            print(red(f"  row {e['row']}: {'; '.join(e['errors'])}"))
    elif args.action == "validate":
        r = request(f"/content/validate/{pair}")
        if not r["problems"]:
            print(green(f"all {r['items']} items valid"))
        for p in r["problems"][:100]:
            print(red(f"  {p['id']}: {p['problem']}"))
    elif args.action == "export":
        sys.stdout.write(request(f"/content/export/{pair}", raw=True))
    elif args.action == "review":
        status = args.status or "imported"
        q = urllib.parse.urlencode({"status": status, "limit": 500})
        items = request(f"/content/pairs/{pair}/items?{q}")["items"]
        a, b = pair.split("-")
        print(dim(f"{len(items)} {status} items — [a]pprove, [r]eject, [s]kip, [q]uit"))
        for it in items:
            tr = it.get("translit", {}).get(a)
            print("\n" + bold(it["text"][a]) + (dim("  " + tr) if tr else "") + "\n" + it["text"][b])
            refs = [r_.get("url") for r_ in it.get("source", {}).get("refs", []) if r_.get("url")]
            print(dim(f"{it['skill']} · {it['license']} · {refs[0] if refs else it.get('source', {}).get('id')}"))
            v = (ask("> ", "s") or "s").lower()
            if v.startswith("q"):
                break
            if v.startswith("a") or v.startswith("r"):
                request(f"/content/pairs/{pair}/items/{urllib.parse.quote(it['id'])}",
                        {"reviewStatus": "reviewed" if v.startswith("a") else "rejected"}, method="PUT")


def menu():
    while True:
        me = request("/me")
        print()
        print(bold("language-study") + (dim(f"  · {me['activeCourse']}") if me["activeCourse"] else ""))
        header(me)
        print("  1) Learn   2) Progress   3) Weekly report   4) Metrics   5) Courses   6) Settings   7) Quit")
        v = ask("> ", "7")
        try:
            if v == "1":
                if not me["activeCourse"]:
                    cmd_courses(argparse.Namespace(src="eng"))
                    cid = ask("course id to start > ")
                    if cid:
                        cmd_enroll(argparse.Namespace(course=cid, goal=None, minutes=None, interests=None))
                else:
                    cmd_learn(argparse.Namespace(minutes=None))
            elif v == "2":
                cmd_progress(None)
            elif v == "3":
                cmd_report(None)
            elif v == "4":
                cmd_metrics(None)
            elif v == "5":
                cmd_courses(argparse.Namespace(src=None))
            elif v == "6":
                cmd_settings(argparse.Namespace(minutes=None, hearts=None, translit=None, target=None, goal=None, name=None))
            else:
                return
        except ApiError as e:
            print(red(str(e)))


def main():
    ap = argparse.ArgumentParser(prog="tux", description="language-study in the terminal")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("learn"); p.add_argument("--minutes", type=int)
    p = sub.add_parser("placement"); p.add_argument("--skip", action="store_true")
    sub.add_parser("progress"); sub.add_parser("report"); sub.add_parser("metrics")
    p = sub.add_parser("courses"); p.add_argument("--from", dest="src")
    p = sub.add_parser("enroll"); p.add_argument("course"); p.add_argument("--goal"); p.add_argument("--minutes", type=int); p.add_argument("--interests")
    p = sub.add_parser("use"); p.add_argument("course")
    p = sub.add_parser("settings")
    for k in ("hearts", "translit", "goal", "name"):
        p.add_argument(f"--{k}")
    p.add_argument("--minutes", type=int); p.add_argument("--target", type=float)
    p = sub.add_parser("profile"); p.add_argument("action", nargs="?", default="list", choices=["list", "new", "use"]); p.add_argument("value", nargs="?")
    p = sub.add_parser("content"); p.add_argument("action", choices=["import", "review", "validate", "export"])
    p.add_argument("file", nargs="?"); p.add_argument("--pair", required=True); p.add_argument("--status")
    args = ap.parse_args()

    ensure_server()
    handlers = {"learn": cmd_learn, "placement": cmd_placement, "progress": cmd_progress, "report": cmd_report,
                "metrics": cmd_metrics, "courses": cmd_courses, "enroll": cmd_enroll, "use": cmd_use,
                "settings": cmd_settings, "profile": cmd_profile, "content": cmd_content}
    try:
        if not args.cmd:
            menu()
        else:
            if args.cmd == "content" and args.action == "import" and not args.file:
                ap.error("content import needs a FILE")
            handlers[args.cmd](args)
    except ApiError as e:
        sys.exit(red(str(e)))
    except KeyboardInterrupt:
        print()


if __name__ == "__main__":
    main()
