const API = '/api';
let state = { languages: [], cards: [], palace: [], log: [], settings: {} };
let currentLang = '';
let editIds = { lang: null, card: null, palace: null };

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const res = await fetch(API + path, { ...opts, headers });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(txt || res.statusText);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function loadAll() {
  try {
    const [languages, cards, palace, log, settings] = await Promise.all([
      api('/languages'), api('/cards'), api('/palace'), api('/log'), api('/settings')
    ]);
    state = { languages, cards, palace, log, settings };
  } catch (e) {
    document.getElementById('api-status').textContent = 'API error: ' + e.message;
    document.getElementById('api-status').className = 'api-status err';
    return;
  }
  document.getElementById('api-status').textContent = 'Connected';
  document.getElementById('api-status').className = 'api-status ok';
  renderDashboard();
  renderLanguages();
  renderSRS();
  renderPalace();
  renderLog();
  renderWeekly();
  renderPlan();
  renderSettings();
}

function todayStr() { return new Date().toISOString().slice(0, 10); }
function langOptions(excludeId) {
  return state.languages.map(l => `<option value="${l.id}" ${excludeId === l.id ? 'disabled' : ''}>${l.name} (${l.level}) - ${l.mode}</option>`).join('');
}
function modeChip(m) { return m === 'primary' ? '<span class="chip primary">PRIMARY</span>' : '<span class="chip maint">MAINTENANCE</span>'; }

// ---------- Dashboard ----------
async function renderDashboard() {
  document.getElementById('today-date').textContent = todayStr();
  const total = state.languages.reduce((s, l) => s + l.minutesPerDay, 0);
  const now = todayStr();
  const due = state.cards.filter(c => c.nextReview <= now).length;
  const palaceDue = state.palace.filter(p => !p.nextReview || p.nextReview <= now).length;
  document.getElementById('dashboard-stats').innerHTML = `
    <div class="stat"><div class="v">${state.languages.length}</div><div class="l">Languages</div></div>
    <div class="stat"><div class="v">${due}</div><div class="l">SRS cards due</div></div>
    <div class="stat"><div class="v">${palaceDue}</div><div class="l">Palace reviews</div></div>
    <div class="stat"><div class="v">${total}</div><div class="l">Target min/day</div></div>
  `;

  const picker = document.getElementById('lang-picker');
  picker.innerHTML = state.languages.map(l => {
    const isPrim = l.mode === 'primary';
    return `<button onclick="setCurrentLang('${l.id}')" class="${currentLang === l.id ? 'active' : ''}" style="flex:1">${l.name} <span class="chip ${isPrim ? 'primary' : 'maint'}">${isPrim ? 'P' : 'M'}</span> ${l.level}</button>`;
  }).join('') || '<p class="muted">No languages yet. Add one in Languages.</p>';

  const tmpl = document.getElementById('daily-template');
  const primary = state.languages.find(l => l.mode === 'primary');
  const maint = state.languages.filter(l => l.mode === 'maintenance');
  let blocks = '';
  if (primary) {
    blocks += `<div class="timeblock" style="flex:1 1 200px"><div class="lbl">Primary: ${primary.name}</div><div class="val">${Math.round(primary.minutesPerDay * 0.7)}-${Math.round(primary.minutesPerDay * 0.8)} min &bull; SRS &rarr; input &rarr; output</div></div>`;
  }
  maint.forEach(l => {
    blocks += `<div class="timeblock" style="flex:1 1 200px"><div class="lbl">Maintenance: ${l.name}</div><div class="val">${l.minutesPerDay} min &bull; SRS + input</div></div>`;
  });
  blocks += `<div class="timeblock" style="flex:1 1 200px"><div class="lbl">Palace drill (optional)</div><div class="val">10 min &bull; discrete items only</div></div>`;
  tmpl.innerHTML = blocks || '<p class="muted">Set up languages to see your daily template.</p>';

  document.getElementById('lf-date').value = todayStr();
  if (currentLang) document.getElementById('lf-lang').value = currentLang;
  renderTodayEntries();
}

