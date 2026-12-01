#!/usr/bin/env python3
"""
build_code.py — programming-language courses: content/code-src/<lang>/*.txt -> content/pairs/<lang>-eng.json

    python tools/build_code.py              # all languages that have sources
    python tools/build_code.py python rust  # some

Every snippet is RUN with the local toolchain while building, so outputs shown to learners come from
execution, never from memory. A build fails if an item does not behave as written:
  predict  the program's real stdout becomes the answer
  fill     the code with the answer filled in must run (and match `expect:` if given)
  order    the lines in order must run
  bug      the buggy program must fail or print something other than `expect:`; the fixed one must pass
  write    the solution must pass the tests

Source format (one file per skill, items separated by '=== '):

    @skill basics | First steps | A1
    @ref python-docs | Tutorial: An informal introduction | https://docs.python.org/3/tutorial/introduction.html

    === predict py-precedence | d=-2
    explain: * binds tighter than +, so 3 * 4 happens first.
    wrong: 20 | 9
    ---
    print(2 + 3 * 4)

    === fill py-len
    task: Print how many items the list has.
    answer: len
    wrong: size | count | length
    ---
    xs = [3, 1, 4]
    print(___(xs))

    === bug py-sum
    task: This should print 6.
    expect: 6
    bug: 3
    fix:     total += x
    why: `total = x` replaces the running total instead of adding to it.
    ---
    total = 0
    for x in [1, 2, 3]:
        total = x
    print(total)

    === write py-double
    task: Write a function double(n) that returns n times two.
    accept: (optional, for languages that cannot run in the browser) alternative solutions, one per line
    ---
    def double(n):
        return n * 2
    --- tests
    assert double(3) == 6

Per-item `ref:` (source id | title | url) overrides the skill's @ref. Items are original writing that
cites the official documentation section it teaches; they are licensed CC BY-SA 4.0.
"""
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "content")
SRC = os.path.join(CONTENT, "code-src")
PAIRS = os.path.join(CONTENT, "pairs")
MIN_ITEMS = 150  # same bar as spoken languages: no thin courses

KINDS = ("predict", "fill", "order", "bug", "write")
LEVEL_D = {"A1": -2.0, "A2": -1.0, "B1": 0.0, "B2": 1.0, "C1": 2.0}


# ------------------------------------------------------------------------------ runners
def _run(cmd, cwd, stdin=""):
    try:
        p = subprocess.run(cmd, cwd=cwd, input=stdin, capture_output=True, text=True, encoding="utf-8", timeout=60)
    except subprocess.TimeoutExpired:
        return False, "", "timeout"
    return p.returncode == 0, p.stdout.replace("\r\n", "\n"), p.stderr


def run_python(code, tmp):
    path = os.path.join(tmp, "main.py")
    open(path, "w", encoding="utf-8").write(code)
    return _run([sys.executable, "-I", "-X", "utf8", path], tmp)


def run_javascript(code, tmp):
    path = os.path.join(tmp, "main.js")
    open(path, "w", encoding="utf-8").write(code)
    return _run(["node", path], tmp)


def rust_wrap(code):
    return code if re.search(r"\bfn\s+main\s*\(", code) else "fn main() {\n" + code + "\n}\n"


_rust_runs = itertools.count()


def run_rust(code, tmp):
    # A fresh name per compile: on Windows the previous exe can stay locked
    # (antivirus scan) for a moment, and the linker then fails with LNK1104.
    n = next(_rust_runs)
    path = os.path.join(tmp, f"main{n}.rs")
    open(path, "w", encoding="utf-8").write("#![allow(unused)]\n" + rust_wrap(code))
    exe = os.path.join(tmp, f"main{n}.exe" if os.name == "nt" else f"main{n}")
    ok, out, err = _run(["rustc", "--edition", "2021", "-o", exe, path], tmp)
    if not ok:
        return False, "", err
    return _run([exe], tmp)


RUNNERS = {"python": run_python, "javascript": run_javascript, "rust": run_rust}


def with_tests(lang, solution, tests):
    if lang == "rust":
        # solution = items (fns/structs); tests = statements that go in main
        return solution + "\n\nfn main() {\n" + tests + "\n}\n"
    return solution + "\n\n" + tests + "\n"


