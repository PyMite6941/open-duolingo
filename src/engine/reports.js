'use strict';
// Mastery map, weekly report and evaluation metrics — everything derived from the attempt log
// and the learner model, so personalisation can be measured rather than asserted.

const fsrs = require('./fsrs');
const { uncertainty } = require('./model');
const { skillMastery } = require('./session');
const { EXPLANATIONS } = require('./answers');

const DAY = fsrs.DAY;
const pct = (a, b) => (b ? +(a / b).toFixed(3) : null);

function masteryMap(course, lc, now = Date.now()) {
  return course.skills.map(s => {
    const items = course.items.filter(i => i.skill === s.id);
    const states = items.map(i => lc.items[i.id]).filter(st => st?.fsrs);
    const mastery = skillMastery(course, lc, s.id, now);
    const sk = lc.skills[s.id] || { theta: lc.placement?.theta ?? 0, n: 0 };
    return {
      id: s.id, name: s.name, order: s.order, cefr: s.cefr, topics: s.topics,
      total: items.length, seen: states.length,
      due: states.filter(st => st.fsrs.due <= now).length,
      mastery: +mastery.toFixed(3),
      theta: +sk.theta.toFixed(3), uncertainty: uncertainty(sk.n), attempts: sk.n,
      status: !states.length ? 'new' : mastery >= 0.8 ? 'strong' : 'learning',
      masteredAt: sk.masteredAt || null,
    };
  });
}

function nextFocus(course, lc, attempts, now) {
  const map = masteryMap(course, lc, now);
  const errorCounts = {};
  for (const a of attempts) if (!a.correct && a.errorType) errorCounts[a.errorType] = (errorCounts[a.errorType] || 0) + 1;
  const topError = Object.entries(errorCounts).sort((a, b) => b[1] - a[1])[0];
  const learning = map.filter(s => s.status === 'learning').sort((a, b) => a.mastery - b.mastery);
  const frontier = map.find(s => s.status === 'new');
  const parts = [];
  if (learning[0]) parts.push(`Strengthen “${learning[0].name}” (${Math.round(learning[0].mastery * 100)}% recall).`);
  if (frontier) parts.push(`Next new skill: “${frontier.name}”.`);
  if (topError) parts.push(`Most common mistake: ${topError[0].replace('_', ' ')} — ${EXPLANATIONS[topError[0]] || ''}`);
  return { text: parts.join(' ') || 'Keep up the daily reviews.', weakSkills: learning.slice(0, 3).map(s => s.id), topError: topError?.[0] || null };
}

function weekly(course, lc, attempts, now = Date.now()) {
  const since = now - 7 * DAY;
  const week = attempts.filter(a => a.at >= since && a.mode !== 'placement');
  const firstTries = week.filter(a => !a.retry);
  const reviews = firstTries.filter(a => a.elapsedDays !== null && a.elapsedDays >= 1);
  const days = new Set(week.map(a => new Date(a.at).toDateString()));
  const newItems = new Set(week.filter(a => a.mode === 'new').map(a => a.itemId));
  const minutes = Math.round(week.reduce((s, a) => s + Math.min(a.ms || 0, 120000), 0) / 60000);
  return {
    from: since, to: now,
    minutes, activeDays: days.size, attempts: week.length,
    successRate: pct(firstTries.filter(a => a.correct).length, firstTries.length),
    retention: pct(reviews.filter(a => a.correct).length, reviews.length),
    newItems: newItems.size,
    mastery: masteryMap(course, lc, now),
    focus: nextFocus(course, lc, week, now),
  };
}

function metrics(course, lc, attempts, sessions, target, now = Date.now()) {
  const learning = attempts.filter(a => a.mode !== 'placement' && !a.retry);
  const last50 = learning.slice(-50);
  const bucket = (lo, hi) => {
    const r = learning.filter(a => a.elapsedDays !== null && a.elapsedDays >= lo && a.elapsedDays < hi);
    return { n: r.length, rate: pct(r.filter(a => a.correct).length, r.length) };
  };
  const meanP = learning.length ? learning.reduce((s, a) => s + (a.p ?? 0), 0) / learning.length : null;
  const mapped = masteryMap(course, lc, now).filter(s => s.masteredAt);
  const firstAttemptBySkill = {};
  for (const a of learning) if (!(a.skill in firstAttemptBySkill)) firstAttemptBySkill[a.skill] = a.at;
  const ttm = mapped.map(s => ({ skill: s.id, days: +((s.masteredAt - (firstAttemptBySkill[s.id] ?? s.masteredAt)) / DAY).toFixed(2) }));
  const started = sessions.length, completed = sessions.filter(s => s.completedAt).length;
  const activeDays14 = new Set(learning.filter(a => a.at >= now - 14 * DAY).map(a => new Date(a.at).toDateString())).size;
  const ratings = lc.ratings || [];
  return {
    successRate: { overall: pct(learning.filter(a => a.correct).length, learning.length),
      last50: pct(last50.filter(a => a.correct).length, last50.length), target, n: learning.length },
    calibration: { meanPredicted: meanP === null ? null : +meanP.toFixed(3), drift: +(lc.calibration || 0).toFixed(3) },
    retention: { '1-3d': bucket(1, 4), '4-14d': bucket(4, 15), '15d+': bucket(15, 1e9) },
    timeToMastery: ttm,
    engagement: { sessionsStarted: started, sessionsCompleted: completed, completionRate: pct(completed, started), activeDays14 },
    rating: { n: ratings.length, average: ratings.length ? +(ratings.reduce((s, r) => s + r.value, 0) / ratings.length).toFixed(2) : null },
  };
}

module.exports = { masteryMap, weekly, metrics, nextFocus };