function setCurrentLang(id) {
  currentLang = id;
  document.getElementById('lf-lang').value = id;
  renderDashboard();
}

async function renderTodayEntries() {
  const d = todayStr();
  const entries = state.log.filter(e => e.date === d);
  const el = document.getElementById('today-entries');
  if (!entries.length) { el.innerHTML = '<p class="muted">No entries logged today.</p>'; return; }
  el.innerHTML = entries.map(e => {
    const lang = state.languages.find(l => l.id === e.langId);
    return `<div class="item"><div><div style="font-weight:600">${e.type}</div><div class="meta">${lang ? lang.name : ''} &bull; ${e.minutes} min &bull; energy ${e.energy}</div></div><button class="small danger" onclick="deleteLogEntry('${e.id}')">Del</button></div>`;
  }).join('');
}

async function addLogEntry() {
  const langId = document.getElementById('lf-lang').value;
  if (!langId) return alert('Pick a language first');
  const entry = {
    date: document.getElementById('lf-date').value,
    langId,
    type: document.getElementById('lf-type').value,
    minutes: parseInt(document.getElementById('lf-minutes').value) || 0,
    energy: parseInt(document.getElementById('lf-energy').value) || 3,
    notes: ''
  };
  await api('/log', { method: 'POST', body: JSON.stringify(entry) });
  await loadAll();
}

async function deleteLogEntry(id) {
  await api(`/log/${id}`, { method: 'DELETE' });
  await loadAll();
}

// ---------- Languages ----------
async function renderLanguages() {
  const el = document.getElementById('lang-list');
  el.innerHTML = state.languages.map(l => {
    const isPrim = l.mode === 'primary';
    return `<div class="item"><div><div style="font-weight:600">${l.name}</div><div class="meta">Level ${l.level} &bull; Mode ${l.mode} &bull; ${l.minutesPerDay} min/day &bull; ${l.goal || '-'}</div>${modeChip(l.mode)}</div><div><button class="small secondary" onclick="editLang('${l.id}')">Edit</button> <button class="small danger" onclick="deleteLang('${l.id}')">Del</button></div></div>`;
  }).join('') || '<p class="muted">No languages yet.</p>';
  const sels = [document.getElementById('set-primary'), document.getElementById('cm-lang'), document.getElementById('pm-lang')];
  sels.forEach(s => { if (!s) return; s.innerHTML = state.languages.map(l => `<option value="${l.id}" ${l.mode === 'primary' ? 'selected' : ''}>${l.name} (${l.level})</option>`).join(''); });
}

function openLangModal(id) {
  editIds.lang = id;
  const m = document.getElementById('lang-modal');
  m.classList.remove('hidden');
  if (id) {
    const l = state.languages.find(x => x.id === id);
    document.getElementById('lm-name').value = l.name;
    document.getElementById('lm-level').value = l.level;
    document.getElementById('lm-mode').value = l.mode;
    document.getElementById('lm-minutes').value = l.minutesPerDay;
    document.getElementById('lm-goal').value = l.goal || '';
  } else {
    ['lm-name', 'lm-level', 'lm-minutes', 'lm-goal'].forEach(x => document.getElementById(x).value = '');
    document.getElementById('lm-mode').value = 'primary';
  }
}
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

async function saveLang() {
  const data = {
    name: document.getElementById('lm-name').value,
    level: document.getElementById('lm-level').value,
    mode: document.getElementById('lm-mode').value,
    minutesPerDay: parseInt(document.getElementById('lm-minutes').value) || 15,
    goal: document.getElementById('lm-goal').value
  };
  if (!data.name) return alert('Name required');
  if (editIds.lang) {
    await api(`/languages/${editIds.lang}`, { method: 'PUT', body: JSON.stringify(data) });
  } else {
    await api('/languages', { method: 'POST', body: JSON.stringify(data) });
  }
  closeModal('lang-modal');
  await loadAll();
}
function editLang(id) { openLangModal(id); }
async function deleteLang(id) {
  if (!confirm('Delete language and its cards/log entries?')) return;
  await api(`/languages/${id}`, { method: 'DELETE' });
  await loadAll();
}