# ------------------------------------------------------------------------------ parsing
def parse_file(path):
    text = open(path, encoding="utf-8").read().replace("\r\n", "\n")
    head, *blocks = re.split(r"^=== ", text, flags=re.M)
    skill, ref = None, None
    for line in head.splitlines():
        if line.startswith("@skill "):
            sid, name, level = [x.strip() for x in line[7:].split("|")]
            skill = {"id": sid, "name": name, "cefr": level}
        elif line.startswith("@ref "):
            ref = [x.strip() for x in line[5:].split("|")]
    if not skill:
        raise SystemExit(f"{path}: missing @skill")
    items = []
    for b in blocks:
        header, _, rest = b.partition("\n")
        kind, _, opts = header.partition(" ")
        iid, *flags = [x.strip() for x in opts.split("|")]
        if kind not in KINDS:
            raise SystemExit(f"{path}: unknown kind {kind!r} in {iid}")
        meta, _, body = rest.partition("\n---\n")
        fields = {}
        for line in meta.splitlines():
            if ":" in line and not line.startswith(" "):
                k, _, v = line.partition(":")
                fields[k.strip()] = v.strip() if k.strip() != "fix" else v[1:] if v.startswith(" ") else v
        code, _, tests = body.partition("\n--- tests\n")
        d = None
        for f in flags:
            if f.startswith("d="):
                d = float(f[2:])
        items.append({"kind": kind, "id": iid, "fields": fields, "code": code.rstrip("\n"), "tests": tests.rstrip("\n"), "d": d})
    return skill, ref, items


def split_opts(v):
    return [x.strip() for x in v.split(" | ")] if v else []


# ------------------------------------------------------------------------------ build
def build_item(lang, skill, ref, raw, tmp, sources):
    run = RUNNERS[lang]
    f, code, iid = raw["fields"], raw["code"], raw["id"]
    where = f"{lang}/{iid}"
    r = split_opts(f["ref"]) if "ref" in f else ref
    if not r or r[0] not in sources:
        raise SystemExit(f"{where}: needs a ref whose source id is in sources.json (got {r})")
    item = {
        "id": iid, "kind": raw["kind"], "skill": skill["id"], "cefr": skill["cefr"], "cefrEstimated": True,
        "text": {}, "code": {},
        "source": {"id": r[0], "refs": [{"entry": r[1], "url": r[2]}]},
        "license": "CC BY-SA 4.0", "author": "language-study contributors",
        "reviewStatus": "draft", "verified": "executed", "version": 1,
    }
    kind = raw["kind"]
    if kind == "predict":
        ok, out, err = run(code, tmp)
        if not ok and not f.get("error"):
            raise SystemExit(f"{where}: predict snippet failed:\n{err}")
        output = out.rstrip("\n") if ok else f["error"]
        wrong = [w for w in split_opts(f.get("wrong", "")) if w.replace("\\n", "\n") != output]
        item["text"] = {lang: code, "eng": f.get("explain", "What does this print?")}
        item["code"] = {"source": code, "output": output, "wrong": [w.replace("\\n", "\n") for w in wrong], "explain": f.get("explain")}
    elif kind == "fill":
        answer = f["answer"]
        if "___" not in code:
            raise SystemExit(f"{where}: fill needs ___ in the code")
        full = code.replace("___", answer)
        ok, out, err = run(full, tmp)
        if not ok:
            raise SystemExit(f"{where}: filled code failed:\n{err}")
        if "expect" in f and out.rstrip("\n") != f["expect"].replace("\\n", "\n"):
            raise SystemExit(f"{where}: filled code printed {out!r}, expected {f['expect']!r}")
        wrong = split_opts(f.get("wrong", ""))
        if len(wrong) < 2:
            raise SystemExit(f"{where}: fill needs at least two `wrong:` options")
        item["text"] = {lang: full, "eng": f["task"]}
        item["code"] = {"source": code, "answer": answer, "accept": [answer] + split_opts(f.get("alt", "")), "wrong": wrong, "output": out.rstrip("\n")}
    elif kind == "order":
        lines = code.split("\n")
        if len(lines) < 3 or len(lines) > 10:
            raise SystemExit(f"{where}: order needs 3-10 lines")
        ok, out, err = run(code, tmp)
        if not ok:
            raise SystemExit(f"{where}: ordered code failed:\n{err}")
        if "expect" in f and out.rstrip("\n") != f["expect"].replace("\\n", "\n"):
            raise SystemExit(f"{where}: ordered code printed {out!r}, expected {f['expect']!r}")
        item["text"] = {lang: code, "eng": f["task"]}
        item["code"] = {"lines": lines, "output": out.rstrip("\n"), "alt": [a.replace("\\n", "\n") for a in split_opts(f.get("alt", ""))]}
    elif kind == "bug":
        lines = code.split("\n")
        n = int(f["bug"])
        if sum(1 for l in lines if l.strip()) < 2:
            raise SystemExit(f"{where}: a bug item needs at least two lines to choose from")
        expect = f["expect"].replace("\\n", "\n")
        ok, out, _ = run(code, tmp)
        if ok and out.rstrip("\n") == expect:
            raise SystemExit(f"{where}: the 'buggy' code already prints the expected output")
        fixed = lines[:]
        fixed[n - 1] = f["fix"]
        ok, out2, err = run("\n".join(fixed), tmp)
        if not ok or out2.rstrip("\n") != expect:
            raise SystemExit(f"{where}: fixed code printed {out2!r} (expected {expect!r})\n{err}")
        item["text"] = {lang: "\n".join(fixed), "eng": f["task"]}
        item["code"] = {"lines": lines, "bug": n, "fix": f["fix"], "why": f["why"], "expect": expect,
                        "actual": out.rstrip("\n") if ok else "(error)"}
    elif kind == "write":
        if not raw["tests"]:
            raise SystemExit(f"{where}: write needs a '--- tests' block")
        ok, out, err = run(with_tests(lang, code, raw["tests"]), tmp)
        if not ok:
            raise SystemExit(f"{where}: solution fails its tests:\n{err}")
        accept = [code] + [a.replace("\\n", "\n") for a in f.get("accept", "").split(" || ") if a]
        item["text"] = {lang: code, "eng": f["task"]}
        item["code"] = {"solution": code, "tests": raw["tests"], "starter": f.get("starter", "").replace("\\n", "\n"), "accept": accept}
    d = raw["d"] if raw["d"] is not None else LEVEL_D[skill["cefr"]] + {"predict": 0, "fill": -0.3, "order": 0.2, "bug": 0.4, "write": 0.6}[kind]
    item["difficulty"] = d
    return item


