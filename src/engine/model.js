'use strict';
// Learner model: an Elo / 1-parameter IRT style knowledge-tracing model.
//   P(correct) = sigmoid(theta_skill + calibration - (b_item + b_personal + offset_exercise))
// theta_skill   — learner ability on a skill (starts at the placement estimate)
// b_item        — difficulty prior from the content DB
// b_personal    — per-learner adjustment of that item's difficulty
// offset        — how hard the exercise *type* is (recognition < production)
// calibration   — learner-wide drift that pulls observed success toward the target rate

const sigmoid = x => 1 / (1 + Math.exp(-x));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const EXERCISE_OFFSETS = {
  match: -1.0,
  mc_meaning: -0.8,   // see target, pick meaning
  mc_target: -0.4,    // see meaning, pick target
  fill_blank: -0.2,
  listen_mc: 0.0,     // hear target, pick meaning
  word_bank: 0.1,
  order: 0.2,
  translate_to_l1: 0.3,
  translate_to_target: 0.9,
  listen_type: 1.0,   // dictation
  // programming courses
  code_predict_mc: -0.4, // read code, pick its output
  code_fill: -0.2,       // pick the missing token
  code_order: 0.2,       // put the lines in order
  code_bug: 0.3,         // find the broken line
  code_predict: 0.5,     // read code, type its exact output
  code_write: 0.9,       // write it yourself
};

function skillState(course, skillId, fallbackTheta = 0) {
  if (!course.skills[skillId]) course.skills[skillId] = { theta: fallbackTheta, n: 0, lastSeen: null };
  return course.skills[skillId];
}

function itemState(course, itemId) {
  if (!course.items[itemId]) course.items[itemId] = { seen: 0, correct: 0, bPersonal: 0, errors: {}, history: [] };
  return course.items[itemId];
}

function predict(course, item, type) {
  const sk = skillState(course, item.skill, course.placement?.theta ?? 0);
  const st = course.items[item.id];
  const b = item.difficulty + (st ? st.bPersonal : 0) + (EXERCISE_OFFSETS[type] ?? 0);
  return sigmoid(sk.theta + (course.calibration || 0) - b);
}

// Uncertainty shrinks with evidence: ~1 for a new skill, ~0.2 after 25 attempts.
const uncertainty = n => +(1 / Math.sqrt(1 + n)).toFixed(3);

function update(course, item, type, correct, now) {
  const y = correct ? 1 : 0;
  const p = predict(course, item, type);
  const sk = skillState(course, item.skill, course.placement?.theta ?? 0);
  const K = Math.max(0.08, 0.6 / (1 + 0.08 * sk.n));
  sk.theta = clamp(sk.theta + K * (y - p), -4, 4);
  sk.n += 1;
  sk.lastSeen = now;
  const st = itemState(course, item.id);
  st.bPersonal = clamp(st.bPersonal + 0.15 * (p - y), -2, 2);
  course.calibration = clamp((course.calibration || 0) + 0.03 * (y - p), -1.5, 1.5);
  return p;
}

module.exports = { sigmoid, predict, update, skillState, itemState, uncertainty, EXERCISE_OFFSETS };