// ---------- SRS ----------
async function renderSRS() {
  const fLang = document.getElementById('srs-lang-filter').value;
  const fType = document.getElementById('srs-type-filter').value;
  const fStatus = document.getElementById('srs-status-filter').value;
  const now = todayStr();
  let list = state.cards.filter(c => (!fLang || c.langId === fLang) && (!fType || c.type === fType));
  if (fStatus === 'due') list = list.filter(c => c.nextReview <= now);
  else if (fStatus === 'upcoming') list = list.filter(c => c.nextReview > now);
  list.sort((a, b) => a.nextReview.localeCompare(b.nextReview));
  const el = document.getElementById('srs-list');
  el.innerHTML = list.map(c => {
    const lang = state.languages.find(l => l.id === c.langId);
    const due = c.nextReview <= now ? '<span class="chip done">DUE</span>' : '';
    return `<div class="item"><div><div style="font-weight:600">${c.front}</div><div class="meta">${lang ? lang.name : ''} &bull; ${c.type} &bull; review ${c.nextReview} ${due}</div><div style="font-size:0.8rem">${c.back}${c.sentence ? ' \u2014 ' + c.sentence : ''}</div></div><div><button class="small secondary" onclick="editCard('${c.id}')">Edit</button> <button class="small danger" onclick="deleteCard('${c.id}')">Del</button></div></div>`;
  }).join('') || '<p class="muted">No cards. Add cards or set filters.</p>';
  document.getElementById('srs-lang-filter').innerHTML = '<option value="">All languages</option>' + langOptions();
}

function openCardModal(id) {
  editIds.card = id;
  const m = document.getElementById('card-modal');
  m.classList.remove('hidden');
  if (id) {
    const c = state.cards.find(x => x.id === id);
    document.getElementById('cm-lang').value = c.langId;
    document.getElementById('cm-type').value = c.type;
    document.getElementById('cm-front').value = c.front;
    document.getElementById('cm-back').value = c.back;
    document.getElementById('cm-sentence').value = c.sentence || '';
    document.getElementById('cm-audio').value = c.audio || '';
    document.getElementById('cm-source').value = c.source || '';
    document.getElementById('cm-tags').value = c.tags || '';
    document.getElementById('cm-palace').value = c.palaceHook || '';
  } else {
    ['cm-front', 'cm-back', 'cm-sentence', 'cm-audio', 'cm-source', 'cm-tags', 'cm-palace'].forEach(x => document.getElementById(x).value = '');
    document.getElementById('cm-lang').value = currentLang || '';
    document.getElementById('cm-type').value = 'recognition';
  }
}

async function saveCard() {
  const data = {
    langId: document.getElementById('cm-lang').value,
    type: document.getElementById('cm-type').value,
    front: document.getElementById('cm-front').value,
    back: document.getElementById('cm-back').value,
    sentence: document.getElementById('cm-sentence').value,
    audio: document.getElementById('cm-audio').value,
    source: document.getElementById('cm-source').value,
    tags: document.getElementById('cm-tags').value,
    palaceHook: document.getElementById('cm-palace').value,
    nextReview: todayStr(),
    interval: 1,
    ease: 2.5
  };
  if (!data.langId || !data.front || !data.back) return alert('Language, front, back required');
  if (editIds.card) {
    await api(`/cards/${editIds.card}`, { method: 'PUT', body: JSON.stringify(data) });
  } else {
    await api('/cards', { method: 'POST', body: JSON.stringify(data) });
  }
  closeModal('card-modal');
  await loadAll();
}
function editCard(id) { openCardModal(id); }
async function deleteCard(id) {
  if (!confirm('Delete card?')) return;
  await api(`/cards/${id}`, { method: 'DELETE' });
  await loadAll();
}