def build(lang):
    src_dir = os.path.join(SRC, lang)
    files = sorted(f for f in os.listdir(src_dir) if f.endswith(".txt"))
    sources = {s["id"] for s in json.load(open(os.path.join(CONTENT, "sources.json"), encoding="utf-8"))["sources"]}
    skills, lessons, items, seen = [], [], [], set()
    tmp = tempfile.mkdtemp(prefix=f"code-{lang}-")
    try:
        for order, fname in enumerate(files):
            skill, ref, raws = parse_file(os.path.join(src_dir, fname))
            built = []
            for raw in raws:
                if raw["id"] in seen:
                    raise SystemExit(f"{lang}: duplicate id {raw['id']}")
                seen.add(raw["id"])
                built.append(build_item(lang, skill, ref, raw, tmp, sources))
            items += built
            kinds = sorted({i["kind"] for i in built})
            skills.append({**skill, "order": order, "cefrEstimated": True, "topics": [],
                           "description": f"{len(built)} exercises: {', '.join(kinds)}."})
            for k in range(0, len(built), 8):
                chunk = built[k:k + 8]
                lessons.append({"id": f"{skill['id']}-{k // 8 + 1}", "skill": skill["id"], "title": f"{skill['name']} {k // 8 + 1}",
                                "order": len(lessons) + 1, "items": [i["id"] for i in chunk]})
            print(f"   {skill['id']:<14} {len(built):>3} items  ({', '.join(kinds)})")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if len(items) < MIN_ITEMS:
        print(f"   skipped: only {len(items)} items (< {MIN_ITEMS}); not shipping a thin course")
        return
    pair = {
        "schemaVersion": 1, "pair": [lang, "eng"], "title": f"{lang} (programming)", "mode": "code",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "generator": "tools/build_code.py",
        "sources": sorted({i["source"]["id"] for i in items}),
        "stats": {"items": len(items), "byKind": {k: sum(i["kind"] == k for i in items) for k in KINDS}},
        "skills": skills, "lessons": lessons, "items": items,
    }
    out = os.path.join(PAIRS, f"{lang}-eng.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(pair, fh, ensure_ascii=False, indent=1)
    print(f"   -> {os.path.relpath(out, ROOT)} ({len(items)} items)")


def main():
    wanted = sys.argv[1:] or sorted(d for d in os.listdir(SRC) if os.path.isdir(os.path.join(SRC, d)))
    for lang in wanted:
        print(f"==> {lang}")
        build(lang)


if __name__ == "__main__":
    main()
