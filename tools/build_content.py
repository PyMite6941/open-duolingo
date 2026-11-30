#!/usr/bin/env python3
"""
build_content.py — builds the content DB (content/pairs/*.json) from cited open sources.

    python tools/build_content.py --lang cmn          # one language (paired with English)
    python tools/build_content.py --all               # every language in content/languages.json
    python tools/build_content.py --all --max 300     # cap items for auto-built courses

Sources (see content/sources.json):
  * Tatoeba per-language exports (CC BY 2.0 FR) — sentences, translations, contributors
  * CC-CEDICT (CC BY-SA 4.0)                     — Mandarin pinyin, glosses, segmentation

Raw downloads are cached in .cache/ (gitignored). Only the standard library is used.

If content/curricula/<lang>.json exists the course is built in "curriculum" mode (hand-authored
skills + dictionary words + matching sentences). Otherwise it is built in "auto" mode
(sentences grouped into skills by length, topics tagged from English keywords).

Item IDs are stable across rebuilds (t<tatoeba id> / w<headword>) so learner progress survives.
"""
import argparse
import bz2
import gzip
import json
import os
import re
import sys
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "content")
CACHE = os.path.join(ROOT, ".cache")
TATOEBA = "https://downloads.tatoeba.org/exports/per_language"
CEDICT_URL = "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz"
UA = "language-study-content-builder (open-source; local cache)"

TOPICS = {
    "greetings": "hello hi thanks thank goodbye bye please welcome sorry morning nice meet name".split(),
    "food": "eat eats eating ate drink drinks food water tea coffee rice bread apple apples hungry dinner lunch breakfast restaurant cook meat fish milk beer wine fruit egg eggs delicious".split(),
    "travel": "train bus car plane airport station hotel ticket travel trip map city country road where street taxi passport beach".split(),
    "family": "mother father mom dad brother sister son daughter family wife husband child children parents grandmother grandfather baby uncle aunt".split(),
    "work": "work job office boss company meeting money business works working".split(),
    "school": "school teacher student students study learn book books class exam homework read write university".split(),
    "time": "today tomorrow yesterday morning night hour hours minute minutes week month year years o'clock time evening".split(),
    "feelings": "happy sad tired angry love like afraid scared glad worried feel".split(),
    "weather": "rain raining snow cold hot weather sun sunny wind warm".split(),
    "health": "doctor hospital sick ill medicine hurt hurts headache".split(),
    "shopping": "buy bought shop store price expensive cheap sell pay dollars cost".split(),
    "media": "movie movies film music song songs tv television game games news video internet computer phone".split(),
}

AUTO_BANDS = [  # (skill id, name, min tokens, max tokens, cefr estimate)
    ("first-phrases", "First phrases", 1, 3, "A1"),
    ("short-sentences", "Short sentences", 4, 5, "A1"),
    ("everyday", "Everyday sentences", 6, 7, "A2"),
    ("longer", "Longer sentences", 8, 10, "A2"),
    ("complex", "Complex sentences", 11, 14, "B1"),
]
CHAR_BANDS = [(1, 4), (5, 7), (8, 10), (11, 14), (15, 20)]  # for languages without spaces

PUNCT_RE = re.compile(r"[\s\.,!?;:\"'“”‘’«»()\[\]{}…。，！？；：、「」『』（）《》〈〉·\-—–¿¡]+")


# ---------------------------------------------------------------------------------- downloads
def fetch(url, name):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print(f"   downloading {url}")
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=120) as r, open(path + ".part", "wb") as f:
            while True:
                chunk = r.read(1 << 16)
                if not chunk:
                    break
                f.write(chunk)
        os.replace(path + ".part", path)
    return path


def read_lines(path):
    opener = bz2.open if path.endswith(".bz2") else gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8", errors="replace") as f:
        for line in f:
            yield line.rstrip("\n")


