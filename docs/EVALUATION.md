# Evaluation plan

Everything below is computed from the attempt log by `engine/reports.js` and exposed at `GET /api/metrics` (Progress → "Is personalisation working?" in the web UI, `tux metrics` in the terminal).

| Metric | Definition | Healthy range | If off |
|---|---|---|---|
| **Success rate** | first-try correct ÷ first tries (excludes placement + retries), overall and last 50 | within ±5 pts of target (default 82%) | too high → calibration should push harder types; too low → check item difficulty priors |
| **Calibration** | mean predicted P vs observed success; drift term `c` | |mean P − observed| < 0.05; |c| < 0.5 | large drift = priors or type offsets wrong for this learner/course |
| **Retention** | success on reviews ≥1 day after the previous review, bucketed 1–3 d / 4–14 d / 15 d+ | ≈ requested retention (0.9) | lower → raise retention setting or check FSRS weights |
| **Time to mastery** | days from first attempt on a skill to recall ≥ 80% | trending down across skills | flat/rising → new-item rate too high |
| **Engagement / dropout** | sessions completed ÷ started; active days in last 14 | ≥ 80%; ≥ 10/14 | abandoned sessions → sessions too long or too hard |
| **User rating** | optional 1–5 after each session | ≥ 4 | qualitative check |

## Experiments (v0.2+)

Comparisons worth running once there is a few weeks of data (one learner can alternate weeks; a group can split profiles):

1. **Adaptive types vs fixed mix** — `targetSuccess` targeting on vs a fixed exercise rotation. Compare 7-day retention and time-to-mastery.
2. **Target success 0.75 vs 0.85** — retention vs session ratings.
3. **Interest boost on/off** — completion rate and rating.
4. **New-item cap** — `minutes+3` vs `minutes/2`.

Record which variant was active per week in the session `plan` (add a `variant` field) so the attempt log stays the single source of truth.

## Test coverage

`npm test` (20 tests): FSRS behaviour, answer normalisation/typos/pinyin/error classes, model updates, content citations + CSV import, session sizing/mix/frontier/follow-ups, difficulty adaptation, per-answer model + schedule updates, placement, streak freezes, opt-in hearts, leagues, and one end-to-end onboarding → placement → session → report run against isolated temp databases.