// ---------- Memory Palace ----------
async function renderPalace() {
  const now = todayStr();
  let list = state.palace.filter(p => !p.nextReview || p.nextReview <= now).sort((a, b) => (a.nextReview || '').localeCompare(b.nextReview || ''));
  const el = document.getElementById('palace-list');
  el.innerHTML = list.map(p => {
    const lang = state.languages.find(l => l.id === p.langId);
    return `<div class="item"><div><div style="font-weight:600">${p.item}</div><div class="meta">${lang ? lang.name : ''} &bull; ${p.palace} / ${p.locus} &bull; next ${p.nextReview || 'due'}</div><div style="font-size:0.8rem">${p.encoding}</div></div><div><button class="small secondary" onclick="editPalaceItem('${p.id}')">Edit</button> <button class="small danger" onclick="deletePalaceItem('${p.id}')">Del</button></div></div>`;
  }).join('') || '<p class="muted">No palace items due. Add one in Memory Palace.</p>';
  document.getElementById('pm-lang').innerHTML = langOptions();
}

function openPalaceModal(id) {
  editIds.palace = id;
  const m = document.getElementById('palace-modal');
  m.classList.remove('hidden');
  if (id) {
    const p = state.palace.find(x => x.id === id);
    document.getElementById('pm-palace').value = p.palace;
    document.getElementById('pm-locus').value = p.locus;
    document.getElementById('pm-lang').value = p.langId;
    document.getElementById('pm-item').value = p.item;
    document.getElementById('pm-encoding').value = p.encoding;
    document.getElementById('pm-next').value = p.nextReview || '';
  } else {
    ['pm-palace', 'pm-locus', 'pm-item', 'pm-encoding', 'pm-next'].forEach(x => document.getElementById(x).value = '');
    document.getElementById('pm-lang').value = currentLang || '';
  }
}

async function savePalaceItem() {
  const data = {
    palace: document.getElementById('pm-palace').value,
    locus: document.getElementById('pm-locus').value,
    langId: document.getElementById('pm-lang').value,
    item: document.getElementById('pm-item').value,
    encoding: document.getElementById('pm-encoding').value,
    nextReview: document.getElementById('pm-next').value || todayStr()
  };
  if (!data.palace || !data.item) return alert('Palace and item required');
  if (editIds.palace) {
    await api(`/palace/${editIds.palace}`, { method: 'PUT', body: JSON.stringify(data) });
  } else {
    await api('/palace', { method: 'POST', body: JSON.stringify(data) });
  }
  closeModal('palace-modal');
  await loadAll();
}
function editPalaceItem(id) { openPalaceModal(id); }
async function deletePalaceItem(id) {
  if (!confirm('Delete palace item?')) return;
  await api(`/palace/${id}`, { method: 'DELETE' });
  await loadAll();
}

// ---------- Study Log ----------
async function renderLog() {
  const list = [...state.log].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const el = document.getElementById('log-list');
  el.innerHTML = list.map(e => {
    const lang = state.languages.find(l => l.id === e.langId);
    return `<div class="item"><div><div style="font-weight:600">${e.date}</div><div class="meta">${lang ? lang.name : ''} &bull; ${e.type} &bull; ${e.minutes} min &bull; energy ${e.energy}</div></div><button class="small danger" onclick="deleteLogEntry('${e.id}')">Del</button></div>`;
  }).join('') || '<p class="muted">No log entries yet.</p>';
}

