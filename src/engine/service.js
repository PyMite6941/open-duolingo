'use strict';
// Service layer: the one place that combines the content DB, the learner DB and the engine.
// The HTTP API is a thin wrapper around these functions; the web UI and `tux` both go through it.

const content = require('./content');
const IME = require('./ime');
const learner = require('./learner');
const session = require('./session');
const placement = require('./placement');
const reports = require('./reports');
const game = require('./gamification');
const ex = require('./exercises');
const { EXPLANATIONS } = require('./answers');

const GOALS = ['travel', 'conversation', 'reading', 'exam', 'media'];
const MINUTES = [5, 10, 15, 20];
const TOPICS = ['greetings', 'food', 'travel', 'family', 'work', 'school', 'time', 'feelings', 'weather', 'health', 'shopping', 'media'];
const { httpError } = content;

const now = () => Date.now();
const newId = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function active() {
  return learner.ensureProfile();
}

function courseOrThrow(id) {
  const c = content.getCourse(id);
  if (!c) throw httpError(404, `course ${id} not found`);
  return c;
}

function learnerCourse(profile, courseId) {
  const lc = profile.courses[courseId || profile.activeCourse];
  if (!lc) throw httpError(400, 'not enrolled in this course — choose a course first');
  return lc;
}

function profileAttempts(profile, courseId) {
  return learner.load().attempts.filter(a => a.profileId === profile.id && (!courseId || a.courseId === courseId));
}

// ------------------------------------------------------------------------------ profiles
function listProfiles() {
  const db = learner.load();
  return { active: db.activeProfile, profiles: Object.values(db.profiles).map(p => ({ id: p.id, name: p.name, activeCourse: p.activeCourse })) };
}

function createProfile(name) {
  const db = learner.load();
  const p = learner.newProfile(String(name || 'Learner').slice(0, 40));
  db.profiles[p.id] = p;
  db.activeProfile = p.id;
  learner.save();
  return me();
}

function switchProfile(id) {
  const db = learner.load();
  if (!db.profiles[id]) throw httpError(404, 'profile not found');
  db.activeProfile = id;
  learner.save();
  return me();
}

function me() {
  const p = active();
  const lc = p.activeCourse ? p.courses[p.activeCourse] : null;
  return {
    id: p.id, name: p.name, settings: p.settings, activeCourse: p.activeCourse,
    enrolled: Object.values(p.courses).map(c => ({ courseId: c.courseId, goal: c.goal, interests: c.interests, placementDone: c.placement.done })),
    course: lc ? { courseId: lc.courseId, goal: lc.goal, interests: lc.interests, placement: lc.placement } : null,
    game: game.summary(p),
    options: { goals: GOALS, minutes: MINUTES, topics: TOPICS },
  };
}

function updateSettings(patch) {
  const p = active();
  const s = p.settings;
  if (patch.name !== undefined) p.name = String(patch.name).slice(0, 40) || p.name;
  if (patch.dailyMinutes !== undefined) {
    const m = Number(patch.dailyMinutes);
    if (!(m >= 3 && m <= 60)) throw httpError(400, 'dailyMinutes must be 3–60');
    s.dailyMinutes = m;
  }
  if (patch.targetSuccess !== undefined) {
    const t = Number(patch.targetSuccess);
    if (!(t >= 0.6 && t <= 0.95)) throw httpError(400, 'targetSuccess must be 0.6–0.95');
    s.targetSuccess = t;
  }
  if (patch.retention !== undefined) {
    const r = Number(patch.retention);
    if (!(r >= 0.7 && r <= 0.97)) throw httpError(400, 'retention must be 0.7–0.97');
    s.retention = r;
  }
  for (const k of ['hearts', 'showTranslit', 'tts']) if (patch[k] !== undefined) s[k] = !!patch[k];
  if (patch.input !== undefined) {
    if (typeof patch.input !== 'object' || !patch.input) throw httpError(400, 'input must be an object of language -> method');
    s.input = { ...(s.input || {}) };
    for (const [lang, id] of Object.entries(patch.input)) {
      if (!/^[a-z]{3}$/.test(lang)) throw httpError(400, `bad language code: ${lang}`);
      if (id !== 'off' && !IME.method(lang, id)) throw httpError(400, `no typing method ${id} for ${lang}`);
      s.input[lang] = id;
    }
  }
  if (patch.goal !== undefined || patch.interests !== undefined) {
    const lc = learnerCourse(p);
    if (patch.goal !== undefined) {
      if (!GOALS.includes(patch.goal)) throw httpError(400, `goal must be one of ${GOALS.join(', ')}`);
      lc.goal = patch.goal;
    }
    if (patch.interests !== undefined) lc.interests = [].concat(patch.interests).filter(t => TOPICS.includes(t));
  }
  learner.save();
  return me();
}

