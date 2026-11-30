# Content authoring guide

All course content lives in `content/` and is plain JSON. You never need to touch code to add or fix content.

```
content/
  languages.json         language catalogue (codes, TTS locale, script, segmentation)
  sources.json           every source + its license and attribution text
  curricula/cmn.json     hand-authored skill list for a "deep" course
  pairs/<lang>-eng.json  the generated + edited course data (both directions)
```

## Rules

1. **Every item needs a source and a license.** Imported items cite the exact Tatoeba sentence / CC-CEDICT entry. Your own items: `license: "own work"` (or a CC license) and `author`.
2. **Don't copy commercial courses**, textbooks or apps — not their sentences, word lists, images or audio. Openly licensed corpora and your own writing only.
3. **Imported ≠ reviewed.** Everything from the builder or an import starts as `imported`/`draft`. A human marks it `reviewed` (or `rejected`, which removes it from lessons without deleting it).
4. **Share-alike.** CC-CEDICT-derived word items are CC BY-SA 4.0; keep that license on edits.

## Three ways to add content

**1. Rebuild from sources** — `python tools/build_content.py --lang spa` (or `--all`). Downloads Tatoeba / CC-CEDICT once into `.cache/`, writes `content/pairs/`. Items you reviewed, rejected or authored survive rebuilds.

**2. Curriculum file** (deep courses) — `content/curricula/<lang>.json`: skills, each with a word list and how many example sentences to pull. Words can pin a reading and gloss: `"好|hao3|good"`, `"请||please"`. Currently needs CC-CEDICT, so Mandarin only.

**3. Import CSV/JSON** — Content screen → Import, or `python src/tux.py content import file.csv --pair cmn-eng`.

```csv
id,kind,skill,cmn,eng,translit,accept_cmn,accept_eng,topics,cefr,difficulty,license,author,source_url
,word,food,饺子,dumpling,jiǎozi,,dumplings,food,A1,-1.5,own work,matt,
,sentence,food,我想吃饺子。,I want to eat dumplings.,wǒ xiǎng chī jiǎozi,,I'd like to eat dumplings.,food,A1,-0.5,own work,matt,
```

- Required: both language columns, `skill`, `license`. A new `skill` id creates a skill.
- `|` separates alternatives in `accept_*` and `topics`.
- A row with an existing `id` updates that item (version +1).
- `difficulty` is a logit: −3 (trivial) … +3 (hard). Words ≈ −2…−1, short sentences ≈ −1…0, longer ≈ 0…+2.
- Topics: greetings, food, travel, family, work, school, time, feelings, weather, health, shopping, media.
- Validate after importing: Content → Validate, or `tux content validate --pair cmn-eng`.

## AI-assisted drafting (optional, offline from the app)

The app never calls an AI service. If you use one to draft items, paste the output in as a CSV import; it lands as `draft` and goes through review like anything else. Set `license` to `own work` only if your AI provider's terms give you the rights; set `author` to who reviewed it.

**Template A — example sentences for a word list**
```
You are helping write beginner {LANGUAGE} lessons for {L1} speakers.
For each word below, write 2 short, natural, everyday sentences at CEFR {LEVEL}
that use ONLY these words plus the most common function words: {KNOWN_WORDS}.
Return CSV with header: kind,skill,{lang},{l1},translit,accept_{l1},topics,cefr,difficulty,license,author
kind=sentence, skill={SKILL_ID}, license=own work, author=draft.
accept_{l1}: up to 2 other natural translations separated by |.
Do not invent rare idioms. Do not use names of real people or brands.
Words: {WORDS}
```

**Template B — alternative accepted answers**
```
For each {L1} ⇄ {LANGUAGE} pair below, list every other translation a careful teacher would
accept as correct (different word order, contractions, synonyms). Do not include translations
that change the meaning, tense or politeness. Return JSON: [{"id": ..., "accept_{l1}": [...]}].
```

**Template C — distractor check**
```
Here are multiple-choice options generated for a {LANGUAGE} lesson. Flag any option that is
also a correct answer for the prompt (so the question would be unfair).
```

## Human-review checklist (before marking `reviewed`)

- [ ] The sentence is natural and something a native speaker would say.
- [ ] The translation is correct, and `accept` lists the common alternatives (or a typed answer will be marked wrong unfairly).
- [ ] Transliteration (pinyin etc.) is right — check polyphones (了 le/liǎo, 得 de/dé/děi, 行 xíng/háng …).
- [ ] Level and skill fit; difficulty is in a sensible range.
- [ ] No names of real people, no offensive or culturally loaded content, nothing that only makes sense in one country unless that's the point.
- [ ] Source and license are present and correct; the source URL opens.
- [ ] For AI drafts: you have checked every line yourself, not sampled.