// ---------- Weekly review ----------
async function renderWeekly() {
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  const ws = weekStart.toISOString().slice(0, 10);
  const weekLog = state.log.filter(e => e.date >= ws);
  const byLang = {};
  state.languages.forEach(l => { byLang[l.id] = { name: l.name, mode: l.mode, minutes: 0, srs: 0, input: 0, output: 0, entries: 0, energy: 0 }; });
  weekLog.forEach(e => {
    const b = byLang[e.langId];
    if (!b) return;
    b.minutes += e.minutes;
    b.entries++;
    b.energy += e.energy;
    if (e.type === 'srs') b.srs++;
    if (e.type === 'input') b.input += e.minutes;
    if (e.type === 'output') b.output++;
  });
  let html = '';
  Object.values(byLang).forEach(b => {
    const avgEnergy = b.entries ? Math.round(b.energy / b.entries * 10) / 10 : 0;
    let decision = 'keep';
    if (b.mode === 'maintenance' && b.minutes < 10) decision = 'reduce';
    if (b.entries === 0) decision = 'pause';
    html += `<div class="item"><div><div style="font-weight:600">${b.name}</div><div class="meta">${b.mode} &bull; ${b.minutes} min &bull; SRS ${b.srs} &bull; input ${b.input} min &bull; output ${b.output} reps &bull; energy ${avgEnergy}</div><span class="badge">${decision.toUpperCase()}</span></div></div>`;
  });
  document.getElementById('weekly-scorecard').innerHTML = html || '<p class="muted">No data this week yet.</p>';
}
function runWeeklyReview() { renderWeekly(); toast(); }

// ---------- 7-day plan ----------
async function renderPlan() {
  const primary = state.languages.find(l => l.mode === 'primary');
  const maint = state.languages.filter(l => l.mode === 'maintenance');
  const days = ['Day 1 (setup)', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7 (review)'];
  let html = '';
  days.forEach((d, i) => {
    let tasks = '';
    if (i === 0) {
      tasks = '<li>Create decks for each language</li><li>Pick 1 input source per language</li><li>Schedule first speaking/writing session</li><li>Build one memory palace, add 5 vocab items</li>';
    } else if (i === 6) {
      tasks = '<li>Weekly review scorecard</li><li>Decide keep/reduce/pause/drop per language</li><li>Adjust next week\u2019s minutes</li>';
    } else {
      if (primary) tasks += `<li>Primary ${primary.name}: ${Math.round(primary.minutesPerDay * 0.7)} min SRS + input + 1 output task</li>`;
      maint.forEach(l => tasks += `<li>Maintenance ${l.name}: ${l.minutesPerDay} min SRS + input</li>`);
      tasks += '<li>10 min memory palace drill (optional)</li>';
    }
    html += `<div class="item"><div><div style="font-weight:600">${d}</div><ul style="margin:4px 0 0 18px;font-size:0.85rem">${tasks}</ul></div></div>`;
  });
  document.getElementById('plan-list').innerHTML = html;
}

// ---------- Settings ----------
async function renderSettings() {
  document.getElementById('set-primary').innerHTML = state.languages.map(l => `<option value="${l.id}" ${l.mode === 'primary' ? 'selected' : ''}>${l.name}</option>`).join('') || '<option value="">none</option>';
  document.getElementById('set-minutes').value = state.settings.minutesPerDay;
  document.getElementById('set-interval').value = state.settings.srsIntervalBase;
}

async function saveSettings() {
  const data = {
    primary: document.getElementById('set-primary').value,
    minutesPerDay: parseInt(document.getElementById('set-minutes').value) || 60,
    srsIntervalBase: parseInt(document.getElementById('set-interval').value) || 1
  };
  await api('/settings', { method: 'PUT', body: JSON.stringify(data) });
  await loadAll();
  toast();
}

// ---------- Export / Import ----------
async function exportData() {
  const res = await fetch(API + '/export');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'llos-export.json';
  a.click();
}

function importFile() { document.getElementById('import-input').click(); }

document.getElementById('import-input').onchange = async function (e) {
  const f = e.target.files[0];
  if (!f) return;
  const text = await f.text();
  try {
    const json = JSON.parse(text);
    await api('/import', { method: 'POST', body: JSON.stringify(json) });
    await loadAll();
    toast();
  } catch (err) { alert('Invalid JSON'); }
};

// ---------- Toast ----------
function toast() {
  const t = document.getElementById('toast');
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 1200);
}

// ---------- Navigation ----------
function show(id) {
  document.querySelectorAll('section').forEach(s => s.classList.add('hidden'));
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  document.getElementById(id).classList.remove('hidden');
  document.getElementById('nav-' + id).classList.add('active');
  currentLang = '';
}

// ---------- Init ----------
loadAll();