// ------------------------------------------------------------------------------ courses
function enroll({ courseId, goal = 'conversation', interests = [], dailyMinutes }) {
  courseOrThrow(courseId);
  if (!GOALS.includes(goal)) throw httpError(400, `goal must be one of ${GOALS.join(', ')}`);
  const p = active();
  if (!p.courses[courseId]) p.courses[courseId] = learner.newLearnerCourse(courseId, { goal, interests: [].concat(interests).filter(t => TOPICS.includes(t)) });
  else Object.assign(p.courses[courseId], { goal, interests: [].concat(interests).filter(t => TOPICS.includes(t)) });
  p.activeCourse = courseId;
  if (dailyMinutes) p.settings.dailyMinutes = Number(dailyMinutes);
  learner.save();
  return me();
}

function switchCourse(courseId) {
  const p = active();
  if (!p.courses[courseId]) throw httpError(400, 'not enrolled in that course');
  p.activeCourse = courseId;
  learner.save();
  return me();
}

function courseDetail(courseId) {
  const c = courseOrThrow(courseId);
  return {
    id: c.id, title: c.title, learn: c.learn, from: c.from, mode: c.mode, pairId: c.pairId,
    learnLang: c.learnLang, fromLang: c.fromLang, items: c.items.length,
    skills: c.skills.map(s => ({ ...s, items: c.items.filter(i => i.skill === s.id).length })),
    lessons: c.lessons.length, sources: c.sources,
  };
}

// ------------------------------------------------------------------------------ placement
function startPlacement(courseId, caps = {}) {
  const p = active();
  const id = courseId || p.activeCourse;
  const c = courseOrThrow(id);
  const lc = learnerCourse(p, id);
  const state = placement.start(c);
  const first = placement.next(c, state, Math.random, caps);
  const db = learner.load();
  const rec = { id: newId('pl'), kind: 'placement', profileId: p.id, courseId: id, createdAt: now(), state, current: first, caps };
  db.sessions.push(rec);
  learner.save();
  return { placementId: rec.id, length: placement.LENGTH, index: 0, exercise: ex.publicView(first), lc: lc.placement };
}

function findSession(id, kind) {
  const s = learner.load().sessions.find(x => x.id === id && x.kind === kind);
  if (!s) throw httpError(404, `${kind} not found`);
  if (s.profileId !== active().id) throw httpError(403, 'belongs to another profile');
  return s;
}

function answerPlacement(placementId, { answer, ms }) {
  const rec = findSession(placementId, 'placement');
  if (rec.completedAt) throw httpError(400, 'placement already finished');
  const p = active();
  const c = courseOrThrow(rec.courseId);
  const item = c.itemById.get(rec.current.itemId);
  const g = session.grade(rec.current, answer);
  const pr = placement.update(rec.state, rec.current, item, g.correct);
  learner.load().attempts.push({ id: newId('a'), profileId: p.id, courseId: rec.courseId, sessionId: rec.id, itemId: item.id,
    skill: item.skill, type: rec.current.type, mode: 'placement', correct: g.correct, errorType: g.errorType, retry: false,
    p: +pr.toFixed(3), ms: Number(ms) || 0, at: now(), elapsedDays: null });
  const feedback = { correct: g.correct, expected: rec.current.key.display };
  let result = null;
  if (rec.state.done) {
    result = placement.apply(c, learnerCourse(p, rec.courseId), rec.state.theta, now(), Math.random, rec.state.answers);
    rec.completedAt = now();
    rec.current = null;
  } else rec.current = placement.next(c, rec.state, Math.random, rec.caps);
  learner.save();
  return { placementId: rec.id, feedback, index: rec.state.answers.length, length: placement.LENGTH, exercise: ex.publicView(rec.current), result };
}

function skipPlacement(courseId) {
  const p = active();
  const id = courseId || p.activeCourse;
  const c = courseOrThrow(id);
  const res = placement.skip(c, learnerCourse(p, id), now());
  learner.save();
  return res;
}

