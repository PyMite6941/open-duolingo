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
    goal: goal || ''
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

// ---------- Memory Palace ----------
app.get('/api/palace', (req, res) => {
  const { langId, due } = req.query;
  let list = store.palace;
  if (langId) list = list.filter(p => p.langId === langId);
  if (due === 'true') {
    const now = todayStr();
    list = list.filter(p => !p.nextReview || p.nextReview <= now);
  }
  list.sort((a, b) => (a.nextReview || '').localeCompare(b.nextReview || ''));
  res.json(list);
});

app.post('/api/palace', (req, res) => {
  const { palace, locus, langId, item, encoding, nextReview } = req.body;
  if (!palace || !item) return res.status(400).json({ error: 'palace and item required' });
  const entry = {
    id: uid(), palace, locus: locus || '', langId: langId || '', item,
    encoding: encoding || '', nextReview: nextReview || todayStr()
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
