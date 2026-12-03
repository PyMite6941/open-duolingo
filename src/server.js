const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

let store = {
  languages: [],
  cards: [],
  palace: [],
  log: [],
  settings: { primary: '', minutesPerDay: 60, srsIntervalBase: 1 }
};

function loadStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    }
  } catch (e) {
    console.error('Failed to load store, starting fresh:', e.message);
  }
  store.languages = store.languages || [];
  store.cards = store.cards || [];
  store.palace = store.palace || [];
  store.log = store.log || [];
  store.settings = store.settings || { primary: '', minutesPerDay: 60, srsIntervalBase: 1 };
}

function saveStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2));
}

const uid = () => crypto.randomUUID();
const todayStr = () => new Date().toISOString().slice(0, 10);

// ---------- Languages ----------
app.get('/api/languages', (_req, res) => res.json(store.languages));

app.post('/api/languages', (req, res) => {
  const { name, level, mode, minutesPerDay, goal } = req.body;
  if (!name || !mode) return res.status(400).json({ error: 'name and mode required' });
  const lang = {
    id: uid(),
    name,
    level: level || '',
    mode: mode === 'maintenance' ? 'maintenance' : 'primary',
    minutesPerDay: parseInt(minutesPerDay, 10) || (mode === 'primary' ? 45 : 15),
    goal: goal || '',
    fluency: 0,              // 0-100, set via fluency test
    goalReached: false,      // true once fluency test passes threshold
    maintenanceResources: {  // videos, audio, writing, speaking to keep it maintained
      videos: [],
      audio: [],
      writing: [],
      speaking: []
    }
  };
  store.languages.push(lang);
  saveStore();
  res.status(201).json(lang);
});

app.put('/api/languages/:id', (req, res) => {
  const idx = store.languages.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  store.languages[idx] = { ...store.languages[idx], ...req.body, id: req.params.id };
  saveStore();
  res.json(store.languages[idx]);
});

// Fluency test: record a score (0-100). If >= 80, mark goal reached and move to maintenance.
app.post('/api/languages/:id/fluency-test', (req, res) => {
  const idx = store.languages.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  const { score } = req.body;
  if (score === undefined || score < 0 || score > 100) {
    return res.status(400).json({ error: 'score must be 0-100' });
  }
  const lang = store.languages[idx];
  lang.fluency = score;
  if (score >= 80 && !lang.goalReached) {
    lang.goalReached = true;
    lang.mode = 'maintenance';
    lang.minutesPerDay = 15;
  }
  saveStore();
  res.json({ fluency: lang.fluency, goalReached: lang.goalReached, mode: lang.mode });
});

