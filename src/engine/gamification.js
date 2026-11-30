'use strict';
// XP, levels, daily goal, streaks + streak freezes, weekly leagues and opt-in hearts.
// Non-punitive by design: hearts are off unless enabled, leagues never demote, and running out of
// hearts only pauses *new* material — review practice is always available.

const DAY = 86400000;
const LEAGUES = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond'];
const PROMOTE_AT = [150, 300, 500, 750]; // weekly XP to move up from tier i
const HEART_REFILL_MS = 4 * 3600000;
const FREEZE_EVERY = 7;   // earn a freeze every 7 streak days
const MAX_FREEZES = 2;

const dayKey = t => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayIndex = key => Math.round(new Date(`${key}T12:00:00`).getTime() / DAY);
const weekStart = t => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return dayKey(d.getTime());
};

// Level n needs 50·n·(n+1) total XP: 100, 300, 600, 1000 ...
const levelFor = xp => Math.floor((Math.sqrt(1 + (8 * xp) / 100) - 1) / 2) + 1;
const xpForLevel = n => 50 * (n - 1) * n;
const dailyGoalXp = minutes => Math.max(30, Math.round(minutes * 10));

function xpForAnswer({ correct, retry, p }) {
  if (!correct) return 0;
  if (retry) return 5;
  return p !== undefined && p < 0.6 ? 15 : 10; // bonus for beating the odds
}

function rollWeek(game, now) {
  const ws = weekStart(now);
  if (game.league.weekStart === ws) return;
  if (game.league.weekStart) {
    const { tier, weekXp } = game.league;
    const promoted = tier < LEAGUES.length - 1 && weekXp >= PROMOTE_AT[tier];
    game.league.history.push({ week: game.league.weekStart, tier: LEAGUES[tier], xp: weekXp, promoted });
    if (promoted) game.league.tier += 1;
  }
  game.league.weekStart = ws;
  game.league.weekXp = 0;
}

function refillHearts(game, now) {
  const h = game.hearts;
  if (h.current >= h.max) { h.lastRefill = now; return; }
  const gained = Math.floor((now - h.lastRefill) / HEART_REFILL_MS);
  if (gained > 0) {
    h.current = Math.min(h.max, h.current + gained);
    h.lastRefill += gained * HEART_REFILL_MS;
  }
}

// Called whenever the learner does any practice. Updates streak with freeze protection.
function touchStreak(game, now) {
  const today = dayKey(now);
  const s = game.streak;
  if (s.lastDay === today) return;
  if (!s.lastDay) s.current = 1;
  else {
    const gap = dayIndex(today) - dayIndex(s.lastDay);
    const missed = gap - 1;
    if (missed <= 0) s.current += 1;
    else if (missed <= s.freezes) {
      s.freezes -= missed;
      for (let i = 1; i <= missed; i++) s.frozenDays.push(dayKey(now - i * DAY));
      s.current += 1;
    } else s.current = 1;
  }
  s.lastDay = today;
  s.best = Math.max(s.best, s.current);
  if (s.current % FREEZE_EVERY === 0 && s.freezes < MAX_FREEZES) s.freezes += 1;
}

function recordAnswer(profile, { correct, retry, p, ms }, now) {
  const game = profile.game;
  rollWeek(game, now);
  touchStreak(game, now);
  const xp = xpForAnswer({ correct, retry, p });
  const day = (game.days[dayKey(now)] ||= { xp: 0, ms: 0, attempts: 0, correct: 0 });
  day.xp += xp;
  day.ms += Math.min(ms || 0, 120000); // cap idle time per answer at 2 min
  day.attempts += 1;
  if (correct) day.correct += 1;
  game.xp += xp;
  game.league.weekXp += xp;
  if (profile.settings.hearts && !correct && !retry) {
    refillHearts(game, now);
    game.hearts.current = Math.max(0, game.hearts.current - 1);
  }
  return xp;
}

function recordSessionBonus(profile, now) {
  const game = profile.game;
  rollWeek(game, now);
  const bonus = 10;
  const day = (game.days[dayKey(now)] ||= { xp: 0, ms: 0, attempts: 0, correct: 0 });
  day.xp += bonus;
  game.xp += bonus;
  game.league.weekXp += bonus;
  return bonus;
}

function summary(profile, now = Date.now()) {
  const game = profile.game;
  rollWeek(game, now);
  refillHearts(game, now);
  const today = game.days[dayKey(now)] || { xp: 0, ms: 0, attempts: 0, correct: 0 };
  const level = levelFor(game.xp);
  const s = game.streak;
  const alive = s.lastDay && dayIndex(dayKey(now)) - dayIndex(s.lastDay) <= 1 + s.freezes;
  return {
    xp: game.xp, level, levelFloor: xpForLevel(level), levelCeil: xpForLevel(level + 1),
    today: { ...today, goalXp: dailyGoalXp(profile.settings.dailyMinutes), minutes: Math.round(today.ms / 60000) },
    streak: { current: alive ? s.current : 0, best: s.best, freezes: s.freezes, practicedToday: s.lastDay === dayKey(now) },
    league: { name: LEAGUES[game.league.tier], tier: game.league.tier, weekXp: game.league.weekXp,
      promoteAt: PROMOTE_AT[game.league.tier] ?? null, next: LEAGUES[game.league.tier + 1] ?? null },
    hearts: profile.settings.hearts ? { current: game.hearts.current, max: game.hearts.max,
      nextRefillMs: game.hearts.current < game.hearts.max ? HEART_REFILL_MS - (now - game.hearts.lastRefill) : null } : null,
  };
}

module.exports = { recordAnswer, recordSessionBonus, summary, levelFor, xpForLevel, dailyGoalXp, dayKey, weekStart, touchStreak, rollWeek, LEAGUES, PROMOTE_AT };
