'use strict';
// FSRS-4.5 review scheduler (Free Spaced Repetition Scheduler).
// Reference: https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm  (MIT)
// Grades: 1 Again, 2 Hard, 3 Good, 4 Easy. Times are ms since epoch; stability is in days.

const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367,
  1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5;
const FACTOR = 19 / 81; // makes R(S, S) = 0.9
const DAY = 86400000;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function retrievability(state, now) {
  if (!state || !state.last) return 0;
  const days = Math.max(0, (now - state.last) / DAY);
  return Math.pow(1 + FACTOR * days / state.S, DECAY);
}

function intervalDays(S, retention) {
  return Math.max(1, Math.round((S / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1)));
}

const initD = g => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

function review(state, grade, now, retention = 0.9) {
  const g = clamp(Math.round(grade), 1, 4);
  let S, D, lapses = state ? state.lapses : 0;
  if (!state || !state.last) {
    S = W[g - 1];
    D = initD(g);
  } else {
    const R = retrievability(state, now);
    const dNext = state.D - W[6] * (g - 3);
    D = clamp(W[7] * initD(4) + (1 - W[7]) * dNext, 1, 10);
    if (g === 1) {
      lapses += 1;
      S = W[11] * Math.pow(state.D, -W[12]) * (Math.pow(state.S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R));
      S = Math.min(S, state.S); // a lapse never increases stability
    } else {
      const hard = g === 2 ? W[15] : 1;
      const easy = g === 4 ? W[16] : 1;
      S = state.S * (1 + Math.exp(W[8]) * (11 - state.D) * Math.pow(state.S, -W[9]) *
        (Math.exp(W[10] * (1 - R)) - 1) * hard * easy);
    }
  }
  S = clamp(S, 0.1, 36500);
  // A failed item comes back tomorrow; otherwise schedule for the target retention.
  const days = g === 1 ? 1 : intervalDays(S, retention);
  return {
    S: +S.toFixed(4), D: +D.toFixed(4), last: now, due: now + days * DAY,
    reps: (state ? state.reps : 0) + 1, lapses,
  };
}

module.exports = { review, retrievability, intervalDays, DAY, W };
