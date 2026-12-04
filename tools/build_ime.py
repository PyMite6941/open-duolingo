#!/usr/bin/env python3
"""
build_ime.py — dictionaries for the typing pickers (content/ime/*.json).

    python tools/build_ime.py            # all
    python tools/build_ime.py cmn jpn    # some

  cmn  pinyin (no tones) -> simplified words, ranked by frequency in Tatoeba's Mandarin sentences   [CC-CEDICT, CC BY-SA 4.0]
  jpn  kana reading -> written forms, common words first, ranked by frequency in Tatoeba Japanese   [JMdict via jmdict-simplified, CC BY-SA 4.0]
  hin, ben  word list with counts from Tatoeba sentences; the server matches typed Latin to words   [Tatoeba, CC BY 2.0 FR]
Downloads are cached in .cache/ (shared with build_content.py).
"""
import json
import os
import re
import unicodedata
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_content as bc  # noqa: E402

OUT = os.path.join(bc.CONTENT, "ime")
JMDICT_API = "https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest"
WORD_RE = re.compile(r"[ऀ-ॣ०-ॿঀ-ৣ০-৿]+")


def all_sentences(lang):
    path = bc.fetch(f"{bc.TATOEBA}/{lang}/{lang}_sentences_detailed.tsv.bz2", f"{lang}_sentences_detailed.tsv.bz2")
    for line in bc.read_lines(path):
        parts = line.split("\t")
        if len(parts) >= 3:
            yield parts[2]


def write(lang, payload):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{lang}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"   -> {os.path.relpath(path, bc.ROOT)} ({os.path.getsize(path) // 1024} KB)")


def pinyin_key(pin):
    return re.sub(r"[0-9\s]", "", pin.lower().replace("u:", "v"))


def build_cmn():
    print("==> cmn (pinyin -> 汉字)")
    entries, trad_only = bc.load_cedict()
    seg = bc.Segmenter(entries)
    freq = Counter()
    for text in all_sentences("cmn"):
        if any(ch in trad_only for ch in text):
            continue
        freq.update(t for t in seg.tokens(text) if not t.isascii())
    index = defaultdict(dict)
    for word, readings in entries.items():
        if len(word) > 4 or word.isascii():
            continue
        f = freq.get(word, 0)
        if f == 0 and len(word) > 1:
            continue
        for pin, _gl in readings:
            if pin[:1].isupper() and f == 0:  # proper nouns only when people actually write them (中国, 北京)
                continue
            key = pinyin_key(pin)
            if key.isalpha():
                index[key][word] = max(index[key].get(word, 0), f + (1 if len(word) == 1 else 0))
    out = {k: [w for w, _ in sorted(v.items(), key=lambda kv: -kv[1])][:12] for k, v in index.items()}
    write("cmn", {"lang": "cmn", "kind": "pinyin", "source": "cc-cedict", "license": "CC BY-SA 4.0",
                  "rankedBy": "tatoeba", "index": out})


def jmdict_path():
    cached = [f for f in os.listdir(bc.CACHE) if f.startswith("jmdict-eng-common") and f.endswith(".zip")] if os.path.isdir(bc.CACHE) else []
    if cached:
        return os.path.join(bc.CACHE, cached[0])
    req = urllib.request.Request(JMDICT_API, headers={"User-Agent": bc.UA, "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        assets = json.load(r)["assets"]
    asset = next(a for a in assets if re.match(r"jmdict-eng-common-.*\.json\.zip$", a["name"]))
    return bc.fetch(asset["browser_download_url"], asset["name"])


def build_jpn():
    print("==> jpn (かな -> 漢字)")
    with zipfile.ZipFile(jmdict_path()) as z:
        data = json.loads(z.read(z.namelist()[0]).decode("utf-8"))
    corpus = "\n".join(all_sentences("jpn"))
    to_hira = lambda s: "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in s)
    index = defaultdict(dict)
    for w in data["words"]:
        kanji = [k["text"] for k in w.get("kanji", [])]
        for kana in w.get("kana", []):
            key = to_hira(kana["text"])
            forms = kanji if kana.get("appliesToKanji", ["*"]) == ["*"] else [k for k in kanji if k in kana["appliesToKanji"]]
            if not forms or any("ァ" <= c <= "ヶ" for c in kana["text"]):
                forms = forms + [kana["text"]]  # katakana words are written as their kana
            for form in forms:
                index[key][form] = index[key].get(form, 0) + (1000 if kana.get("common") else 0)
    print(f"   ranking {sum(len(v) for v in index.values())} forms by corpus frequency…")
    for key, forms in index.items():
        if len(forms) > 1:
            for form in forms:
                forms[form] += corpus.count(form)
    out = {k: [f for f, _ in sorted(v.items(), key=lambda kv: -kv[1])][:10] for k, v in index.items()}
    write("jpn", {"lang": "jpn", "kind": "kana", "source": "jmdict", "license": "CC BY-SA 4.0",
                  "rankedBy": "tatoeba", "index": out})


def build_words(lang):
    print(f"==> {lang} (word list)")
    counts = Counter()
    for text in all_sentences(lang):
        counts.update(WORD_RE.findall(text))
    words = [[w, c] for w, c in counts.most_common(30000)
             if (c >= 2 or len(counts) < 5000) and not unicodedata.category(w[0]).startswith("M")]
    write(lang, {"lang": lang, "kind": "words", "source": "tatoeba", "license": "CC BY 2.0 FR", "words": words})


def main():
    wanted = sys.argv[1:] or ["cmn", "jpn", "hin", "ben"]
    for lang in wanted:
        {"cmn": build_cmn, "jpn": build_jpn}.get(lang, lambda: build_words(lang))()


if __name__ == "__main__":
    main()
