'use strict';
// Daily session generator + grading. Pure functions over (course content, learner course state).

const fsrs = require('./fsrs');
const model = require('./model');
const ex = require('./exercises');
const { checkText, EXPLANATIONS } = require('./answers');
const { dayKey } = require('./gamification');

const MIX = { review: 0.7, new: 0.2, weak: 0.1 };
const WEAK_WINDOW = 14 * fsrs.DAY;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function lessonIndex(course) {
  const idx = new Map();
  const skillOrder = new Map(course.skills.map(s => [s.id, s.order]));
  const lessons = [...course.lessons].sort((a, b) => (skillOrder.get(a.skill) - skillOrder.get(b.skill)) || a.order - b.order);
  let n = 0;
  for (const l of lessons) for (const id of l.items) if (!idx.has(id)) idx.set(id, n++);
  return idx;
}

function isWeak(st, now) {
  if (!st || !st.seen) return false;
  const recent = (st.history || []).filter(h => now - h.at < WEAK_WINDOW);
  const recentWrong = recent.filter(h => !h.correct).length;
  return recentWrong >= 1 && (recentWrong / recent.length >= 0.34 || (st.seen >= 2 && st.correct / st.seen < 0.6));
}

function candidates(course, lc, now) {
  const order = lessonIndex(course);
  const skillOrder = new Map(course.skills.map(s => [s.id, s.order]));
  const interests = new Set(lc.interests || []);
  const due = [], weak = [], fresh = [];
  for (const item of course.items) {
    const st = lc.items[item.id];
    if (st?.fsrs) {
      if (st.fsrs.due <= now) due.push({ item, R: fsrs.retrievability(st.fsrs, now) });
      else if (isWeak(st, now)) weak.push({ item, R: fsrs.retrievability(st.fsrs, now) });
    } else fresh.push(item);
  }
  due.sort((a, b) => a.R - b.R);
  weak.sort((a, b) => a.R - b.R);
  // Frontier = the first two skills (in curriculum order) that still have unseen items.
  const frontierSkills = [...new Set(fresh.map(i => i.skill))]
    .sort((a, b) => skillOrder.get(a) - skillOrder.get(b)).slice(0, 2);
  const frontier = fresh.filter(i => frontierSkills.includes(i.skill));
  const score = i => (order.get(i.id) ?? 1e6) - (i.topics?.some(t => interests.has(t)) ? 4 : 0);
  frontier.sort((a, b) => score(a) - score(b));
  // Items ahead of the frontier, soonest-due first, for "practice ahead" when nothing is due.
  const ahead = course.items.filter(i => lc.items[i.id]?.fsrs && lc.items[i.id].fsrs.due > now)
    .sort((a, b) => lc.items[a.id].fsrs.due - lc.items[b.id].fsrs.due);
  return { due: due.map(d => d.item), weak: weak.map(w => w.item), fresh: frontier, ahead };
}

function avgSeconds(attempts, { fallback = 18, max = 40 } = {}) {
  const ms = attempts.filter(a => a.ms > 0 && a.ms < 120000 && a.mode !== 'placement').slice(-50).map(a => a.ms).sort((a, b) => a - b);
  if (ms.length < 5) return fallback;
  return clamp(ms[Math.floor(ms.length / 2)] / 1000 + 3, 8, max); // median + reading the feedback
}

// Spread exercises so the same skill never appears more than twice in a row.
function interleave(list) {
  const out = [...list];
  for (let i = 2; i < out.length; i++) {
    if (out[i].skill === out[i - 1].skill && out[i].skill === out[i - 2].skill) {
      const j = out.findIndex((e, k) => k > i && e.skill !== out[i].skill && !e.followupOf);
      if (j > 0) [out[i], out[j]] = [out[j], out[i]];
    }
  }
  return out;
}

/**
 * @param course   from content.getCourse
 * @param lc       learner course state
 * @param opts     { minutes, now, rng, caps, target, goal, heartsBlocked, recentAttempts, mode }
 */
