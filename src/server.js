'use strict';
// HTTP API + static web UI. Every route is a thin wrapper over src/engine/service.js (learning)
// or src/engine/content.js (authoring). The web UI and the `tux` CLI both talk to this API.

const express = require('express');
const path = require('path');
const svc = require('./engine/service');
const content = require('./engine/content');
const imedict = require('./engine/imedict');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// The typing module is shared by the server and the browser: serve the same file to both.
app.get('/ime.js', (_req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'engine', 'ime.js')));

// Wrap handlers so thrown errors (with .status) become JSON responses.
const h = fn => (req, res) => {
  try {
    const out = fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    const status = e.status || (e instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(e);
    res.status(status).json({ error: e.message });
  }
};

app.get('/api/health', h(() => ({ ok: true, time: new Date().toISOString() })));

// ---- typing in other scripts
app.get('/api/ime/:lang', h(req => ({ candidates: imedict.candidates(req.params.lang, req.query.q) })));
app.post('/api/ime/convert', h(req => ({ text: imedict.convertPhrase(String(req.body.lang || ''), String(req.body.text || '')) })));

// ---- catalogue
app.get('/api/languages', h(() => content.load().catalogue));
app.get('/api/sources', h(() => content.load().sources));
app.get('/api/courses', h(() => content.listCourses()));
app.get('/api/courses/:id', h(req => svc.courseDetail(req.params.id)));

// ---- profiles & learner
app.get('/api/profiles', h(() => svc.listProfiles()));
app.post('/api/profiles', h(req => svc.createProfile(req.body.name)));
app.post('/api/profiles/:id/activate', h(req => svc.switchProfile(req.params.id)));
app.get('/api/me', h(() => svc.me()));
app.put('/api/me/settings', h(req => svc.updateSettings(req.body || {})));
app.post('/api/me/courses', h(req => svc.enroll(req.body || {})));
app.post('/api/me/courses/:id/activate', h(req => svc.switchCourse(req.params.id)));

// ---- placement
app.post('/api/placement', h(req => svc.startPlacement(req.body.courseId, req.body.caps)));
app.post('/api/placement/skip', h(req => svc.skipPlacement(req.body.courseId)));
app.post('/api/placement/:id/answer', h(req => svc.answerPlacement(req.params.id, req.body || {})));

// ---- daily sessions
app.post('/api/sessions', h(req => svc.createSession(req.body || {})));
app.post('/api/sessions/:id/answer', h(req => svc.answerSession(req.params.id, req.body || {})));
app.post('/api/sessions/:id/complete', h(req => svc.completeSession(req.params.id, req.body || {})));

// ---- progress & evaluation
app.get('/api/progress', h(req => svc.progress(req.query.courseId)));
app.get('/api/report/weekly', h(req => svc.weeklyReport(req.query.courseId)));
app.get('/api/metrics', h(req => svc.metrics(req.query.courseId)));

// ---- content authoring (CMS)
app.get('/api/content/pairs', h(() => Object.values(content.load().pairs).map(p => ({
  id: p.id, title: p.title, mode: p.mode, items: p.items.length, skills: p.skills.map(s => ({ id: s.id, name: s.name })),
  status: p.items.reduce((acc, i) => ({ ...acc, [i.reviewStatus]: (acc[i.reviewStatus] || 0) + 1 }), {}),
}))));
app.get('/api/content/pairs/:pair/items', h(req => {
  const pair = content.load().pairs[req.params.pair];
  if (!pair) throw content.httpError(404, 'pair not found');
  const { status, skill, q } = req.query;
  const limit = Math.min(Number(req.query.limit) || 50, 500), offset = Number(req.query.offset) || 0;
  const needle = (q || '').toLowerCase();
  const list = pair.items.filter(i => (!status || i.reviewStatus === status) && (!skill || i.skill === skill) &&
    (!needle || Object.values(i.text).some(t => t.toLowerCase().includes(needle))));
  return { total: list.length, items: list.slice(offset, offset + limit) };
}));
app.post('/api/content/pairs/:pair/items', h(req => content.upsertItems(req.params.pair, [].concat(req.body))));
app.put('/api/content/pairs/:pair/items/:id', h(req => content.updateItem(req.params.pair, req.params.id, req.body || {})));
app.delete('/api/content/pairs/:pair/items/:id', h((req, res) => { content.deleteItem(req.params.pair, req.params.id); res.status(204).end(); }));
app.post('/api/content/import', h(req => {
  const { pair, format = 'json', data } = req.body || {};
  if (!pair) throw content.httpError(400, 'pair is required (e.g. "cmn-eng")');
  return content.importData(pair, format, data);
}));
app.get('/api/content/export/:pair', h(req => content.exportPair(req.params.pair)));
app.get('/api/content/validate/:pair', h(req => content.validatePair(req.params.pair)));
app.post('/api/content/reload', h(() => { content.load(true); return { ok: true, pairs: Object.keys(content.load().pairs).length }; }));

// ---- learner data backup
app.get('/api/export', h(() => svc.exportLearner()));
app.post('/api/import', h(req => svc.importLearner(req.body)));

app.use('/api', (_req, res) => res.status(404).json({ error: 'unknown endpoint' }));

if (require.main === module) {
  app.listen(PORT, () => console.log(`language-study running at http://localhost:${PORT}`));
}

module.exports = app;
