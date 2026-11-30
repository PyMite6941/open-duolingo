# How personalisation works

**Plain-language version.** The app keeps two kinds of memory about you. For every *skill* (e.g. "Numbers") it keeps an ability score that rises when you answer correctly and falls when you don't. For every *item* (a word or sentence) it keeps a forecast of when you'll start forgetting it. Each day it builds a session from three piles: things you're about to forget (about 70%), the next new things in the course, with your chosen topics first (about 20%), and things you keep getting wrong (about 10%). It then picks, for each item, the kind of exercise you'll get right about 4 times out of 5 — easy recognition when something is shaky, typing it yourself when you know it well.

Code: `src/engine/`. Tests: `test/engine.test.js`.

## 1. Learner model (`model.js`)

Elo / 1-parameter IRT knowledge tracing:

```
P(correct) = σ( θ_skill + c − (b_item + b_personal + o_type) )
```

| symbol | meaning | update after an answer y ∈ {0,1} |
|---|---|---|
| θ_skill | ability on the item's skill | θ += K·(y − P), K = max(0.08, 0.6 / (1 + 0.08·n)) |
| b_item | difficulty prior from content (logit scale) | fixed |
| b_personal | your personal offset for this item | += 0.15·(P − y), clamped ±2 |
| o_type | exercise-type offset: match −1.0, mc_meaning −0.8, mc_target −0.4, fill_blank −0.2, listen_mc 0, word_bank 0.1, order 0.2, translate_to_l1 0.3, translate_to_target 0.9, listen_type 1.0 | fixed |
| c | calibration drift | += 0.03·(y − P), clamped ±1.5 |

Uncertainty per skill = 1/√(1+n) (n = attempts on that skill). Retries in the same session do not update θ (you've just seen the answer).

## 2. Initialisation from placement (`placement.js`)

12-question computerised adaptive test. θ starts at −1.0. Each question is the unasked item whose effective difficulty `b + o_type` is closest to θ (slight penalty for re-using a skill), as word-bank or multiple choice. Update `θ += K(y − P)` with K = max(0.3, 1.2/(1 + 0.25·n)).

Afterwards: every skill's θ = placement θ; items with P(recognition) ≥ 0.85 get an FSRS "Good" state with a due date spread over the next 1–7 days (they return as light review, not as new lessons); the test's own answers count as first exposures. "Start from scratch" sets θ = −1.5 and marks nothing known.

## 3. Review scheduling (`fsrs.js`)

FSRS-4.5 with default weights ([algorithm reference](https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm)). Per item: stability S (days), difficulty D (1–10), last review, due. Retrievability `R = (1 + 19/81 · t/S)^−0.5`; next interval targets the learner's `retention` setting (default 0.9).

Grade mapping: wrong → 1 (Again, due tomorrow) · correct with typo → 2 (Hard) · correct → 3 (Good) · fast correct on a production exercise (< 60% of your average time) → 4 (Easy). Only the first attempt per item per day changes the schedule; a second failure the same day keeps it due tomorrow.

## 4. Session generation (`session.js`)

1. **Size.** `N = clamp(minutes·60 / s, 5, 60)` where s = your median answer time over the last 50 answers + 3 s for reading feedback (default 18 s).
2. **Piles.** *Due* = FSRS due ≤ now, lowest R first. *Weak* = not due but ≥1 wrong in the last 14 days and (≥34% recent errors or < 60% lifetime accuracy). *New* = unseen items in the first two skills (curriculum order) that still have unseen items — the frontier — ordered by lesson, with items tagged with your interest topics moved forward.
3. **Quotas.** review = 70%·N, new = 20%·N, weak = rest. Shortfalls in review are filled with weak items, then with more new items (each new item costs two slots: intro + follow-up), capped at `min(40%·N, minutes + 3)` new items per session. Hearts at 0 (opt-in) → no new items. If almost nothing is available, "practice ahead" pulls the soonest-due items.
4. **Matching.** If ≥4 word items are in the review/weak piles, 4 of them become one matching exercise.
5. **Ordering.** Weighted round-robin (review 0.7 / weak 0.1 / new 0.2) so new material is spread out with reviews first; each new item's follow-up goes ~5 exercises after its introduction; no skill appears 3× in a row if avoidable.
6. **Retry.** A wrong answer is re-queued once at the end (max 8 per session).

## 5. Difficulty targeting

For each item the engine computes P(correct) for every available exercise type and picks the type whose P is closest to your **target success rate** (default 0.82, adjustable 0.60–0.95), plus a small goal bias (conversation → production, reading → comprehension, media → listening, exam → precision). New items always start with recognition (`mc_meaning`). Because P includes the calibration term c, if you are succeeding more than predicted the engine drifts to harder types, and vice versa.

## 6. Errors (`answers.js`)

Typed answers are normalised (Unicode NFKC, case, punctuation, CJK spacing). Typos within edit distance 1 (≥4 chars) or 2 (≥10 chars) are accepted and flagged (not for CJK). Pinyin is accepted with or without tone marks; wrong tone marks → `tone`. Otherwise the answer is compared with the closest accepted variant: `blank`, `word_order` (same words), `missing_word`, `extra_word`, `wrong_word` (one substitution), `meaning`; choice exercises → `wrong_choice`.

Errors feed back three ways: per-item error counts + history (→ *weak* pile), b_personal (→ harder-feeling items get easier exercise types), and the weekly "most common mistake" focus.

## 7. Mastery shown to the learner

Skill mastery = mean over the skill's items of `R(now) × accuracy of the last 3 answers` (unseen = 0). "Strong" ≥ 80%. The first time a skill crosses 80% is stored (`masteredAt`) for the time-to-mastery metric.

## 8. Evaluation

See [EVALUATION.md](EVALUATION.md).
