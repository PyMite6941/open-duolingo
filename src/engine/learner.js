'use strict';
// Learner DB: data/learner.json (gitignored). Profiles, per-course learner models, attempts,
// sessions. Versioned with forward-only migrations.

const fs = require('fs');
const path = require('path');
const { writeJson } = require('./jsonfile');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'learner.json');
const SCHEMA_VERSION = 1;

const MIGRATIONS = {
  // 0 -> 1: initial schema. Future: 1 -> 2 etc. Each receives the db and mutates it in place.
  1: db => {
    db.profiles = db.profiles || {};
    db.attempts = db.attempts || [];
    db.sessions = db.sessions || [];
    db.activeProfile = db.activeProfile || null;
  },
};

function migrate(db) {
  let v = db.schemaVersion || 0;
  while (v < SCHEMA_VERSION) {
    v += 1;
    MIGRATIONS[v](db);
    db.schemaVersion = v;
  }
  return db;
}

let db = null;

function load(force = false) {
  if (db && !force) return db;
  db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  migrate(db);
  return db;
}

function save() {
  writeJson(FILE, db);
}

function replace(newDb) {
  db = migrate(newDb);
  save();
}

const DEFAULT_SETTINGS = {
  input: {},              // typing method per language, e.g. { rus: 'phonetic', kor: 'layout' }; 'off' = system keyboard
  dailyMinutes: 10,
  targetSuccess: 0.82,
  hearts: false,          // opt-in; off by default
  showTranslit: true,
  tts: true,
  retention: 0.9,         // FSRS requested retention
};

function newProfile(name) {
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  return {
    id, name: name || 'Learner', createdAt: Date.now(),
    settings: { ...DEFAULT_SETTINGS },
    activeCourse: null,
    courses: {},
    game: {
      xp: 0,
      days: {},                                       // 'YYYY-MM-DD' -> { xp, ms, attempts }
      streak: { current: 0, best: 0, lastDay: null, freezes: 0, frozenDays: [] },
      league: { tier: 0, weekStart: null, weekXp: 0, history: [] },
      hearts: { current: 5, max: 5, lastRefill: Date.now() },
    },
  };
}

function newLearnerCourse(courseId, { goal = 'conversation', interests = [] } = {}) {
  return {
    courseId, goal, interests, startedAt: Date.now(),
    placement: { done: false, theta: -1.5 },
    calibration: 0,
    skills: {},
    items: {},
    ratings: [],
  };
}

function profile(id) {
  const d = load();
  const p = d.profiles[id || d.activeProfile];
  return p || null;
}

function ensureProfile() {
  const d = load();
  if (!d.activeProfile || !d.profiles[d.activeProfile]) {
    const p = newProfile('Learner');
    d.profiles[p.id] = p;
    d.activeProfile = p.id;
    save();
  }
  return d.profiles[d.activeProfile];
}

module.exports = { load, save, replace, profile, ensureProfile, newProfile, newLearnerCourse, DEFAULT_SETTINGS, FILE, SCHEMA_VERSION };
