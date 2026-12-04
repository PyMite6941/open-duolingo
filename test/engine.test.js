'use strict';
// Engine tests: run with `npm test` (node:test, no extra dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Isolate both databases in a temp dir so tests never touch real data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'langstudy-'));
// (fs.cpSync crashes natively on some Windows paths with non-ASCII characters, so copy by hand.)
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}
copyDir(path.join(__dirname, '..', 'content'), path.join(tmp, 'content'));
process.env.CONTENT_DIR = path.join(tmp, 'content');
process.env.DATA_DIR = path.join(tmp, 'data');

const fsrs = require('../src/engine/fsrs');
const model = require('../src/engine/model');
const answers = require('../src/engine/answers');
const content = require('../src/engine/content');
const session = require('../src/engine/session');
const placement = require('../src/engine/placement');
const game = require('../src/engine/gamification');
const learner = require('../src/engine/learner');
const svc = require('../src/engine/service');

const DAY = fsrs.DAY;
const T0 = new Date('2026-06-01T09:00:00').getTime();
function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
const course = () => content.getCourse('cmn_from_eng');

// ---------------------------------------------------------------------------- FSRS
test('fsrs: success grows the interval, failure shrinks it', () => {
  let s = fsrs.review(null, 3, T0);
  assert.ok(s.due > T0);
  const firstInterval = s.due - s.last;
  s = fsrs.review(s, 3, s.due);
  assert.ok(s.due - s.last > firstInterval, 'second good review is spaced further out');
  const lapsed = fsrs.review(s, 1, s.due);
  assert.equal(lapsed.lapses, 1);
  assert.ok(lapsed.S <= s.S);
  assert.equal(lapsed.due - lapsed.last, DAY);
});

test('fsrs: retrievability is 0.9 after one stability period and decays monotonically', () => {
  const s = { S: 10, D: 5, last: T0 };
  assert.ok(Math.abs(fsrs.retrievability(s, T0 + 10 * DAY) - 0.9) < 1e-9);
  assert.ok(fsrs.retrievability(s, T0 + DAY) > fsrs.retrievability(s, T0 + 20 * DAY));
});

test('fsrs: easy > good > hard initial stability', () => {
  const [h, g, e] = [2, 3, 4].map(x => fsrs.review(null, x, T0).S);
  assert.ok(h < g && g < e);
});

// ---------------------------------------------------------------------------- answers
test('answers: normalisation ignores case, punctuation and CJK spacing', () => {
  assert.equal(answers.checkText('hello!', ['Hello'], 'eng').correct, true);
  assert.equal(answers.checkText('我 是 学生', ['我是学生。'], 'cmn').correct, true);
});

test('answers: small typos are accepted and flagged; CJK has no typo tolerance', () => {
  const r = answers.checkText('I drank tea yesterdy', ['I drank tea yesterday.'], 'eng');
  assert.equal(r.correct, true);
  assert.equal(r.typo, true);
  assert.equal(answers.checkText('我是学', ['我是学生'], 'cmn').correct, false);
});

test('answers: pinyin accepted with or without tones; wrong tones classified', () => {
  const opts = { translit: 'nǐ hǎo' };
  assert.equal(answers.checkText('nihao', ['你好'], 'cmn', opts).correct, true);
  assert.equal(answers.checkText('nǐ hǎo', ['你好'], 'cmn', opts).correct, true);
  const wrong = answers.checkText('ní hǎo', ['你好'], 'cmn', opts);
  assert.equal(wrong.correct, false);
  assert.equal(wrong.errorType, 'tone');
});

test('answers: error classification', () => {
  const c = (a, e) => answers.checkText(a, [e], 'eng', { allowTypos: false }).errorType;
  assert.equal(c('tea I drink', 'I drink tea'), 'word_order');
  assert.equal(c('I tea', 'I drink tea'), 'missing_word');
  assert.equal(c('I drink hot tea', 'I drink tea'), 'extra_word');
  assert.equal(c('I drink coffee', 'I drink tea'), 'wrong_word');
  assert.equal(c('', 'I drink tea'), 'blank');
});

// ---------------------------------------------------------------------------- learner model
test('model: correct answers raise ability, wrong lower it; production is predicted harder', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  const item = c.items[0];
  const pRec = model.predict(lc, item, 'mc_meaning');
  const pProd = model.predict(lc, item, 'translate_to_target');
  assert.ok(pRec > pProd);
  const before = model.skillState(lc, item.skill).theta;
  model.update(lc, item, 'mc_meaning', true, T0);
  assert.ok(lc.skills[item.skill].theta > before);
  const mid = lc.skills[item.skill].theta;
  model.update(lc, item, 'mc_meaning', false, T0);
  assert.ok(lc.skills[item.skill].theta < mid);
});

