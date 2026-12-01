'use strict';
// Content DB: content/languages.json, content/sources.json, content/pairs/<lang>-eng.json.
// A "pair" holds items in both languages; every pair yields two courses (learn either side).
// Course id format: "<learn>_from_<from>", e.g. "cmn_from_eng" and its reverse "eng_from_cmn".

const fs = require('fs');
const path = require('path');
const { writeJson } = require('./jsonfile');

const CONTENT_DIR = process.env.CONTENT_DIR || path.join(__dirname, '..', '..', 'content');
const PAIRS_DIR = path.join(CONTENT_DIR, 'pairs');
const REVIEW_STATUSES = ['draft', 'imported', 'reviewed', 'rejected'];

let cache = null;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function load(force = false) {
  if (cache && !force) return cache;
  const catalogue = readJson(path.join(CONTENT_DIR, 'languages.json'));
  const sources = readJson(path.join(CONTENT_DIR, 'sources.json')).sources;
  const pairs = {};
  if (fs.existsSync(PAIRS_DIR)) {
    for (const f of fs.readdirSync(PAIRS_DIR).filter(f => f.endsWith('.json'))) {
      const pair = readJson(path.join(PAIRS_DIR, f));
      pair.id = f.replace(/\.json$/, '');
      pair.itemById = new Map(pair.items.map(i => [i.id, i]));
      pairs[pair.id] = pair;
    }
  }
  const languages = new Map(catalogue.languages.map(l => [l.code, l]));
  cache = { catalogue, languages, sources, pairs };
  return cache;
}

function lang(code) {
  return load().languages.get(code);
}

function courseId(learn, from) {
  return `${learn}_from_${from}`;
}

function parseCourseId(id) {
  const m = /^([a-z][a-z0-9]{0,11})_from_([a-z]{3})$/.exec(id || ''); // spoken: ISO 639-3; code: python, rust, …
  return m ? { learn: m[1], from: m[2] } : null;
}

function pairFor(learn, from) {
  const { pairs } = load();
  return pairs[`${learn}-${from}`] || pairs[`${from}-${learn}`] || null;
}

// Items a learner can be taught: rejected items never appear.
function usableItems(pair, learn, from) {
  return pair.items.filter(i => i.reviewStatus !== 'rejected' && i.text?.[learn] && i.text?.[from]);
}

function getCourse(id) {
  const parsed = parseCourseId(id);
  if (!parsed) return null;
  const pair = pairFor(parsed.learn, parsed.from);
  if (!pair) return null;
  if (pair.mode === 'code' && parsed.learn !== pair.pair[0]) return null; // code courses run one way only
  const items = usableItems(pair, parsed.learn, parsed.from);
  const itemById = new Map(items.map(i => [i.id, i]));
  const skills = [...pair.skills].sort((a, b) => a.order - b.order);
  return {
    id, learn: parsed.learn, from: parsed.from, pairId: pair.id, mode: pair.mode,
    title: pair.mode === 'code' ? `${lang(parsed.learn)?.name} (explained in ${lang(parsed.from)?.name})` : `${lang(parsed.learn)?.name} for ${lang(parsed.from)?.name} speakers`,
    type: pair.mode === 'code' ? 'code' : 'spoken',
    learnLang: lang(parsed.learn), fromLang: lang(parsed.from),
    skills, lessons: pair.lessons, items, itemById,
    sources: load().sources.filter(s => pair.sources.includes(s.id) || items.some(i => i.source?.id === s.id)),
  };
}

function coverage(n) {
  return n >= 150 ? 'full' : n >= 40 ? 'partial' : n > 0 ? 'thin' : 'none';
}

function listCourses() {
  const { pairs } = load();
  const out = [];
  for (const pair of Object.values(pairs)) {
    const [a, b] = pair.pair;
    for (const [learn, from] of pair.mode === 'code' ? [[a, b]] : [[a, b], [b, a]]) {
      const items = usableItems(pair, learn, from);
      out.push({ type: pair.mode === 'code' ? 'code' : 'spoken',
        id: courseId(learn, from), learn, from, pairId: pair.id, mode: pair.mode,
        learnName: lang(learn)?.name, fromName: lang(from)?.name, regions: lang(learn === 'eng' ? from : learn)?.regions || [],
        items: items.length, skills: pair.skills.length, coverage: coverage(items.length),
        reviewed: items.filter(i => i.reviewStatus === 'reviewed').length,
        sources: pair.sources, generatedAt: pair.generatedAt,
      });
    }
  }
  return out.sort((x, y) => x.learnName.localeCompare(y.learnName) || x.fromName.localeCompare(y.fromName));
}