// ------------------------------------------------------------------------------ daily sessions
function heartsBlocked(p) {
  if (!p.settings.hearts) return false;
  return game.summary(p).hearts.current <= 0;
}

function createSession({ courseId, minutes, mode = 'daily', caps = {} } = {}) {
  const p = active();
  const id = courseId || p.activeCourse;
  if (!id) throw httpError(400, 'choose a course first');
  const c = courseOrThrow(id);
  const lc = learnerCourse(p, id);
  if (!lc.placement.done) throw httpError(409, 'finish or skip the placement test first');
  const out = session.plan(c, lc, {
    minutes: Number(minutes) || p.settings.dailyMinutes, now: now(), caps, mode,
    target: p.settings.targetSuccess, goal: lc.goal, heartsBlocked: heartsBlocked(p),
    recentAttempts: profileAttempts(p, id),
  });
  const rec = { id: newId('s'), kind: 'session', profileId: p.id, courseId: id, createdAt: now(), caps,
    minutes: Number(minutes) || p.settings.dailyMinutes, plan: out.plan, exercises: out.exercises, done: {}, retries: 0 };
  const db = learner.load();
  db.sessions.push(rec);
  // Keep the learner file small: drop exercise bodies of old sessions (stats stay).
  db.sessions.slice(0, -30).forEach(s => { if (s.exercises) s.exercises = undefined; if (s.current) s.current = undefined; });
  learner.save();
  return { sessionId: rec.id, plan: out.plan, estMinutes: out.estMinutes, exercises: out.exercises.map(ex.publicView) };
}

function answerSession(sessionId, { exerciseId, answer, ms }) {
  const rec = findSession(sessionId, 'session');
  if (rec.completedAt) throw httpError(400, 'session already completed');
  const exercise = rec.exercises.find(e => e.id === exerciseId);
  if (!exercise) throw httpError(404, 'exercise not in this session');
  if (rec.done[exerciseId]) throw httpError(409, 'exercise already answered');
  const p = active();
  const c = courseOrThrow(rec.courseId);
  const lc = learnerCourse(p, rec.courseId);
  const t = now();
  const attempts = learner.load().attempts;
  const recent = profileAttempts(p, rec.courseId).slice(-50).filter(a => a.ms > 0);
  const avgMs = recent.length ? recent.reduce((s, a) => s + a.ms, 0) / recent.length : null;
  const isRetry = !!exercise.retryOf;

  // Matching: the interface reports which items it got wrong on the first try.
  const graded = exercise.type === 'match'
    ? exercise.itemIds.map(id => ({ item: c.itemById.get(id), correct: !(answer?.mistakes || []).includes(id), typo: false, errorType: 'wrong_choice' }))
    : [{ item: c.itemById.get(exercise.itemId), ...session.grade(exercise, answer) }];

  let xp = 0;
  const results = [];
  for (const g of graded) {
    if (!g.item) continue;
    const type = exercise.type === 'match' ? 'match' : exercise.type;
    const errorType = g.correct ? null : g.errorType;
    const res = session.applyAttempt(lc, c, { item: g.item, type, correct: g.correct, typo: g.typo, errorType, retry: isRetry,
      ms: Number(ms) || 0, avgMs, now: t, mode: exercise.mode, retention: p.settings.retention });
    const gained = game.recordAnswer(p, { correct: g.correct, retry: isRetry, p: res.p, ms: exercise.type === 'match' ? (Number(ms) || 0) / graded.length : Number(ms) || 0 }, t);
    xp += gained;
    attempts.push({ id: newId('a'), profileId: p.id, courseId: rec.courseId, sessionId: rec.id, itemId: g.item.id, skill: g.item.skill,
      type, mode: exercise.mode, correct: g.correct, typo: !!g.typo, errorType, retry: isRetry, p: res.p, grade: res.grade,
      ms: Number(ms) || 0, at: t, elapsedDays: res.elapsedDays,
      answer: typeof answer === 'string' ? answer.slice(0, 200) : Array.isArray(answer) ? answer.join(exercise.joiner ?? ' ').slice(0, 200) : undefined });
    results.push({ itemId: g.item.id, correct: g.correct, errorType });
  }
  rec.done[exerciseId] = { correct: results.every(r => r.correct), at: t };
  rec.xp = (rec.xp || 0) + xp;

  const first = graded[0];
  const correct = results.every(r => r.correct);
  // Immediate retry: a wrong answer comes back once at the end of the session.
  let retryQueued = false;
  if (!correct && !isRetry && exercise.type !== 'match' && rec.retries < 8) {
    const item = first.item;
    const retry = ex.build(c, item, exercise.type, Math.random, { mode: exercise.mode, retryOf: exercise.id, p: exercise.p });
    rec.exercises.push(retry);
    rec.retries += 1;
    retryQueued = ex.publicView(retry);
  }
  // Out of hearts: drop remaining new material (reviews continue).
  let heartsOut = false;
  if (heartsBlocked(p)) {
    const before = rec.exercises.length;
    rec.exercises = rec.exercises.filter(e => rec.done[e.id] || !(e.mode === 'new' || e.mode === 'followup'));
    heartsOut = rec.exercises.length !== before;
  }
  learner.save();
  const errorType = results.find(r => !r.correct)?.errorType || null;
  return {
    correct, typo: !!first.typo, note: first.note, errorType,
    explanation: errorType ? EXPLANATIONS[errorType] : first.typo ? (first.typoNote || EXPLANATIONS.typo) : null,
    expected: exercise.key.display, reveal: exercise.reveal, results, xp,
    retry: retryQueued || null, heartsOut, removed: heartsOut ? rec.exercises.filter(e => !rec.done[e.id]).map(e => e.id) : undefined,
    game: game.summary(p, t),
  };
}