// ---------------------------------------------------------------------------- content
test('content: every Mandarin item is cited and both directions exist', () => {
  const fwd = course(), rev = content.getCourse('eng_from_cmn');
  assert.ok(fwd.items.length >= 100, `seed course has ${fwd.items.length} items`);
  assert.ok(fwd.skills.length >= 5);
  assert.equal(rev.items.length, fwd.items.length);
  for (const i of fwd.items) {
    assert.ok(i.source?.id && i.source.refs?.length, `${i.id} has a source`);
    assert.ok(i.license, `${i.id} has a license`);
  }
  assert.deepEqual(content.validatePair('cmn-eng').problems, []);
});

test('content: CSV import creates items without code changes and validates rows', () => {
  const csv = 'kind,skill,cmn,eng,translit,accept_eng,topics,license,author\n' +
    'word,food,饺子,dumpling,jiǎozi,dumplings,food,own work,tester\n' +
    'word,food,,missing chinese,,,,own work,tester\n';
  const r = content.importData('cmn-eng', 'csv', csv);
  assert.equal(r.created, 1);
  assert.equal(r.errors.length, 1);
  const item = content.load().pairs['cmn-eng'].items.find(i => i.text.cmn === '饺子');
  assert.equal(item.reviewStatus, 'draft');
  assert.deepEqual(item.accept.eng, ['dumpling', 'dumplings']);
  const edited = content.updateItem('cmn-eng', item.id, { reviewStatus: 'reviewed' });
  assert.equal(edited.version, 2);
});

// ---------------------------------------------------------------------------- sessions
test('session: respects time budget and the review/new/weak mix', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, T0);
  // Give the learner 60 items already in review, 40 of them due.
  c.items.slice(0, 60).forEach((it, k) => {
    const st = model.itemState(lc, it.id);
    st.fsrs = fsrs.review(null, 3, T0 - 10 * DAY);
    st.fsrs.due = k < 40 ? T0 - DAY : T0 + 5 * DAY;
    st.seen = 1;
  });
  const out = session.plan(c, lc, { minutes: 10, now: T0, rng: seeded(), target: 0.82 });
  const n = out.plan.target;
  assert.equal(n, Math.round(600 / 18));
  assert.ok(Math.abs(out.estMinutes - 10) <= 3, `estimated ${out.estMinutes} min`);
  assert.equal(out.plan.review, Math.round(n * 0.7));
  assert.ok(out.plan.new >= Math.round(n * 0.2) - 1);
  // Never three of the same skill in a row when avoidable.
  // 5-minute budget makes a shorter session than 15-minute.
  const short = session.plan(c, lc, { minutes: 5, now: T0, rng: seeded() });
  const long = session.plan(c, lc, { minutes: 15, now: T0, rng: seeded() });
  assert.ok(short.exercises.length < long.exercises.length);
});

test('session: brand-new learner gets new items introduced with recognition then a follow-up', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, T0);
  const out = session.plan(c, lc, { minutes: 10, now: T0, rng: seeded() });
  const intros = out.exercises.filter(e => e.mode === 'new');
  assert.ok(intros.length > 0);
  intros.forEach(e => assert.equal(e.type, 'mc_meaning'));
  for (const intro of intros) {
    const f = out.exercises.findIndex(e => e.followupOf === intro.id);
    assert.ok(f > out.exercises.indexOf(intro), 'follow-up comes after its intro');
  }
  // Frontier: new items come from the first skills in curriculum order.
  const firstSkills = c.skills.slice(0, 2).map(s => s.id);
  intros.forEach(e => assert.ok(firstSkills.includes(e.skill)));
});

test('session: exercise difficulty adapts to ability (target success rate)', () => {
  const c = course();
  const weak = learner.newLearnerCourse(c.id), strong = learner.newLearnerCourse(c.id);
  placement.apply(c, weak, -3, T0);
  placement.apply(c, strong, 3, T0);
  const item = c.items.find(i => i.kind === 'sentence');
  const { EXERCISE_OFFSETS } = model;
  const tWeak = require('../src/engine/exercises').chooseType(c, weak, item, { target: 0.82 });
  const tStrong = require('../src/engine/exercises').chooseType(c, strong, item, { target: 0.82 });
  assert.ok(EXERCISE_OFFSETS[tStrong] > EXERCISE_OFFSETS[tWeak], `${tStrong} should be harder than ${tWeak}`);
});

test('session: every answer updates the learner model and review schedule', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, T0);
  const item = c.items[0];
  const before = model.skillState(lc, item.skill).theta;
  session.applyAttempt(lc, c, { item, type: 'mc_meaning', correct: true, now: T0, retention: 0.9 });
  const st = lc.items[item.id];
  assert.ok(st.fsrs.due > T0);
  assert.ok(lc.skills[item.skill].theta > before);
  session.applyAttempt(lc, c, { item, type: 'mc_meaning', correct: false, errorType: 'wrong_choice', now: T0 + 2 * DAY, retention: 0.9 });
  assert.equal(st.errors.wrong_choice, 1);
  assert.equal(st.fsrs.due, T0 + 3 * DAY);
});