function plan(course, lc, opts) {
  const now = opts.now ?? Date.now();
  const rng = opts.rng || Math.random;
  const secs = avgSeconds(opts.recentAttempts || [], course.type === 'code' ? { fallback: 45, max: 150 } : {}); // reading code takes longer
  const N = clamp(Math.round((opts.minutes * 60) / secs), 5, 60);
  const c = candidates(course, lc, now);
  const allowNew = !opts.heartsBlocked && opts.mode !== 'review';

  let qReview = Math.round(N * MIX.review), qNew = allowNew ? Math.round(N * MIX.new) : 0, qWeak = N - qReview - qNew;
  const review = c.due.slice(0, qReview);
  const weak = c.weak.slice(0, qWeak + (qReview - review.length));
  let spare = N - review.length - weak.length - qNew;
  // New items cost two exercises (intro + follow-up); give spare slots to new material first.
  // Never more than ~1 new item per minute of budget (+3), however empty the review queue is.
  const newCap = Math.min(Math.round(N * 0.4), opts.minutes + 3);
  const maxNew = allowNew ? Math.min(newCap, Math.max(qNew, Math.floor((qNew + Math.max(0, spare)) / 2))) : 0;
  const fresh = c.fresh.slice(0, maxNew);
  spare = N - review.length - weak.length - fresh.length * 2;
  const ahead = spare > 0 && review.length + weak.length + fresh.length < 5
    ? c.ahead.filter(i => !weak.includes(i)).slice(0, spare) : [];

  const target = opts.target ?? 0.82;
  const mk = (item, mode, { type: forced, ...extra } = {}) => {
    const type = forced || ex.chooseType(course, lc, item, { target, caps: opts.caps, isNew: mode === 'new', goal: opts.goal || lc.goal });
    return ex.build(course, item, type, rng, { mode, isNew: mode === 'new', p: +model.predict(lc, item, type).toFixed(3), ...extra });
  };

  // One matching exercise per session from reviewed word items, when there are enough.
  const words = [...review, ...weak].filter(i => i.kind === 'word');
  let matchEx = null;
  if (words.length >= 4) {
    const group = ex.shuffle(words, rng).slice(0, 4);
    matchEx = ex.buildMatch(course, group, rng, { mode: 'review' });
    for (const g of group) {
      review.includes(g) ? review.splice(review.indexOf(g), 1) : weak.splice(weak.indexOf(g), 1);
    }
  }

  const reviewEx = [...review, ...ahead].map(i => mk(i, 'review'));
  const weakEx = weak.map(i => mk(i, 'weak'));
  const newEx = fresh.map(i => mk(i, 'new'));
  // Round-robin by quota so new material is spread through the session, with reviews first as warm-up.
  const queue = [];
  const pools = [reviewEx, weakEx, newEx];
  const weights = [0.7, 0.1, 0.2];
  const taken = [0, 0, 0];
  while (pools.some((p, k) => taken[k] < p.length)) {
    let best = -1, bestScore = Infinity;
    pools.forEach((p, k) => {
      if (taken[k] >= p.length) return;
      const s = (taken[k] + 1) / weights[k];
      if (s < bestScore) { bestScore = s; best = k; }
    });
    queue.push(pools[best][taken[best]++]);
  }
  if (matchEx) queue.splice(Math.min(3, queue.length), 0, matchEx);
  // Follow-up for each new item, 4+ exercises after its introduction.
  for (const intro of newEx) {
    const item = course.itemById.get(intro.itemId);
    const pos = queue.indexOf(intro);
    const follow = mk(item, 'followup', { followupOf: intro.id, isNew: false,
      type: ex.chooseType(course, lc, item, { target, caps: opts.caps, goal: opts.goal || lc.goal }) === 'mc_meaning'
        ? (ex.availableTypes(course, item, opts.caps).includes('word_bank') ? 'word_bank' : 'mc_target')
        : undefined });
    queue.splice(Math.min(queue.length, pos + 5), 0, follow);
  }

  const exercises = interleave(queue);
  return {
    exercises,
    plan: { target: N, secondsPerExercise: secs, review: review.length + ahead.length + (matchEx ? 4 : 0), weak: weak.length,
      new: fresh.length, due: c.due.length, heartsBlocked: !!opts.heartsBlocked, practiceAhead: ahead.length },
    estMinutes: +((exercises.length * secs) / 60).toFixed(1),
  };
}

function fsrsGrade({ correct, typo, type, ms, avgMs }) {
  if (!correct) return 1;
  if (typo) return 2;
  const offset = model.EXERCISE_OFFSETS[type] ?? 0;
  if (offset >= 0.3 && avgMs && ms && ms < avgMs * 0.6) return 4;
  return 3;
}