def load_links(lang):
    path = fetch(f"{TATOEBA}/{lang}/{lang}-eng_links.tsv.bz2", f"{lang}-eng_links.tsv.bz2")
    links = defaultdict(list)
    for line in read_lines(path):
        parts = line.split("\t")
        if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
            links[int(parts[0])].append(int(parts[1]))
    return links


def load_sentences(lang, wanted):
    """id -> (text, username) for ids in `wanted`."""
    path = fetch(f"{TATOEBA}/{lang}/{lang}_sentences_detailed.tsv.bz2", f"{lang}_sentences_detailed.tsv.bz2")
    out = {}
    for line in read_lines(path):
        parts = line.split("\t")
        if len(parts) < 4 or not parts[0].isdigit():
            continue
        sid = int(parts[0])
        if sid in wanted:
            out[sid] = (parts[2].strip(), parts[3] if parts[3] != "\\N" else "")
    return out


def sentence_url(sid):
    return f"https://tatoeba.org/en/sentences/show/{sid}"


# ---------------------------------------------------------------------------------- text utils
def norm(text):
    t = unicodedata.normalize("NFKC", text).lower()
    return PUNCT_RE.sub(" ", t).strip()


def space_tokens(text):
    return [w for w in norm(text).split() if w]


def display_tokens(text):
    """Tokens that keep the learner's casing/punctuation-free surface form (for word banks)."""
    t = unicodedata.normalize("NFKC", text)
    return [w for w in PUNCT_RE.sub(" ", t).split() if w]


def topics_for(english_texts):
    words = set()
    for t in english_texts:
        words.update(space_tokens(t))
    return sorted(k for k, kws in TOPICS.items() if words.intersection(kws))


# ---------------------------------------------------------------------------------- CC-CEDICT
TONE_MARKS = {"a": "āáǎàa", "e": "ēéěèe", "i": "īíǐìi", "o": "ōóǒòo", "u": "ūúǔùu", "ü": "ǖǘǚǜü"}


def syllable_mark(syl):
    m = re.match(r"^([a-zü:]+)([1-5])$", syl, re.I)
    if not m:
        return syl.replace("u:", "ü")
    body, tone = m.group(1).replace("u:", "ü").replace("v", "ü"), int(m.group(2))
    low = body.lower()
    if "a" in low:
        idx = low.index("a")
    elif "e" in low:
        idx = low.index("e")
    elif "ou" in low:
        idx = low.index("o")
    else:
        idx = max(i for i, ch in enumerate(low) if ch in "aeiouü") if any(c in "aeiouü" for c in low) else -1
    if idx < 0:
        return body
    ch = low[idx]
    marked = TONE_MARKS[ch][tone - 1]
    if body[idx].isupper():
        marked = marked.upper()
    return body[:idx] + marked + body[idx + 1:]


def pinyin_marks(numbered):
    return " ".join(syllable_mark(s) for s in numbered.split())


PINYIN_OVERRIDES = {  # single-character tokens where the first CC-CEDICT reading is the wrong default
    "了": "le5", "的": "de5", "得": "de5", "着": "zhe5", "么": "me5", "吗": "ma5", "呢": "ne5",
    "吧": "ba5", "啊": "a5", "们": "men5", "都": "dou1", "还": "hai2", "和": "he2", "会": "hui4",
    "要": "yao4", "为": "wei4", "没": "mei2", "一": "yi1", "不": "bu4", "个": "ge4", "那": "na4",
    "哪": "na3", "只": "zhi3", "大": "da4", "行": "xing2", "长": "chang2", "好": "hao3", "点": "dian3",
    "地": "di4", "觉": "jue2", "说": "shuo1", "看": "kan4", "种": "zhong3", "教": "jiao1", "数": "shu4",
}