// ---------- Maintenance resources (videos, audio, writing, speaking) ----------
app.get('/api/languages/:id/resources', (_req, res) => {
  const idx = store.languages.findIndex(x => x.id === _req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  res.json(store.languages[idx].maintenanceResources);
});

app.post('/api/languages/:id/resources', (req, res) => {
  const idx = store.languages.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  const { category, title, url, notes } = req.body;
  const valid = ['videos', 'audio', 'writing', 'speaking'];
  if (!category || !valid.includes(category)) {
    return res.status(400).json({ error: 'category must be videos/audio/writing/speaking' });
  }
  if (!title) return res.status(400).json({ error: 'title required' });
  const resource = { id: uid(), title, url: url || '', notes: notes || '' };
  store.languages[idx].maintenanceResources[category].push(resource);
  saveStore();
  res.status(201).json(resource);
});

app.delete('/api/languages/:id/resources/:category/:resourceId', (req, res) => {
  const idx = store.languages.findIndex(x => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  const { category, resourceId } = req.params;
  const valid = ['videos', 'audio', 'writing', 'speaking'];
  if (!valid.includes(category)) {
    return res.status(400).json({ error: 'invalid category' });
  }
  store.languages[idx].maintenanceResources[category] =
    store.languages[idx].maintenanceResources[category].filter(r => r.id !== resourceId);
  saveStore();
  res.json({ ok: true });
});

app.delete('/api/languages/:id', (req, res) => {
  store.languages = store.languages.filter(x => x.id !== req.params.id);
  store.cards = store.cards.filter(c => c.langId !== req.params.id);
  store.palace = store.palace.filter(p => p.langId !== req.params.id);
  store.log = store.log.filter(e => e.langId !== req.params.id);
  saveStore();
  res.json({ ok: true });
});

// ---------- SRS Cards ----------
app.get('/api/cards', (req, res) => {
  const { langId, type, status } = req.query;
  let list = store.cards;
  if (langId) list = list.filter(c => c.langId === langId);
  if (type) list = list.filter(c => c.type === type);
  const now = todayStr();
  if (status === 'due') list = list.filter(c => c.nextReview <= now);
  else if (status === 'upcoming') list = list.filter(c => c.nextReview > now);
  list.sort((a, b) => (a.nextReview || '').localeCompare(b.nextReview || ''));
  res.json(list);
});

app.post('/api/cards', (req, res) => {
  const { langId, type, front, back, sentence, audio, source, tags, palaceHook } = req.body;
  if (!langId || !type || !front || !back) return res.status(400).json({ error: 'langId, type, front, back required' });
  const card = {
    id: uid(),
    langId, type, front, back,
    sentence: sentence || '', audio: audio || '', source: source || '',
    tags: tags || '', palaceHook: palaceHook || '',
    nextReview: todayStr(), interval: 1, ease: 2.5
  };
  store.cards.push(card);
  saveStore();
  res.status(201).json(card);
});

app.put('/api/cards/:id', (req, res) => {
  const idx = store.cards.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  store.cards[idx] = { ...store.cards[idx], ...req.body, id: req.params.id };
  saveStore();
  res.json(store.cards[idx]);
});

app.delete('/api/cards/:id', (req, res) => {
  store.cards = store.cards.filter(c => c.id !== req.params.id);
  saveStore();
  res.json({ ok: true });
});

// ---------- Memory palace ----------
// The web UI loads, adds, edits and deletes palace items; without these routes
// GET /api/palace 404'd and the whole dashboard failed to load.
app.get('/api/palace', (req, res) => {
  const { langId } = req.query;
  let list = store.palace;
  if (langId) list = list.filter(p => p.langId === langId);
  list.sort((a, b) => (a.nextReview || '').localeCompare(b.nextReview || ''));
  res.json(list);
});

app.post('/api/palace', (req, res) => {
  const { palace, locus, langId, item, encoding, nextReview } = req.body;
  if (!palace || !item) return res.status(400).json({ error: 'palace and item required' });
  const entry = {
    id: uid(),
    palace, item,
    locus: locus || '', langId: langId || '', encoding: encoding || '',
    nextReview: nextReview || todayStr()
  };
  store.palace.push(entry);
  saveStore();
  res.status(201).json(entry);
});

app.put('/api/palace/:id', (req, res) => {
  const idx = store.palace.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  store.palace[idx] = { ...store.palace[idx], ...req.body, id: req.params.id };
  saveStore();
  res.json(store.palace[idx]);
});

app.delete('/api/palace/:id', (req, res) => {
  store.palace = store.palace.filter(p => p.id !== req.params.id);
  saveStore();
  res.json({ ok: true });
});

// ---------- Study Log ----------
app.get('/api/log', (req, res) => {
  const { date, langId } = req.query;
  let list = store.log;
  if (date) list = list.filter(e => e.date === date);
  if (langId) list = list.filter(e => e.langId === langId);
  list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  res.json(list);
});

app.post('/api/log', (req, res) => {
  const { date, langId, type, minutes, energy, notes } = req.body;
  if (!langId || !type || !minutes) return res.status(400).json({ error: 'langId, type, minutes required' });
  const entry = {
    id: uid(), date: date || todayStr(), langId, type,
    minutes: parseInt(minutes, 10) || 0,
    energy: parseInt(energy, 10) || 3,
    notes: notes || ''
  };
  store.log.push(entry);
  saveStore();
  res.status(201).json(entry);
});

app.delete('/api/log/:id', (req, res) => {
  store.log = store.log.filter(e => e.id !== req.params.id);
  saveStore();
  res.json({ ok: true });
});

// ---------- Settings ----------
app.get('/api/settings', (_req, res) => res.json(store.settings));

app.put('/api/settings', (req, res) => {
  store.settings = { ...store.settings, ...req.body };
  saveStore();
  res.json(store.settings);
});

// ---------- Export / Import ----------
app.get('/api/export', (_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="llos-export.json"');
  res.send(JSON.stringify(store, null, 2));
});

app.post('/api/import', (req, res) => {
  try {
    store = req.body;
    saveStore();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: 'invalid json' });
  }
});

app.post('/api/clear', (_req, res) => {
  store = { languages: [], cards: [], palace: [], log: [], settings: { primary: '', minutesPerDay: 60, srsIntervalBase: 1 } };
  saveStore();
  res.json({ ok: true });
});

// ---------- Health ----------
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

loadStore();
app.listen(PORT, () => {
  console.log(`Multi-Language Learning OS server running on http://localhost:${PORT}`);
  console.log(`Data store: ${STORE_FILE}`);
});