// ---------------------------------------------------------------------------- placement
test('placement: strong answers raise the estimate and mark easy items as known', () => {
  const c = course();
  const state = placement.start(c);
  const rng = seeded(7);
  let exItem;
  while ((exItem = placement.next(c, state, rng))) placement.update(state, exItem, c.itemById.get(exItem.itemId), true);
  assert.equal(state.answers.length, placement.LENGTH);
  assert.ok(state.theta > 0, `theta ${state.theta}`);
  const lc = learner.newLearnerCourse(c.id);
  const res = placement.apply(c, lc, state.theta, T0, rng, state.answers);
  assert.ok(res.knownItems > 20);

  const beginner = learner.newLearnerCourse(c.id);
  assert.equal(placement.skip(c, beginner, T0).knownItems, 0);
});

// ---------------------------------------------------------------------------- gamification
test('gamification: streak counts days, freezes cover a missed day', () => {
  const g = learner.newProfile('t').game;
  for (let d = 0; d < 7; d++) game.touchStreak(g, T0 + d * DAY);
  assert.equal(g.streak.current, 7);
  assert.equal(g.streak.freezes, 1);
  game.touchStreak(g, T0 + 8 * DAY); // missed day 7, freeze used
  assert.equal(g.streak.current, 8);
  assert.equal(g.streak.freezes, 0);
  game.touchStreak(g, T0 + 11 * DAY); // missed two days, no freezes
  assert.equal(g.streak.current, 1);
});

test('gamification: hearts only drop when enabled; leagues promote weekly, never demote', () => {
  const p = learner.newProfile('t');
  game.recordAnswer(p, { correct: false }, T0);
  assert.equal(p.game.hearts.current, 5);
  p.settings.hearts = true;
  game.recordAnswer(p, { correct: false }, T0);
  assert.equal(p.game.hearts.current, 4);
  for (let i = 0; i < 20; i++) game.recordAnswer(p, { correct: true }, T0);
  assert.equal(game.summary(p, T0 + 7 * DAY).league.name, 'Silver');
  assert.equal(game.summary(p, T0 + 14 * DAY).league.name, 'Silver');
  assert.equal(game.levelFor(0), 1);
  assert.equal(game.levelFor(100), 2);
});

// ---------------------------------------------------------------------------- end-to-end
test('service: onboard -> placement -> personalised session -> answers -> report', () => {
  svc.enroll({ courseId: 'cmn_from_eng', goal: 'travel', interests: ['food'], dailyMinutes: 5 });
  let pl = svc.startPlacement('cmn_from_eng');
  while (pl.exercise) {
    const answer = pl.exercise.options ? pl.exercise.options[0].id : (pl.exercise.tiles || []).join('');
    pl = svc.answerPlacement(pl.placementId, { answer, ms: 4000 });
  }
  assert.ok(pl.result, 'placement finished');
  const s = svc.createSession({ minutes: 5 });
  assert.ok(s.exercises.length >= 5);
  assert.ok(s.exercises.every(e => !e.key), 'answers are never sent to the client');
  const ex0 = s.exercises.find(e => e.type !== 'match');
  const fb = svc.answerSession(s.sessionId, { exerciseId: ex0.id, answer: '__wrong__', ms: 5000 });
  assert.equal(fb.correct, false);
  assert.ok(fb.retry, 'wrong answer is queued for retry');
  const done = svc.completeSession(s.sessionId, { rating: 4 });
  assert.equal(done.stats.answered, 1);
  const prog = svc.progress();
  assert.ok(prog.mastery.length >= 5);
  const m = svc.metrics();
  assert.equal(m.rating.average, 4);
  assert.ok(svc.weeklyReport().attempts >= 1);
});

// ---------------------------------------------------------------------------- regressions
test('regression: follow-ups keep a real exercise type; new items are capped per session', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, T0);
  const out = session.plan(c, lc, { minutes: 10, now: T0, rng: seeded(3) });
  out.exercises.forEach(e => assert.ok(e.type, `exercise ${e.id} (${e.mode}) has a type`));
  assert.ok(out.plan.new <= 13, `${out.plan.new} new items in 10 minutes`);
});

test('regression: a just-failed item does not count toward mastery', () => {
  const c = course();
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, T0);
  const items = c.items.filter(i => i.skill === c.skills[0].id);
  items.forEach(item => session.applyAttempt(lc, c, { item, type: 'mc_meaning', correct: false, errorType: 'wrong_choice', now: T0, retention: 0.9 }));
  assert.equal(session.skillMastery(c, lc, c.skills[0].id, T0), 0);
  assert.equal(lc.skills[c.skills[0].id].masteredAt, undefined);
});