def load_cedict():
    path = fetch(CEDICT_URL, "cedict.txt.gz")
    entries = defaultdict(list)  # simplified -> [(pinyin_numbered, [glosses])]
    trad_chars, simp_chars = set(), set()
    line_re = re.compile(r"^(\S+) (\S+) \[([^\]]+)\] /(.+)/$")
    for line in read_lines(path):
        if line.startswith("#"):
            continue
        m = line_re.match(line)
        if not m:
            continue
        trad, simp, pin, gl = m.groups()
        trad_chars.update(trad)
        simp_chars.update(simp)
        entries[simp].append((pin, gl.split("/")))
    return entries, trad_chars - simp_chars


def clean_glosses(glosses):
    out = []
    for g in glosses:
        if re.match(r"^(CL:|variant of|old variant|surname|see |used in|abbr\. for|Taiwan pr\.|also pr\.)", g):
            continue
        g = re.sub(r"\[[^\]]*\]", "", g)
        for part in g.split(";"):
            stripped = re.sub(r"\(.*?\)", "", part).strip(" ,")
            part = re.sub(r"\s+", " ", stripped if stripped else part.strip("() ,"))
            part = re.sub(r"^(to |a |an |the )", "", part).strip()
            if part and len(part) <= 40 and part not in out:
                out.append(part)
    return out


def pick_entry(entries, word, pinned=None):
    cands = entries.get(word, [])
    if pinned:
        for pin, gl in cands:
            if pin.lower().replace(" ", "") == pinned.lower().replace(" ", ""):
                return pin, gl
    best = None
    for pin, gl in cands:
        if pin[:1].isupper():  # proper noun reading
            continue
        cleaned = clean_glosses(gl)
        if not cleaned:
            continue
        if best is None or (len(cleaned) > len(clean_glosses(best[1]))):
            best = (pin, gl)
    return best or (cands[0] if cands else None)


class Segmenter:
    def __init__(self, entries):
        self.entries = entries
        self.maxlen = 6

    def tokens(self, text):
        out, i = [], 0
        while i < len(text):
            ch = text[i]
            if PUNCT_RE.fullmatch(ch):
                i += 1
                continue
            if re.match(r"[A-Za-z0-9]", ch):
                j = i
                while j < len(text) and re.match(r"[A-Za-z0-9]", text[j]):
                    j += 1
                out.append(text[i:j])
                i = j
                continue
            for size in range(min(self.maxlen, len(text) - i), 0, -1):
                piece = text[i:i + size]
                if size == 1 or piece in self.entries:
                    out.append(piece)
                    i += size
                    break
        return out

    def pinyin(self, tokens):
        parts = []
        for tok in tokens:
            if tok in PINYIN_OVERRIDES:
                parts.append(pinyin_marks(PINYIN_OVERRIDES[tok]))
                continue
            entry = pick_entry(self.entries, tok)
            parts.append(pinyin_marks(entry[0]).replace(" ", "") if entry else tok)
        return " ".join(parts)


# ---------------------------------------------------------------------------------- pair building
def gather_pairs(lang, max_len_chars=60):
    links = load_links(lang)
    if not links:
        return []
    src = load_sentences(lang, set(links))
    eng_ids = {e for sid in src for e in links[sid]}
    eng = load_sentences("eng", eng_ids)
    merged = {}
    for sid, (text, user) in src.items():
        if not text or len(text) > max_len_chars:
            continue
        trans = [(e, eng[e]) for e in links[sid] if e in eng and eng[e][0]]
        if not trans:
            continue
        key = norm(text)
        if key in merged:
            # Same sentence submitted twice: keep the earliest id, merge translations.
            have = {t[0] for t in merged[key]["eng"]}
            merged[key]["eng"].extend(t for t in trans if t[0] not in have)
            continue
        merged[key] = {"id": sid, "text": text, "author": user, "eng": trans}
    return list(merged.values())