// Grade a single answer against an exercise's private key.
function grade(exercise, answer) {
  const k = exercise.key;
  if (k.kind === 'choice') {
    const correct = answer === k.optionId;
    return { correct, typo: false, errorType: correct ? null : 'wrong_choice', note: k.note };
  }
  if (k.kind === 'text') {
    const text = Array.isArray(answer) ? answer.join(exercise.joiner ?? ' ') : String(answer ?? '');
    return checkText(text, k.accepted, k.lang, { translit: k.translit, allowTypos: k.allowTypos });
  }
  if (k.kind === 'output' || k.kind === 'lines') {
    const text = Array.isArray(answer) ? answer.join('\n') : String(answer ?? '');
    const norm = s => String(s).replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
    const correct = k.accepted.some(a => norm(a) === norm(text));
    return { correct, typo: false, errorType: correct ? null : k.kind === 'output' ? 'wrong_output' : 'wrong_order', note: k.note };
  }
  if (k.kind === 'code') {
    // The browser runs the learner's code against the tests (code never runs on the server) and reports
    // the result. Where no in-browser runtime exists, fall back to comparing with accepted solutions.
    const code = String(answer?.code ?? '');
    if (answer?.run?.ran) return { correct: !!answer.run.passed, typo: false, errorType: answer.run.passed ? null : 'tests_failed' };
    const squash = s => String(s).replace(/\/\/[^\n]*|#[^\n]*/g, '').replace(/\s+/g, '').replace(/;+(?=}|$)/g, '');
    const correct = !!code.trim() && k.accepted.some(a => squash(a) === squash(code));
    return { correct, typo: false, errorType: correct ? null : 'tests_failed',
      note: correct ? null : 'Checked against the reference solution (this language cannot run in the browser yet), so a different correct answer may be marked wrong.' };
  }
  throw new Error(`cannot grade ${exercise.type} with grade()`);
}

/**
 * Apply one graded attempt to the learner model + review schedule.
 * Returns the attempt record (caller persists it).
 */
function applyAttempt(lc, course, { item, type, correct, typo, errorType, retry, ms, avgMs, now, mode, retention }) {
  const st = model.itemState(lc, item.id);
  const before = st.fsrs ? { ...st.fsrs } : null;
  const elapsedDays = before?.last ? (now - before.last) / fsrs.DAY : null;
  let p, g = null;
  if (!retry) {
    p = model.update(lc, item, type, correct, now);
    st.seen += 1;
    if (correct) st.correct += 1;
    // The review schedule changes at most once per day per item (first attempt of the day).
    if (!before?.last || dayKey(before.last) !== dayKey(now)) {
      g = fsrsGrade({ correct, typo, type, ms, avgMs });
      st.fsrs = fsrs.review(before, g, now, retention);
    } else if (!correct) {
      st.fsrs.due = Math.min(st.fsrs.due, now + fsrs.DAY); // failed again today -> back tomorrow
    }
  } else p = model.predict(lc, item, type);
  if (!correct) {
    st.errors[errorType] = (st.errors[errorType] || 0) + 1;
    st.lastError = { type: errorType, at: now };
  }
  if (!retry) {
    st.history.push({ at: now, correct, type });
    if (st.history.length > 10) st.history.shift();
  }
  st.lastSeen = now;
  // Record when a skill first crosses 80% mastery (time-to-mastery metric).
  const sk = lc.skills[item.skill];
  if (sk && !sk.masteredAt && skillMastery(course, lc, item.skill, now) >= 0.8) sk.masteredAt = now;
  return { p: +p.toFixed(3), elapsedDays: elapsedDays === null ? null : +elapsedDays.toFixed(2), grade: g };
}

function skillMastery(course, lc, skillId, now) {
  const items = course.items.filter(i => i.skill === skillId);
  if (!items.length) return 0;
  // Mastery of an item = predicted recall (FSRS) x recent accuracy (last 3 answers), so an item
  // that was just failed does not count as known merely because it was seen a moment ago.
  let sum = 0;
  for (const i of items) {
    const st = lc.items[i.id];
    if (!st?.fsrs) continue;
    const recent = (st.history || []).slice(-3);
    const acc = recent.length ? recent.filter(h => h.correct).length / recent.length : 1;
    sum += fsrs.retrievability(st.fsrs, now) * acc;
  }
  return sum / items.length;
}

module.exports = { plan, grade, applyAttempt, skillMastery, candidates, fsrsGrade, avgSeconds, EXPLANATIONS, MIX };