function completeSession(sessionId, { rating } = {}) {
  const rec = findSession(sessionId, 'session');
  const p = active();
  const t = now();
  let bonus = 0;
  if (!rec.completedAt) {
    rec.completedAt = t;
    bonus = Object.keys(rec.done).length ? game.recordSessionBonus(p, t) : 0;
  }
  const lc = learnerCourse(p, rec.courseId);
  const r = Number(rating);
  if (r >= 1 && r <= 5) {
    lc.ratings = (lc.ratings || []).filter(x => x.sessionId !== rec.id);
    lc.ratings.push({ sessionId: rec.id, value: r, at: t });
  }
  const atts = learner.load().attempts.filter(a => a.sessionId === rec.id);
  const first = atts.filter(a => !a.retry);
  rec.stats = { answered: Object.keys(rec.done).length, firstTryCorrect: first.filter(a => a.correct).length, firstTries: first.length,
    xp: (rec.xp || 0) + bonus, newItems: new Set(atts.filter(a => a.mode === 'new').map(a => a.itemId)).size,
    durationMs: t - rec.createdAt };
  learner.save();
  return { stats: rec.stats, bonus, accuracy: first.length ? first.filter(a => a.correct).length / first.length : null, game: game.summary(p, t) };
}

// ------------------------------------------------------------------------------ progress
function progress(courseId) {
  const p = active();
  const id = courseId || p.activeCourse;
  const c = courseOrThrow(id);
  const lc = learnerCourse(p, id);
  const t = now();
  const cand = session.candidates(c, lc, t);
  return {
    courseId: id, title: c.title, placement: lc.placement, goal: lc.goal, interests: lc.interests,
    mastery: reports.masteryMap(c, lc, t),
    due: cand.due.length, newAvailable: c.items.filter(i => !lc.items[i.id]?.fsrs).length,
    focus: reports.nextFocus(c, lc, profileAttempts(p, id).slice(-200), t),
    game: game.summary(p, t),
  };
}

function weeklyReport(courseId) {
  const p = active();
  const id = courseId || p.activeCourse;
  return reports.weekly(courseOrThrow(id), learnerCourse(p, id), profileAttempts(p, id));
}

function metrics(courseId) {
  const p = active();
  const id = courseId || p.activeCourse;
  const sessions = learner.load().sessions.filter(s => s.kind === 'session' && s.profileId === p.id && s.courseId === id);
  return reports.metrics(courseOrThrow(id), learnerCourse(p, id), profileAttempts(p, id), sessions, p.settings.targetSuccess);
}

function exportLearner() {
  return learner.load();
}

function importLearner(data) {
  if (!data || typeof data !== 'object' || !data.profiles) throw httpError(400, 'not a learner export');
  learner.replace(data);
  return listProfiles();
}

module.exports = {
  listProfiles, createProfile, switchProfile, me, updateSettings,
  enroll, switchCourse, courseDetail, startPlacement, answerPlacement, skipPlacement,
  createSession, answerSession, completeSession, progress, weeklyReport, metrics,
  exportLearner, importLearner, GOALS, TOPICS, MINUTES,
};