def sentence_item(pair_id, lang, p, tokens_l, skill, cefr, difficulty, extra=None):
    eng_texts = [t[1][0] for t in p["eng"]]
    primary = p["eng"][0]
    item = {
        "id": f"t{p['id']}",
        "kind": "sentence",
        "text": {lang: p["text"], "eng": primary[1][0]},
        "accept": {lang: [p["text"]], "eng": list(dict.fromkeys(eng_texts))},
        "tokens": {lang: tokens_l, "eng": display_tokens(primary[1][0])},
        "skill": skill,
        "topics": topics_for(eng_texts),
        "cefr": cefr,
        "cefrEstimated": True,
        "difficulty": round(difficulty, 3),
        "source": {
            "id": "tatoeba",
            "refs": [
                {"lang": lang, "sentence": p["id"], "author": p["author"], "url": sentence_url(p["id"])},
                {"lang": "eng", "sentence": primary[0], "author": primary[1][1], "url": sentence_url(primary[0])},
            ],
        },
        "license": "CC BY 2.0 FR",
        "author": p["author"],
        "reviewStatus": "imported",
        "version": 1,
    }
    if extra:
        item.update(extra)
    return item


def build_auto(lang, meta, max_items):
    pairs = gather_pairs(lang)
    seg = meta["segment"]
    for p in pairs:
        p["tok"] = space_tokens(p["text"]) if seg == "space" else list(norm(p["text"]).replace(" ", ""))
    freq = Counter(t for p in pairs for t in p["tok"])
    total = sum(freq.values()) or 1

    def rarity(p):
        import math
        if not p["tok"]:
            return 0
        return sum(-math.log((freq[t] + 1) / total) for t in p["tok"]) / len(p["tok"])

    bands = AUTO_BANDS if seg == "space" else [
        (b[0], b[1], lo, hi, b[4]) for b, (lo, hi) in zip(AUTO_BANDS, CHAR_BANDS)]
    per_band = max(1, max_items // len(bands))
    items, skills, lessons = [], [], []
    covered = set()  # vocabulary already taught by earlier picks

    # Tatoeba is famously full of "Tom" and "Mary". Learn the corpus' names: English words that are
    # nearly always capitalised even mid-sentence.
    caps, seen_mid = Counter(), Counter()
    for p in pairs:
        words = re.findall(r"[A-Za-z]+", p["eng"][0][1][0])
        for w in words[1:]:
            seen_mid[w.lower()] += 1
            if w[0].isupper():
                caps[w.lower()] += 1
    names = {w for w, n in caps.items() if n >= 5 and n / seen_mid[w] > 0.9 and w != "i"}

    def has_names(p):
        return any(w.lower() in names for w in re.findall(r"[A-Za-z]+", p["eng"][0][1][0]))

    for order, (sid, name, lo, hi, cefr) in enumerate(bands):
        cands = [p for p in pairs if lo <= len(p["tok"]) <= hi]
        cands.sort(key=lambda p: (rarity(p), p["id"]))
        # Greedy pass over the most common sentences: take one only if it teaches a word not yet
        # covered, and keep name-heavy sentences under ~15% of the skill. Then fill any shortfall.
        chosen, name_count = [], 0
        for p in cands[: per_band * 60]:
            if len(chosen) >= per_band:
                break
            if not set(p["tok"]) - covered:
                continue
            if has_names(p):
                if name_count >= per_band * 0.15:
                    continue
                name_count += 1
            chosen.append(p)
            covered.update(p["tok"])
        if len(chosen) < per_band:
            picked = {p["id"] for p in chosen}
            chosen += [p for p in cands if p["id"] not in picked][: per_band - len(chosen)]
        chosen.sort(key=lambda p: (rarity(p), p["id"]))
        if not chosen:
            continue
        unit = "characters" if seg != "space" else "words"
        skills.append({"id": sid, "name": name, "order": order, "cefr": cefr, "cefrEstimated": True,
                       "description": f"Sentences of {lo}-{hi} {unit}, common vocabulary first, new words in every sentence.",
                       "topics": []})
        rs = [rarity(p) for p in chosen]
        rmin, rmax = min(rs), max(rs) if max(rs) > min(rs) else min(rs) + 1
        ids = []
        for p, r in zip(chosen, rs):
            difficulty = -2.0 + order * 0.9 + 0.8 * (r - rmin) / (rmax - rmin)
            toks = display_tokens(p["text"]) if seg == "space" else []
            items.append(sentence_item(None, lang, p, toks, sid, cefr, difficulty))
            ids.append(items[-1]["id"])
        lessons.extend(make_lessons(sid, name, ids))
        topic_counts = Counter(t for it in items if it["skill"] == sid for t in it["topics"])
        skills[-1]["topics"] = [t for t, _ in topic_counts.most_common(3)]
    return skills, lessons, items, ["tatoeba"], len(pairs)


def make_lessons(skill_id, skill_name, ids, size=10):
    out = []
    for i in range(0, len(ids), size):
        n = i // size + 1
        out.append({"id": f"{skill_id}-{n}", "skill": skill_id, "title": f"{skill_name} {n}", "order": n,
                    "items": ids[i:i + size]})
    return out


def build_curriculum(lang, meta, spec):
    if spec.get("dictionary") != "cc-cedict":
        raise SystemExit(f"curriculum for {lang}: only the cc-cedict dictionary is supported so far")
    entries, trad_only = load_cedict()
    seg = Segmenter(entries)
    pairs = [p for p in gather_pairs(lang, max_len_chars=20) if not (set(p["text"]) & trad_only)]
    for p in pairs:
        p["tok"] = seg.tokens(p["text"])

    known = set(spec.get("core", []))
    used = set()
    items, skills, lessons = [], [], []
    for order, sk in enumerate(spec["skills"]):
        word_ids, words = [], []
        for raw in sk["words"]:
            word, pinned, gloss = (raw.split("|") + ["", ""])[:3]
            entry = pick_entry(entries, word, pinned or PINYIN_OVERRIDES.get(word))
            if not entry:
                print(f"   ! {word} not in CC-CEDICT — skipped")
                continue
            pin, gl = entry
            glosses = clean_glosses(gl)
            if gloss:
                glosses = [gloss] + [g for g in glosses if g != gloss]
            if not glosses:
                continue
            words.append(word)
            wid = f"w{word}"
            if any(it["id"] == wid for it in items):
                continue  # word reused in a later skill — keep the first
            items.append({
                "id": wid, "kind": "word",
                "text": {lang: word, "eng": glosses[0]},
                "accept": {lang: [word, pinyin_marks(pin).replace(" ", "")], "eng": glosses},
                "translit": {lang: pinyin_marks(pin).replace(" ", "")},
                "tokens": {lang: [word], "eng": display_tokens(glosses[0])},
                "skill": sk["id"], "topics": sk.get("topics", []),
                "cefr": sk.get("cefr", "A1"), "cefrEstimated": False,
                "difficulty": round(-2.5 + order * 0.25 + 0.15 * len(word), 3),
                "source": {"id": "cc-cedict", "refs": [{
                    "entry": f"{word} [{pin}]",
                    "url": f"https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=0&wdqb={urllib.request.quote(word)}"}]},
                "license": "CC BY-SA 4.0", "author": "CC-CEDICT contributors",
                "reviewStatus": "imported", "version": 1,
            })
            word_ids.append(wid)
        known.update(words)

        def score(p):
            toks = p["tok"]
            if not toks:
                return -9
            cover = sum(1 for t in toks if t in known) / len(toks)
            return cover - 0.03 * len(p["text"])

        cands = [p for p in pairs if p["id"] not in used and set(p["tok"]) & set(words)
                 and len(p["tok"]) >= 2 and len(p["text"]) <= 14]
        cands.sort(key=lambda p: (-score(p), p["id"]))
        sent_ids = []
        for p in cands[: sk.get("sentences", 8)]:
            used.add(p["id"])
            extra = {"translit": {lang: seg.pinyin(p["tok"])}, "translitSource": "auto: CC-CEDICT segmentation"}
            difficulty = -1.5 + order * 0.3 + 0.08 * len(p["text"])
            items.append(sentence_item(None, lang, p, p["tok"], sk["id"], sk.get("cefr", "A1"), difficulty, extra))
            items[-1]["cefrEstimated"] = True
            items[-1]["topics"] = sorted(set(items[-1]["topics"]) | set(sk.get("topics", [])))
            sent_ids.append(items[-1]["id"])
        skills.append({"id": sk["id"], "name": sk["name"], "order": order, "cefr": sk.get("cefr", "A1"),
                       "cefrEstimated": False, "topics": sk.get("topics", []),
                       "description": f"{len(word_ids)} words, {len(sent_ids)} example sentences."})
        # Words first, then sentences that use them.
        lessons.extend(make_lessons(sk["id"], sk["name"], word_ids + sent_ids, size=10))
    return skills, lessons, items, ["tatoeba", "cc-cedict"], len(pairs)


MIN_ITEMS = 150  # same threshold the app calls "full" coverage


def build(lang, catalogue, max_items):
    meta = next((l for l in catalogue["languages"] if l["code"] == lang), None)
    if not meta or lang == "eng":
        raise SystemExit(f"unknown or pivot language: {lang}")
    print(f"==> {lang} ({meta['name']})")
    spec_path = os.path.join(CONTENT, "curricula", f"{lang}.json")
    if os.path.exists(spec_path):
        with open(spec_path, encoding="utf-8") as f:
            spec = json.load(f)
        mode = "curriculum"
        skills, lessons, items, sources, pool = build_curriculum(lang, meta, spec)
    else:
        mode = "auto"
        skills, lessons, items, sources, pool = build_auto(lang, meta, max_items)
    if len(items) < MIN_ITEMS:
        # Thin languages are not shipped: too little open, cited material for a real course.
        print(f"   skipped: only {len(items)} items from {pool} candidate pairs (minimum {MIN_ITEMS})")
        return
    out = {
        "schemaVersion": 1,
        "pair": [lang, "eng"],
        "title": f"{meta['name']} ↔ English",
        "mode": mode,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "generator": "tools/build_content.py",
        "sources": sources,
        "stats": {"items": len(items), "skills": len(skills), "candidatePairs": pool},
        "skills": skills,
        "lessons": lessons,
        "items": items,
    }
    os.makedirs(os.path.join(CONTENT, "pairs"), exist_ok=True)
    path = os.path.join(CONTENT, "pairs", f"{lang}-eng.json")
    # Keep user edits: items already reviewed/edited in the CMS survive a rebuild.
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        kept = {it["id"]: it for it in old.get("items", []) if it.get("reviewStatus") in ("reviewed", "rejected") or it.get("source", {}).get("id") == "user"}
        new_ids = {it["id"] for it in items}
        out["items"] = [kept.get(it["id"], it) for it in items] + [it for i, it in kept.items() if i not in new_ids]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"   {len(out['items'])} items, {len(skills)} skills, from {pool} candidate pairs -> {os.path.relpath(path, ROOT)}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--lang", action="append", help="ISO 639-3 code (repeatable)")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--max", type=int, default=250, help="max items for auto-built courses")
    args = ap.parse_args()
    with open(os.path.join(CONTENT, "languages.json"), encoding="utf-8") as f:
        catalogue = json.load(f)
    langs = [l["code"] for l in catalogue["languages"] if l["code"] != catalogue["pivot"]] if args.all else (args.lang or [])
    if not langs:
        ap.error("pass --lang <code> or --all")
    for lang in langs:
        try:
            build(lang, catalogue, args.max)
        except Exception as e:  # keep going so one bad export doesn't block the rest
            print(f"   ! {lang} failed: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
