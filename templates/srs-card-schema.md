# SRS Card Schema

## Card types

| Type | Use for | Example front | Example back |
|------|---------|---------------|--------------|
| Recognition | See word, recall meaning | `perro` | `dog` |
| Production | See meaning, recall word | `dog` | `perro` |
| Sentence mining | Word in context | `El ___ es grande.` | `perro` |
| Grammar pattern | Rule + example | `¿Cómo + adjective + está + noun?` | `¿Cómo está el clima?` |
| Pronunciation | Sound / minimal pair | `sheet` vs `seat` | IPA + mouth position |

## Fields

- `front` — prompt
- `back` — answer
- `example sentence` — context (mining cards)
- `audio / pronunciation note` — IPA, URL, or mouth-position cue
- `source` — where you found it (book, podcast, class)
- `tags` — comma-separated (e.g. `vocab,gender,A1`)
- `memory-palace hook` — optional palace image/locus
- `next review` — date (auto-managed by spacing)
- `interval` / `ease` — SRS state (auto-managed)

## Rules: what goes in SRS

✅ DO add:
- Concrete vocabulary you keep forgetting
- Gender/articles and irregular forms
- Case endings / declensions
- Scripts and characters (components + readings)
- Phonetic contrasts / minimal pairs
- High-frequency grammar patterns you misuse

❌ DO NOT add:
- Everything you encounter (card bloat kills consistency)
- Phrases you can already produce fluently
- Grammar intuition (comes from input, not cards)
- Listening comprehension (needs audio input, not cards)
- Conversational turn-taking (needs speaking practice)

## Scheduling rule

New card: interval 1 day. Correct: multiply interval by ease (start 2.5). Wrong: reset interval to 1 day. Due cards show on the dashboard.