// ------------------------------------------------------------------------- authoring (CMS)
function savePair(pair) {
  const { id, itemById, ...data } = pair; // drop runtime-only fields
  writeJson(path.join(PAIRS_DIR, `${id}.json`), data, 1);
  pair.itemById = new Map(pair.items.map(i => [i.id, i]));
}

function ensurePair(pairId) {
  const { pairs } = load();
  if (pairs[pairId]) return pairs[pairId];
  const [a, b] = pairId.split('-');
  if (!lang(a) || !lang(b)) throw httpError(400, `unknown languages in pair ${pairId}`);
  const pair = {
    id: pairId, schemaVersion: 1, pair: [a, b], title: `${lang(a).name} ↔ ${lang(b).name}`, mode: 'authored',
    generatedAt: new Date().toISOString(), generator: 'cms', sources: ['user'], stats: {}, skills: [], lessons: [], items: [],
  };
  pairs[pairId] = pair;
  return pair;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function splitList(v) {
  if (Array.isArray(v)) return v.map(String).map(s => s.trim()).filter(Boolean);
  return String(v || '').split('|').map(s => s.trim()).filter(Boolean);
}

function validateItem(pair, raw) {
  const errors = [];
  const [a, b] = pair.pair;
  const text = raw.text || { [a]: raw[a], [b]: raw[b] };
  if (!text[a]) errors.push(`missing ${a} text`);
  if (!text[b]) errors.push(`missing ${b} text`);
  if (!raw.skill) errors.push('missing skill');
  if (!raw.license) errors.push('missing license (e.g. "CC BY 4.0" or "own work")');
  const difficulty = raw.difficulty === undefined || raw.difficulty === '' ? 0 : Number(raw.difficulty);
  if (Number.isNaN(difficulty) || difficulty < -4 || difficulty > 4) errors.push('difficulty must be a number between -4 and 4');
  if (raw.reviewStatus && !REVIEW_STATUSES.includes(raw.reviewStatus)) errors.push(`reviewStatus must be one of ${REVIEW_STATUSES.join(', ')}`);
  return { errors, text, difficulty };
}

function normaliseItem(pair, raw, existing) {
  const { errors, text, difficulty } = validateItem(pair, raw);
  if (errors.length) return { errors };
  const [a, b] = pair.pair;
  const accept = raw.accept || {
    [a]: [text[a], ...splitList(raw[`accept_${a}`])],
    [b]: [text[b], ...splitList(raw[`accept_${b}`])],
  };
  const translit = raw.translit && typeof raw.translit === 'object' ? raw.translit
    : raw.translit ? { [a]: String(raw.translit) } : undefined;
  const item = {
    id: String(raw.id || existing?.id || `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    kind: raw.kind === 'word' ? 'word' : 'sentence',
    text, accept,
    ...(translit ? { translit } : {}),
    tokens: raw.tokens || {},
    skill: String(raw.skill),
    topics: splitList(raw.topics),
    cefr: raw.cefr || 'A1', cefrEstimated: raw.cefrEstimated ?? true,
    difficulty,
    source: raw.source && typeof raw.source === 'object' ? raw.source
      : { id: 'user', refs: raw.source_url || raw.sourceUrl ? [{ url: raw.source_url || raw.sourceUrl }] : [] },
    license: String(raw.license),
    author: String(raw.author || existing?.author || 'unknown'),
    reviewStatus: raw.reviewStatus || 'draft',
    version: (existing?.version || 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  return { item };
}

function ensureSkill(pair, skillId) {
  if (pair.skills.some(s => s.id === skillId)) return;
  pair.skills.push({ id: skillId, name: skillId.replace(/[-_]/g, ' ').replace(/^\w/, c => c.toUpperCase()),
    order: pair.skills.length, cefr: 'A1', cefrEstimated: true, topics: [], description: 'Added through the content tools.' });
}

function addToLesson(pair, item) {
  const skillLessons = pair.lessons.filter(l => l.skill === item.skill).sort((x, y) => x.order - y.order);
  let lesson = skillLessons[skillLessons.length - 1];
  if (!lesson || lesson.items.length >= 10) {
    const skill = pair.skills.find(s => s.id === item.skill);
    lesson = { id: `${item.skill}-${skillLessons.length + 1}`, skill: item.skill, title: `${skill.name} ${skillLessons.length + 1}`,
      order: skillLessons.length + 1, items: [] };
    pair.lessons.push(lesson);
  }
  if (!lesson.items.includes(item.id)) lesson.items.push(item.id);
}

function upsertItems(pairId, rawItems) {
  const pair = ensurePair(pairId);
  const results = { created: 0, updated: 0, errors: [] };
  rawItems.forEach((raw, idx) => {
    const existing = raw.id ? pair.items.find(i => i.id === String(raw.id)) : null;
    const { item, errors } = normaliseItem(pair, raw, existing);
    if (errors) return results.errors.push({ row: idx + 1, id: raw.id, errors });
    ensureSkill(pair, item.skill);
    if (existing) {
      Object.assign(existing, item);
      results.updated++;
    } else {
      pair.items.push(item);
      results.created++;
    }
    addToLesson(pair, item);
  });
  if (!pair.sources.includes('user') && results.created + results.updated) pair.sources.push('user');
  pair.stats = { ...pair.stats, items: pair.items.length, skills: pair.skills.length };
  if (results.created + results.updated) savePair(pair);
  return results;
}

function updateItem(pairId, itemId, patch) {
  const pair = load().pairs[pairId];
  const existing = pair?.items.find(i => i.id === itemId);
  if (!existing) throw httpError(404, 'item not found');
  const merged = { ...existing, ...patch, id: itemId };
  const { item, errors } = normaliseItem(pair, merged, existing);
  if (errors) throw httpError(400, errors.join('; '));
  // Keep import provenance unless the patch replaces it.
  Object.assign(existing, item, { source: patch.source || existing.source });
  ensureSkill(pair, existing.skill);
  savePair(pair);
  return existing;
}

function deleteItem(pairId, itemId) {
  const pair = load().pairs[pairId];
  if (!pair) throw httpError(404, 'pair not found');
  const before = pair.items.length;
  pair.items = pair.items.filter(i => i.id !== itemId);
  pair.lessons.forEach(l => { l.items = l.items.filter(id => id !== itemId); });
  if (pair.items.length === before) throw httpError(404, 'item not found');
  savePair(pair);
}

// Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f !== '')) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

function importData(pairId, format, data) {
  let rows;
  if (format === 'csv') rows = parseCsv(String(data));
  else {
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    rows = Array.isArray(parsed) ? parsed : parsed.items;
  }
  if (!Array.isArray(rows)) throw httpError(400, 'expected an array of items (or {items: [...]})');
  return upsertItems(pairId, rows);
}

function exportPair(pairId) {
  const pair = load().pairs[pairId];
  if (!pair) throw httpError(404, 'pair not found');
  const { itemById, ...data } = pair;
  return data;
}

function validatePair(pairId) {
  const pair = load().pairs[pairId];
  if (!pair) throw httpError(404, 'pair not found');
  const problems = [];
  const skillIds = new Set(pair.skills.map(s => s.id));
  const seen = new Set();
  for (const it of pair.items) {
    if (seen.has(it.id)) problems.push({ id: it.id, problem: 'duplicate id' });
    seen.add(it.id);
    const { errors } = validateItem(pair, it);
    errors.forEach(e => problems.push({ id: it.id, problem: e }));
    if (!skillIds.has(it.skill)) problems.push({ id: it.id, problem: `unknown skill ${it.skill}` });
    if (!it.source?.id) problems.push({ id: it.id, problem: 'missing source' });
  }
  return { pair: pairId, items: pair.items.length, problems };
}

module.exports = {
  load, lang, getCourse, listCourses, courseId, parseCourseId, coverage,
  upsertItems, updateItem, deleteItem, importData, exportPair, validatePair, parseCsv, httpError, REVIEW_STATUSES,
};
