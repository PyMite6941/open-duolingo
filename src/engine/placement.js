'use strict';
// Adaptive placement test. A computerized-adaptive-testing loop over the course items:
// ask the item whose difficulty is closest to the current ability estimate, update the estimate
// with a shrinking step, stop after LENGTH questions. Then seed the learner model.

const fsrs = require('./fsrs');
const ex = require('./exercises');
const { sigmoid, EXERCISE_OFFSETS } = require('./model');

const LENGTH = 12;
const START_THETA = -1.0;
const BEGINNER_THETA = -1.5;

function start(course) {
  return { theta: START_THETA, asked: [], answers: [], done: false };
}

function pickType(course, item, caps) {
  const types = ex.availableTypes(course, item, { ...caps, tts: false });
  return types.includes('word_bank') ? 'word_bank' : types.includes('mc_target') ? 'mc_target' : types[0];
}

function next(course, state, rng = Math.random, caps = {}) {
  if (state.answers.length >= LENGTH) return null;
  const asked = new Set(state.asked);
  const skillsUsed = new Map();
  state.asked.forEach(id => {
    const s = course.itemById.get(id)?.skill;
    skillsUsed.set(s, (skillsUsed.get(s) || 0) + 1);
  });
  let best = null;
  for (const item of course.items) {
    if (asked.has(item.id)) continue;
    const type = pickType(course, item, caps);
    const b = item.difficulty + EXERCISE_OFFSETS[type];
    // Closest to 50% success is most informative; small penalty for over-sampling one skill.
    const score = Math.abs(b - state.theta) + 0.3 * (skillsUsed.get(item.skill) || 0) + rng() * 0.05;
    if (!best || score < best.score) best = { item, type, score };
  }
  if (!best) return null;
  return ex.build(course, best.item, best.type, rng, { mode: 'placement' });
}

function update(state, exercise, item, correct) {
  const n = state.answers.length;
  const b = item.difficulty + EXERCISE_OFFSETS[exercise.type];
  const p = sigmoid(state.theta - b);
  const K = Math.max(0.3, 1.2 / (1 + 0.25 * n));
  state.theta = Math.max(-4, Math.min(4, state.theta + K * ((correct ? 1 : 0) - p)));
  state.asked.push(item.id);
  state.answers.push({ itemId: item.id, type: exercise.type, correct, p: +p.toFixed(3) });
  if (state.answers.length >= LENGTH) state.done = true;
  return p;
}

/**
 * Initialise the learner course from a finished (or skipped) placement:
 *  - every skill's ability starts at the placement estimate;
 *  - items the learner almost certainly knows (P(recognition) >= 0.85) get a review state, spread
 *    over the next week, so they come back as light review instead of being taught as new.
 */
function apply(course, lc, theta, now, rng = Math.random, answers = []) {
  lc.placement = { done: true, theta: +theta.toFixed(3), at: now, answers: answers.length,
    correct: answers.filter(a => a.correct).length };
  for (const s of course.skills) lc.skills[s.id] = { theta: lc.placement.theta, n: 0, lastSeen: null };
  let known = 0;
  for (const item of course.items) {
    const p = sigmoid(theta - (item.difficulty + EXERCISE_OFFSETS.mc_meaning));
    if (p < 0.85 || lc.items[item.id]?.fsrs) continue;
    const st = (lc.items[item.id] = lc.items[item.id] || { seen: 0, correct: 0, bPersonal: 0, errors: {}, history: [] });
    st.fsrs = fsrs.review(null, 3, now);
    st.fsrs.due = now + Math.ceil(rng() * 7) * fsrs.DAY;
    st.fromPlacement = true;
    known++;
  }
  // Answers from the test itself also count as first exposures.
  for (const a of answers) {
    const st = (lc.items[a.itemId] = lc.items[a.itemId] || { seen: 0, correct: 0, bPersonal: 0, errors: {}, history: [] });
    st.seen += 1;
    if (a.correct) st.correct += 1;
    st.history.push({ at: now, correct: a.correct, type: a.type });
    st.fsrs = fsrs.review(null, a.correct ? 3 : 1, now);
  }
  return { theta: lc.placement.theta, knownItems: known };
}

function skip(course, lc, now) {
  return apply(course, lc, BEGINNER_THETA, now, Math.random, []);
}

module.exports = { start, next, update, apply, skip, LENGTH };
