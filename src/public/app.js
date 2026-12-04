'use strict';
// Web client. Pure view layer: every decision (what to study, grading, scheduling) is made by the
// server engine, exactly as for the `tux` terminal client.

const $ = (sel, root = document) => root.querySelector(sel);
const view = () => $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { me: null, courses: null, languages: null, voices: [] };

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function html(strings, ...vals) {
  return strings.reduce((out, s, i) => out + s + (i < vals.length ? vals[i] : ''), '');
}

const langMeta = code => state.languages?.languages.find(l => l.code === code) || { name: code, bcp47: code };

// ------------------------------------------------------------------------------ speech
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  const set = () => { state.voices = speechSynthesis.getVoices(); };
  set();
  speechSynthesis.onvoiceschanged = set;
}
function hasVoice(bcp47) {
  if (!bcp47) return false; // programming languages have no voice
  const prefix = (bcp47 || '').split('-')[0].toLowerCase();
  return state.voices.some(v => v.lang.toLowerCase().replace('_', '-').startsWith(prefix));
}
function speak(text, bcp47) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = bcp47;
  const prefix = bcp47.split('-')[0].toLowerCase();
  const v = state.voices.find(x => x.lang.toLowerCase() === bcp47.toLowerCase()) || state.voices.find(x => x.lang.toLowerCase().startsWith(prefix));
  if (v) u.voice = v;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
function caps(courseId) {
  const learn = (courseId || state.me?.activeCourse || '').split('_')[0];
  return { tts: !!(state.me?.settings.tts && hasVoice(langMeta(learn).bcp47)), typing: true };
}

// ------------------------------------------------------------------------------ header
function renderStats() {
  const g = state.me?.game;
  if (!g) return;
  const parts = [
    `<span class="chip" title="Day streak${g.streak.freezes ? ` · ${g.streak.freezes} streak freeze(s) saved` : ''}">🔥 ${g.streak.current}${g.streak.freezes ? ' ❄' + g.streak.freezes : ''}</span>`,
    `<span class="chip" title="Today's XP / daily goal">⭐ ${g.today.xp}/${g.today.goalXp}</span>`,
    `<span class="chip" title="Level ${g.level}: ${g.xp} XP total">Lv ${g.level}</span>`,
    `<span class="chip" title="${g.league.weekXp} XP this week${g.league.promoteAt ? ` · ${g.league.promoteAt} to reach ${g.league.next}` : ''}">🏅 ${g.league.name}</span>`,
  ];
  if (g.hearts) parts.push(`<span class="chip" title="Hearts (optional — change in Settings)">❤ ${g.hearts.current}/${g.hearts.max}</span>`);
  $('#stats').innerHTML = parts.join('');
}

async function refreshMe() {
  state.me = await api('/me');
  renderStats();
  return state.me;
}

// ------------------------------------------------------------------------------ router
const routes = {};
async function route() {
  const [name, ...rest] = (location.hash.slice(1) || 'learn').split('/');
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('active', a.dataset.tab === name));
  if (window.speechSynthesis) speechSynthesis.cancel();
  try {
    await (routes[name] || routes.learn)(...rest);
  } catch (e) {
    view().innerHTML = `<div class="card"><h2>Something went wrong</h2><p>${esc(e.message)}</p></div>`;
  }
  view().focus();
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------------------------ onboarding
routes.onboard = async () => {
  const courses = state.courses;
  const froms = [...new Set(courses.map(c => c.from))].map(langMeta).sort((a, b) => a.name.localeCompare(b.name));
  const o = { from: 'eng', courseId: null, goal: 'conversation', minutes: state.me.settings.dailyMinutes || 10, interests: [] };
  const draw = () => {
    const avail = courses.filter(c => c.from === o.from).sort((a, b) => b.items - a.items || a.learnName.localeCompare(b.learnName));
    view().innerHTML = html`
      <h1>Set up your course</h1>
      <p class="muted">Four quick choices. You can change all of them later in Settings.</p>
      <div class="card"><h3>1 · I speak</h3>
        <select id="ob-from">${froms.map(l => `<option value="${l.code}" ${l.code === o.from ? 'selected' : ''}>${esc(l.name)} — ${esc(l.native)}</option>`).join('')}</select>
      </div>
      <div class="card"><h3>2 · I want to learn</h3>
        <div class="grid">${avail.map(c => html`
          <button class="choice ${o.courseId === c.id ? 'sel' : ''}" data-course="${c.id}">
            <strong>${esc(c.learnName)}</strong> <span class="muted small">${esc(langMeta(c.learn).native)}</span><br>
            <span class="badge ${c.coverage}">${c.coverage}</span> <span class="muted small">${c.items} items · ${c.type === 'code' ? 'programming' : c.mode === 'curriculum' ? 'structured course' : 'auto-built'}</span>
          </button>`).join('')}</div>
      </div>
      <div class="card"><h3>3 · My goal</h3>
        <div class="pills">${state.me.options.goals.map(g => `<button class="pill ${o.goal === g ? 'sel' : ''}" data-goal="${g}">${g}</button>`).join('')}</div>
        <h3 style="margin-top:14px">Daily time</h3>
        <div class="pills">${state.me.options.minutes.map(m => `<button class="pill ${o.minutes === m ? 'sel' : ''}" data-min="${m}">${m} min</button>`).join('')}</div>
      </div>
      <div class="card"><h3>4 · Topics I care about <span class="muted small">(optional — these come up first)</span></h3>
        <div class="pills">${state.me.options.topics.map(t => `<button class="pill ${o.interests.includes(t) ? 'sel' : ''}" data-topic="${t}">${t}</button>`).join('')}</div>
      </div>
      <div class="actions"><button class="btn primary big" id="ob-go" ${o.courseId ? '' : 'disabled'}>Continue</button></div>`;
    $('#ob-from').onchange = e => { o.from = e.target.value; o.courseId = null; draw(); };
    view().querySelectorAll('[data-course]').forEach(b => (b.onclick = () => { o.courseId = b.dataset.course; draw(); }));
    view().querySelectorAll('[data-goal]').forEach(b => (b.onclick = () => { o.goal = b.dataset.goal; draw(); }));
    view().querySelectorAll('[data-min]').forEach(b => (b.onclick = () => { o.minutes = +b.dataset.min; draw(); }));
    view().querySelectorAll('[data-topic]').forEach(b => (b.onclick = () => {
      o.interests = o.interests.includes(b.dataset.topic) ? o.interests.filter(t => t !== b.dataset.topic) : [...o.interests, b.dataset.topic];
      draw();
    }));
    $('#ob-go').onclick = async () => {
      await api('/me/courses', { body: { courseId: o.courseId, goal: o.goal, interests: o.interests, dailyMinutes: o.minutes } });
      await refreshMe();
      location.hash = 'placement';
    };
  };
  draw();
};

// ------------------------------------------------------------------------------ placement
routes.placement = async () => {
  const course = state.courses.find(c => c.id === state.me.activeCourse);
  view().innerHTML = html`
    <div class="player">
      <h1>Where should you start?</h1>
      <p>Take a short adaptive test (${12} questions) and the course will skip what you already know.
         The questions get harder or easier depending on your answers.</p>
      <div class="card"><strong>${esc(course?.learnName)}</strong> for ${esc(course?.fromName)} speakers</div>
      <div class="actions">
        <button class="btn" id="pl-skip">I'm new — start from scratch</button>
        <button class="btn primary big" id="pl-start">Take the placement test</button>
      </div>
    </div>`;
  $('#pl-skip').onclick = async () => {
    await api('/placement/skip', { body: {} });
    await refreshMe();
    location.hash = 'learn';
  };
  $('#pl-start').onclick = async () => {
    let cur = await api('/placement', { body: { caps: { ...caps(), tts: false } } });
    const step = () => runExercise(cur.exercise, {
      index: cur.index, total: cur.length, placement: true,
      submit: async (answer, ms) => {
        const r = await api(`/placement/${cur.placementId}/answer`, { body: { answer, ms } });
        cur = r;
        return { ...r.feedback, quiet: true };
      },
      next: () => {
        if (cur.exercise) return step();
        const known = cur.result.knownItems;
        view().innerHTML = html`<div class="player card center">
          <h1>Placement done</h1>
          <p>${known ? `You already know about <strong>${known}</strong> items — they'll show up as quick reviews instead of new lessons.` : 'We’ll start from the beginning.'}</p>
          <button class="btn primary big" id="go">Start learning</button></div>`;
        $('#go').onclick = () => (location.hash = 'learn');
      },
    });
    step();
  };
};

// ------------------------------------------------------------------------------ learn (home)
routes.learn = async () => {
  await refreshMe();
  if (!state.me.activeCourse) return (location.hash = 'onboard');
  if (!state.me.course?.placement.done) return (location.hash = 'placement');
  const p = await api('/progress');
  const g = p.game;
  const goalPct = Math.min(100, Math.round((g.today.xp / g.today.goalXp) * 100));
  const enrolled = state.me.enrolled;
  view().innerHTML = html`
    <div class="row spread"><h1>${esc(p.title)}</h1>
      ${enrolled.length > 1 ? `<select id="switch" style="width:auto">${enrolled.map(e => `<option value="${e.courseId}" ${e.courseId === p.courseId ? 'selected' : ''}>${esc(courseName(e.courseId))}</option>`).join('')}</select>` : ''}
    </div>
    <div class="card">
      <div class="row spread"><strong>Today</strong><span class="muted small">${g.today.xp} / ${g.today.goalXp} XP · ${g.today.minutes} min</span></div>
      <div class="bar ${goalPct >= 100 ? 'good' : ''}" style="margin:8px 0 14px"><i style="width:${goalPct}%"></i></div>
      <div class="row spread">
        <div class="muted small">${p.due} due for review · ${p.newAvailable} new items left · goal: ${esc(p.goal)}</div>
        <div class="row">
          <select id="mins" style="width:auto" aria-label="Session length">${[5, 10, 15, 20].map(m => `<option value="${m}" ${m === state.me.settings.dailyMinutes ? 'selected' : ''}>${m} min</option>`).join('')}</select>
          <button class="btn primary big" id="start">${g.streak.practicedToday ? 'Keep going' : 'Start today’s session'}</button>
        </div>
      </div>
      ${g.hearts && g.hearts.current === 0 ? `<p class="small" style="color:var(--warn)">Out of hearts: today’s session is review-only until they refill. (Hearts are optional — turn them off in Settings.)</p>` : ''}
    </div>
    <div class="card"><strong>Next focus</strong><p class="muted" style="margin:4px 0 0">${esc(p.focus.text)}</p></div>
    <h2>Skills</h2>
    <div class="grid">${p.mastery.map(skillCard).join('')}</div>`;
  $('#start').onclick = () => startSession(+$('#mins').value);
  const sw = $('#switch');
  if (sw) sw.onchange = async () => { await api(`/me/courses/${sw.value}/activate`, { body: {} }); route(); };
};

function courseName(id) {
  const c = state.courses.find(x => x.id === id);
  return c ? `${c.learnName} (from ${c.fromName})` : id;
}

function skillCard(s) {
  return html`<div class="card skill ${s.status}">
    <div class="row spread"><h3>${esc(s.name)}</h3><span class="badge">${esc(s.cefr)}</span></div>
    <div class="bar ${s.status === 'strong' ? 'good' : ''}"><i style="width:${Math.round(s.mastery * 100)}%"></i></div>
    <div class="muted small" style="margin-top:6px">${Math.round(s.mastery * 100)}% recall · ${s.seen}/${s.total} seen${s.due ? ` · ${s.due} due` : ''}</div>
  </div>`;
}

// ------------------------------------------------------------------------------ session player
async function startSession(minutes) {
  view().innerHTML = '<p class="muted">Building your session…</p>';
  const s = await api('/sessions', { body: { minutes, caps: caps() } });
  if (!s.exercises.length) {
    view().innerHTML = html`<div class="card center"><h2>Nothing to study right now</h2><p class="muted">No reviews are due and no new material is available.</p><a class="btn" href="#learn">Back</a></div>`;
    return;
  }
  const queue = [...s.exercises];
  let i = 0, correctFirst = 0, answered = 0;
  const step = () => {
    if (i >= queue.length) return finish();
    const ex = queue[i];
    runExercise(ex, {
      index: i, total: queue.length,
      submit: async (answer, ms) => {
        const r = await api(`/sessions/${s.sessionId}/answer`, { body: { exerciseId: ex.id, answer, ms } });
        answered++;
        if (r.correct && !ex.retryOf) correctFirst++;
        if (r.retry) queue.push(r.retry);
        if (r.heartsOut && r.removed) {
          const removed = new Set(r.removed);
          for (let k = queue.length - 1; k > i; k--) if (removed.has(queue[k].id) && (queue[k].mode === 'new' || queue[k].mode === 'followup')) queue.splice(k, 1);
          toast('Out of hearts — the rest of this session is review only.');
        }
        state.me.game = r.game;
        renderStats();
        return r;
      },
      next: () => { i++; step(); },
    });
  };
  const finish = async () => {
    let rating = 0;
    const done = await api(`/sessions/${s.sessionId}/complete`, { body: {} });
    state.me.game = done.game;
    renderStats();
    const acc = done.accuracy === null ? '—' : `${Math.round(done.accuracy * 100)}%`;
    view().innerHTML = html`<div class="player card center">
      <h1>Session complete</h1>
      <p><strong>${done.stats.xp}</strong> XP · ${acc} first-try accuracy · ${done.stats.newItems} new items</p>
      <p class="muted small">Streak ${done.game.streak.current} · Level ${done.game.level} · ${done.game.league.name} league</p>
      <p>How did that feel?</p>
      <div class="stars" id="stars">${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" aria-label="${n} star">★</button>`).join('')}</div>
      <p class="muted small">Your rating helps measure whether personalisation works (see Progress → Metrics).</p>
      <div class="actions" style="justify-content:center"><a class="btn primary big" href="#learn">Done</a></div></div>`;
    view().querySelectorAll('#stars button').forEach(b => (b.onclick = async () => {
      rating = +b.dataset.n;
      view().querySelectorAll('#stars button').forEach(x => x.classList.toggle('on', +x.dataset.n <= rating));
      await api(`/sessions/${s.sessionId}/complete`, { body: { rating } });
      toast('Thanks!');
    }));
  };
  step();
}

function promptBlock(p, ex) {
  if (!p) return '';
  const m = langMeta(p.lang);
  const learnLang = state.me.activeCourse?.split('_')[0];
  const canSpeak = p.lang === learnLang && state.me.settings.tts && hasVoice(m.bcp47);
  return html`<div class="row">
      ${canSpeak ? `<button class="speak" data-say="${esc(p.text)}" data-bcp="${m.bcp47}" aria-label="Play audio">🔊</button>` : ''}
      <div><div class="prompt" lang="${m.bcp47}" dir="${m.rtl ? 'rtl' : 'ltr'}">${esc(p.text)}</div>
      ${p.translit && state.me.settings.showTranslit ? `<div class="translit">${esc(p.translit)}</div>` : ''}</div>
    </div>`;
}

// ------------------------------------------------------------------------------ typing in other scripts
// The conversion rules live in /ime.js (shared with the server). This is just the text box around them:
// raw keys since the last commit go into `buffer`, the box shows base + converted(buffer).
const isTouch = matchMedia('(pointer: coarse)').matches;
const TYPING_TIPS = {
  rus: "ya я · yo ё · zh ж · kh х · c ц · ch ч · sh ш · shch щ · y ы · j й · ' ь · '' ъ · e' э",
  ukr: "h г · g ґ · y и · i і · yi ї · ye є · ya я · yu ю · ' ь · '' ʼ",
  ell: 'Letters sit where they are on a Greek keyboard (u θ · c ψ · v ω · h η · j ξ · x χ). Type ; before a vowel for the accent (;a → ά), : for ϊ ϋ. A final σ turns into ς by itself.',
  hin: 'aa/A आ · ii/ee ई · uu/oo ऊ · ai ऐ · au औ · T ट · D ड · N ण · sh श · Sh ष · M ं · .N ँ — the suggestions fix silent vowels: space or 1–9 picks one.',
  ben: 'aa আ · ii/ee ঈ · uu/oo ঊ · T ট · D ড · N ণ · sh শ · Sh ষ · M ং · .N ঁ — the suggestions fix spellings: space or 1–9 picks one.',
  kor: 'Type as on a Korean keyboard: consonants on the left (r ㄱ · s ㄴ · e ㄷ · f ㄹ · a ㅁ · q ㅂ · t ㅅ · d ㅇ · w ㅈ · g ㅎ), vowels on the right (k ㅏ · j ㅓ · h ㅗ · n ㅜ · m ㅡ · l ㅣ). Shift gives ㄲ ㄸ ㅃ ㅆ ㅉ. Syllables build themselves.',
  jpn: "Romaji becomes hiragana as you type (nn or n' for ん · a doubled consonant for っ · - for ー). Space or 1–9 picks a kanji spelling; Enter keeps the kana.",
  cmn: 'Type pinyin without tones (lv for lǜ), then space or 1–9 picks the characters. Enter keeps the pinyin — that is accepted too.',
  vie: 'Telex: aa â · aw ă · ee ê · oo ô · ow ơ · w ư · dd đ — tone at the end of the word: s sắc · f huyền · r hỏi · x ngã · j nặng · z removes it.',
  ara: 'Letters sit where they are on a standard Arabic keyboard. Vowel marks are optional. Open ⌨ to click letters instead.',
  pes: 'Letters sit where they are on a standard Persian keyboard. Open ⌨ to click letters instead.',
  tha: 'Letters sit where they are on a Thai Kedmanee keyboard. Open ⌨ to click letters instead.',
};
const EXAMPLE_OUT = { cmn: '你好', jpn: 'こんにちは', hin: 'नमस्ते', ben: 'ধন্যবাদ' };

function inputMethodFor(lang) {
  const chosen = state.me.settings.input?.[lang];
  const ms = IME.methods(lang);
  if (chosen === 'off') return null;
  if (chosen && ms.some(m => m.id === chosen)) return chosen;
  return ms.length && !isTouch ? ms[0].id : null;
}

/** HTML for an answer box in `lang`, with typing method, tips, candidate bar and on-screen keyboard. */
function typingBox(lang, { id = 'typed', placeholder = '' } = {}) {
  const m = langMeta(lang);
  const methods = IME.methods(lang);
  const kb = IME.keyboard(lang);
  const key = ch => `<button type="button" class="key" data-key="${esc(ch)}">${esc(ch)}</button>`;
  return `<div class="typing" data-lang="${lang}">
    <input type="text" id="${id}" lang="${m.bcp47}" dir="${m.rtl ? 'rtl' : 'ltr'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(placeholder)}">
    <div class="cands" role="listbox" aria-label="Suggestions" hidden></div>
    <div class="typing-bar">
      ${methods.length ? `<select class="ime-method" aria-label="Typing method"><option value="off">System keyboard</option>${methods.map(x => `<option value="${x.id}">${esc(x.label)}</option>`).join('')}</select>` : ''}
      ${TYPING_TIPS[lang] ? '<button type="button" class="btn ghost small ime-help" aria-expanded="false">How to type</button>' : ''}
      ${kb.rows.length ? '<button type="button" class="btn ghost small kb-toggle" aria-expanded="false">⌨ Keyboard</button>' : ''}
      ${kb.extra.length ? `<span class="extra">${kb.extra.map(key).join('')}</span>` : ''}
    </div>
    ${TYPING_TIPS[lang] ? '<div class="ime-tips small muted" hidden></div>' : ''}
    ${kb.rows.length ? `<div class="osk" hidden>${kb.rows.map(r => `<div class="osk-row" dir="${m.rtl ? 'rtl' : 'ltr'}">${r.map(key).join('')}</div>`).join('')}
      <div class="osk-row">${kb.shift ? '<button type="button" class="key wide" data-act="shift" aria-label="Shift">⇧</button>' : ''}<button type="button" class="key wide" data-act="space">space</button><button type="button" class="key wide" data-act="back" aria-label="Backspace">⌫</button></div></div>` : ''}
  </div>`;
}

/** Wire up a typingBox. onChange(value) runs on every change. */
function attachTyping(root, onChange) {
  const lang = root.dataset.lang;
  const input = root.querySelector('input');
  const candBox = root.querySelector('.cands');
  const sel = root.querySelector('.ime-method');
  const tips = root.querySelector('.ime-tips');
  let method = inputMethodFor(lang);
  let base = '', buffer = '', cands = [], candsFor = null, shift = false, reqId = 0;
  const meta = () => (method ? IME.methods(lang).find(x => x.id === method) : null);
  const shown = () => (method ? IME.convert(lang, method, buffer) : buffer);
  const candQuery = () => (lang === 'jpn' && method === 'romaji' ? IME.convert(lang, method, buffer, { final: true }) : buffer);

  const showTips = () => {
    if (!tips) return;
    const mm = meta();
    tips.innerHTML = mm
      ? `${esc(TYPING_TIPS[lang])}<br>Example: <code>${esc(mm.example)}</code> → <span lang="${langMeta(lang).bcp47}">${esc(EXAMPLE_OUT[lang] || IME.convertText(lang, mm.id, mm.example))}</span>`
      : 'Typing with your system keyboard. Pick a typing method to type this language on any keyboard, or open ⌨.';
  };
  function drawCands() {
    candBox.hidden = !cands.length;
    candBox.innerHTML = cands.map((c, k) => `<button type="button" class="cand${k ? '' : ' first'}" data-k="${k}" role="option"><span class="k">${k + 1}</span><span lang="${langMeta(lang).bcp47}">${esc(c.text)}</span></button>`).join('');
    candBox.querySelectorAll('[data-k]').forEach(b => { b.onmousedown = e => e.preventDefault(); b.onclick = () => pick(+b.dataset.k); });
  }
  function fetchCands() {
    if (!meta()?.candidates || !buffer) { cands = []; candsFor = null; drawCands(); return; }
    const id = ++reqId, q = candQuery();
    api(`/ime/${lang}?q=${encodeURIComponent(q)}`).then(r => {
      if (id !== reqId) return;
      cands = r.candidates; candsFor = q; drawCands();
    }).catch(() => {});
  }
  function render() {
    input.value = base + shown();
    if (document.activeElement === input) input.setSelectionRange(input.value.length, input.value.length);
    onChange(input.value);
    fetchCands();
  }
  function commit() {
    if (!buffer) return;
    base += method ? IME.convert(lang, method, buffer, { final: true }) : buffer;
    buffer = ''; cands = []; candsFor = null; drawCands();
  }
  function pick(k) {
    const c = cands[k];
    if (!c || candsFor !== candQuery()) { commit(); render(); return; }
    const rest = lang === 'jpn' ? IME.kanaToRomaji(candsFor.slice(c.consumed)) : buffer.slice(c.consumed);
    base += c.text; buffer = rest; cands = []; candsFor = null;
    render();
  }
  function feed(ch) {
    if (meta()?.candidates && buffer && cands.length && candsFor === candQuery()) {
      if (/^[1-9]$/.test(ch) && cands[+ch - 1]) { pick(+ch - 1); return; }
      if (ch === ' ') { pick(0); return; }
    }
    if (method && IME.captures(lang, method, ch, buffer)) { buffer += ch; return; }
    commit(); base += ch;
  }

  input.addEventListener('beforeinput', e => {
    if (!method) return;
    const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
    if (!atEnd || e.inputType.startsWith('insertComposition')) { // editing mid-text, or the OS's own IME: step aside
      if (buffer) { commit(); input.value = base + shown(); }
      return;
    }
    if (e.inputType === 'insertText' && e.data != null) { e.preventDefault(); for (const ch of e.data) feed(ch); render(); return; }
    if (e.inputType === 'deleteContentBackward' && buffer) { e.preventDefault(); buffer = buffer.slice(0, -1); render(); return; }
    if (buffer) { commit(); input.value = base; }
  });
  input.addEventListener('input', () => { if (!buffer) { base = input.value; onChange(input.value); } });
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' && buffer) { e.preventDefault(); buffer = ''; render(); }
    if (e.key !== 'Enter' || !buffer) return;
    const mm = meta();
    if ((lang === 'hin' || lang === 'ben') && cands.length && candsFor === candQuery()) pick(0);
    else { commit(); render(); }
    if (mm?.candidates) { e.preventDefault(); e.stopPropagation(); } // first Enter settles the text; Enter again checks
  });
  input.addEventListener('blur', () => { if (buffer) { commit(); render(); } });

  if (sel) {
    sel.value = method || 'off';
    sel.onchange = () => {
      commit(); render();
      method = sel.value === 'off' ? null : sel.value;
      showTips(); input.focus();
      state.me.settings.input = { ...(state.me.settings.input || {}), [lang]: sel.value };
      api('/me/settings', { method: 'PUT', body: { input: { [lang]: sel.value } } }).catch(() => {});
    };
  }
  const help = root.querySelector('.ime-help');
  if (help) help.onclick = () => { tips.hidden = !tips.hidden; help.setAttribute('aria-expanded', String(!tips.hidden)); showTips(); };

  const osk = root.querySelector('.osk'), tog = root.querySelector('.kb-toggle');
  const setOsk = open => {
    osk.hidden = !open; tog.setAttribute('aria-expanded', String(open));
    if (isTouch) input.inputMode = open ? 'none' : 'text';
    try { localStorage.setItem('osk', open ? '1' : ''); } catch {}
  };
  if (tog) {
    tog.onclick = () => { setOsk(osk.hidden); input.focus(); };
    try { if (localStorage.getItem('osk') === '1') setOsk(true); } catch {}
  }
  const relabel = () => root.querySelectorAll('.osk .key[data-key]').forEach(k => { k.textContent = shift ? k.dataset.key.toUpperCase() : k.dataset.key; });
  root.querySelectorAll('.key').forEach(b => {
    b.onmousedown = e => e.preventDefault(); // keep the caret in the box
    b.onclick = e => {
      const act = b.dataset.act;
      if (act === 'shift') { shift = !shift; b.classList.toggle('sel', shift); relabel(); return; }
      if (act === 'space') feed(' ');
      else if (act === 'back') { if (buffer) buffer = buffer.slice(0, -1); else base = [...base].slice(0, -1).join(''); }
      else {
        let ch = b.dataset.key;
        if (shift || e.shiftKey) ch = ch.toUpperCase();
        const k = IME.keyFor(lang, ch);
        if (k) { if (method !== 'layout' && IME.method(lang, 'layout')) { commit(); method = 'layout'; if (sel) sel.value = 'layout'; } buffer += k; } // Korean jamo compose into syllables
        else { commit(); base += ch; }
        if (shift) { shift = false; root.querySelector('[data-act="shift"]')?.classList.remove('sel'); relabel(); }
      }
      render();
      if (!isTouch) input.focus();
    };
  });
  return { value: () => input.value, finalize: () => { commit(); render(); }, focus: () => input.focus() };
}

// ------------------------------------------------------------------------------ code exercises
function codeBlock(c, { numbered = false } = {}) {
  const lines = c.text.split('\n');
  return `<pre class="code" data-lang="${esc(c.lang)}"><code>${lines.map((l, i) => numbered
    ? `<span class="ln">${i + 1}</span>${esc(l)}` : esc(l)).join('\n')}</code></pre>`;
}

/** Monospace editor: Tab indents, Enter keeps the indentation, Ctrl+Enter = check. */
function attachEditor(ta, onChange) {
  ta.addEventListener('keydown', e => {
    const { selectionStart: s, selectionEnd: t, value: v } = ta;
    if (e.key === 'Tab') {
      e.preventDefault();
      ta.setRangeText('    ', s, t, 'end');
      onChange(ta.value);
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(v.slice(lineStart, s))[0] + (/[:{(\[]\s*$/.test(v.slice(lineStart, s)) ? '    ' : '');
      ta.setRangeText('\n' + indent, s, t, 'end');
      onChange(ta.value);
    }
    e.stopPropagation(); // plain Enter inside the editor never checks the answer
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) document.getElementById('check')?.click();
  });
  ta.addEventListener('input', () => onChange(ta.value));
}

function runOutput(res) {
  if (!res) return '';
  if (!res.ran) return `<div class="run-out muted small">${esc(res.error || 'Not run.')}</div>`;
  return `<pre class="run-out ${res.passed ? 'ok' : 'no'}">${esc(res.stdout || '')}${res.error ? `${res.stdout ? '\n' : ''}⚠ ${esc(res.error)}` : res.stdout ? '' : '(no output)'}</pre>`;
}

function optionText(o) {
  if (o.mono) return `${o.line ? `<span class="ln">${o.line}</span>` : ''}<code class="mono">${esc(o.text) || '&nbsp;'}</code>`;
  const m = langMeta(o.lang);
  return `<span lang="${m.bcp47}" dir="${m.rtl ? 'rtl' : 'ltr'}">${esc(o.text)}</span>${o.translit && state.me.settings.showTranslit ? ` <span class="translit small">${esc(o.translit)}</span>` : ''}`;
}

/**
 * Render one exercise and wire up answering.
 * opts.submit(answer, ms) -> feedback; opts.next() continues.
 */
function runExercise(ex, opts) {
  const started = performance.now();
  let answer = null;
  let checked = false;
  const pct = Math.round((opts.index / Math.max(1, opts.total)) * 100);
  const tagHtml = ex.isNew ? '<span class="tag new">new</span>' : ex.retryOf ? '<span class="tag">retry</span>' : ex.mode === 'weak' ? '<span class="tag">tricky one</span>' : '';
  let body = '';

  const codeHtml = ex.code ? codeBlock(ex.code, { numbered: !!ex.bugPick }) : '';
  if (ex.type?.startsWith('code_')) {
    const lead = `${ex.prompt ? `<p class="task">${esc(ex.prompt.text)}</p>` : ''}${codeHtml}`;
    if (ex.options) {
      body = `${lead}<div class="${ex.bugPick ? 'lines-pick' : ''}" style="margin-top:12px">${ex.options.map((o, k) => `<button class="choice mono-choice" data-opt="${o.id}">${ex.bugPick ? '' : `<span class="k">${k + 1}</span> `}${optionText(o)}</button>`).join('')}</div>`;
    } else if (ex.tiles) {
      body = `${lead}<div class="answer-line code-lines" id="line" aria-label="Your program"></div>
        <div class="bank code-lines">${ex.tiles.map((t, k) => `<button class="tile code-tile" data-tile="${k}"><code>${esc(t)}</code></button>`).join('')}</div>`;
    } else if (ex.answerKind === 'output') {
      body = `${lead}<label class="small muted" for="out">Exactly what it prints:</label><textarea id="out" class="code-input" rows="3" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea>`;
    } else if (ex.editor) {
      const runnable = Runners.available(ex.editor.lang);
      body = `${lead}<textarea id="editor" class="code-input editor" rows="8" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Your code">${esc(ex.editor.starter)}</textarea>
        <div class="row" style="margin-top:8px">${runnable ? '<button class="btn small" id="run">▶ Run</button>' : ''}
          <span class="muted small">${runnable ? 'Runs in your browser. Check also runs the tests.' : 'This language can’t run in the browser yet — your code is compared with the answer key.'}</span></div>
        <details class="small" style="margin-top:6px"><summary>Tests</summary>${codeBlock({ lang: ex.editor.lang, text: ex.tests })}</details>
        <div id="run-out"></div>`;
    }
  } else if (ex.options) {
    body = (ex.type === 'fill_blank' ? `${promptBlock(ex.prompt)}${ex.hint ? `<div class="hint">${esc(ex.hint.text)}</div>` : ''}` : promptBlock(ex.prompt)) +
      `<div style="margin-top:14px">${ex.options.map((o, k) => `<button class="choice" data-opt="${o.id}"><span class="k">${k + 1}</span> ${optionText(o)}</button>`).join('')}</div>`;
  } else if (ex.tiles) {
    body = `${promptBlock(ex.prompt)}<div class="answer-line" id="line" aria-label="Your answer"></div>
      <div class="bank">${ex.tiles.map((t, k) => `<button class="tile" data-tile="${k}">${esc(t)}</button>`).join('')}</div>`;
  } else if (ex.type === 'match') {
    body = `<div class="match"><div>${ex.left.map(l => `<button class="choice" data-left="${l.id}">${optionText(l)}</button>`).join('')}</div>
      <div>${ex.right.map(r => `<button class="choice" data-right="${r.id}">${optionText(r)}</button>`).join('')}</div></div>`;
  } else {
    const al = langMeta(ex.answerLang);
    body = `${promptBlock(ex.prompt)}<div style="margin-top:14px">${typingBox(ex.answerLang, { placeholder: `Type in ${al.name}` })}</div>`;
  }
  if (ex.audio) {
    body = `<div class="row" style="margin-bottom:10px"><button class="speak" data-say="${esc(ex.audio.text)}" data-bcp="${ex.audio.bcp47}" aria-label="Play audio" style="width:64px;height:64px;font-size:26px">🔊</button><span class="muted small">Tap to listen again</span></div>` + body;
  }

  view().innerHTML = html`<div class="player">
    <div class="top-line"><a href="#learn" class="btn ghost small" aria-label="Quit">✕</a><div class="bar"><i style="width:${pct}%"></i></div>${tagHtml}</div>
    <div class="instr">${esc(ex.instruction)}</div>
    ${body}
    <div id="fb"></div>
    <div class="actions"><button class="btn primary big" id="check" disabled>Check</button></div>
  </div>`;

  view().querySelectorAll('[data-say]').forEach(b => (b.onclick = () => speak(b.dataset.say, b.dataset.bcp)));
  if (ex.audio) setTimeout(() => speak(ex.audio.text, ex.audio.bcp47), 250);
  const checkBtn = $('#check');
  const ready = ok => { checkBtn.disabled = !ok; };

  let editorRun = null;
  if (ex.answerKind === 'output') {
    const out = $('#out');
    out.focus();
    out.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.ctrlKey) e.stopPropagation(); else if (e.key === 'Enter') { e.preventDefault(); checkBtn.click(); } });
    out.oninput = () => { answer = out.value; ready(out.value.trim().length > 0); };
  } else if (ex.editor) {
    const ta = $('#editor');
    attachEditor(ta, v => { answer = { code: v }; ready(v.trim().length > 0); });
    ta.focus();
    const runBtn = $('#run');
    if (runBtn) runBtn.onclick = async () => {
      runBtn.disabled = true;
      $('#run-out').innerHTML = `<div class="muted small">${Runners.needsDownload(ex.editor.lang) ? 'Downloading the Python runtime (first time only, ~10 MB)…' : 'Running…'}</div>`;
      const res = await Runners.run(ex.editor.lang, ta.value);
      $('#run-out').innerHTML = runOutput(res);
      runBtn.disabled = false;
    };
    // Check = run the tests in the browser, then report the result to the server.
    editorRun = async () => {
      if (!Runners.available(ex.editor.lang)) return { code: ta.value, run: { ran: false } };
      $('#run-out').innerHTML = `<div class="muted small">${Runners.needsDownload(ex.editor.lang) ? 'Downloading the Python runtime (first time only, ~10 MB)…' : 'Running the tests…'}</div>`;
      const res = await Runners.run(ex.editor.lang, ta.value, { tests: ex.tests });
      $('#run-out').innerHTML = runOutput(res);
      return { code: ta.value, run: { ran: res.ran, passed: !!res.passed } };
    };
  } else if (ex.options) {
    view().querySelectorAll('[data-opt]').forEach(b => (b.onclick = () => {
      if (checked) return;
      view().querySelectorAll('[data-opt]').forEach(x => x.classList.remove('sel'));
      b.classList.add('sel');
      answer = b.dataset.opt;
      ready(true);
    }));
  } else if (ex.tiles) {
    const picked = [];
    const line = $('#line');
    const redraw = () => {
      line.innerHTML = picked.map((k, pos) => `<button class="tile" data-pos="${pos}">${esc(ex.tiles[k])}</button>`).join('');
      view().querySelectorAll('[data-tile]').forEach(b => b.classList.toggle('used', picked.includes(+b.dataset.tile)));
      line.querySelectorAll('[data-pos]').forEach(b => (b.onclick = () => { if (!checked) { picked.splice(+b.dataset.pos, 1); redraw(); } }));
      answer = picked.map(k => ex.tiles[k]);
      ready(picked.length > 0);
    };
    view().querySelectorAll('[data-tile]').forEach(b => (b.onclick = () => { if (!checked) { picked.push(+b.dataset.tile); redraw(); } }));
  } else if (ex.type === 'match') {
    const mistakes = new Set();
    let left = null, matched = 0;
    view().querySelectorAll('[data-left]').forEach(b => (b.onclick = () => {
      view().querySelectorAll('[data-left]').forEach(x => x.classList.remove('sel'));
      b.classList.add('sel');
      left = b.dataset.left;
    }));
    view().querySelectorAll('[data-right]').forEach(b => (b.onclick = () => {
      if (!left) return;
      const lb = view().querySelector(`[data-left="${CSS.escape(left)}"]`);
      if (b.dataset.right === left) {
        lb.classList.add('done'); b.classList.add('done'); lb.classList.remove('sel');
        matched++;
        if (matched === ex.left.length) { answer = { mistakes: [...mistakes] }; ready(true); checkBtn.click(); }
      } else {
        mistakes.add(left);
        b.classList.add('wrong');
        setTimeout(() => b.classList.remove('wrong'), 500);
      }
      left = null;
    }));
  } else if (view().querySelector('.typing')) {
    const typing = attachTyping(view().querySelector('.typing'), v => { answer = v; ready(v.trim().length > 0); });
    typing.focus();
  }

  const onKey = e => {
    if (e.target.tagName === 'INPUT' && e.key !== 'Enter') return;
    if (e.key === 'Enter') { e.preventDefault(); checkBtn.disabled || checkBtn.click(); }
    if (!checked && ex.options && /^[1-9]$/.test(e.key)) (ex.bugPick ? view().querySelector(`[data-opt="L${e.key}"]`) : view().querySelectorAll('[data-opt]')[+e.key - 1])?.click();
  };
  document.addEventListener('keydown', onKey);

  checkBtn.onclick = async () => {
    if (checked) { document.removeEventListener('keydown', onKey); return opts.next(); }
    checked = true;
    checkBtn.disabled = true;
    const ms = Math.round(performance.now() - started);
    let fb;
    if (editorRun) answer = await editorRun();
    try { fb = await opts.submit(answer, ms); } catch (e) { toast(e.message); checked = false; checkBtn.disabled = false; return; }
    const ok = fb.correct;
    let msg = '';
    if (!fb.quiet || !ok) {
      const exp = ex.type === 'match' ? '' : ex.type?.startsWith('code_')
        ? `<div>${ex.type === 'code_write' ? 'One solution' : ex.type.startsWith('code_predict') ? 'It prints' : 'Answer'}:</div>${codeBlock({ lang: ex.code?.lang || ex.editor?.lang || '', text: String(fb.expected ?? '') })}`
        : `<div>Correct answer: <strong>${esc(fb.expected)}</strong></div>`;
      const learnSide = fb.reveal?.learn;
      const translit = learnSide?.translit && state.me.settings.showTranslit ? `<div class="translit">${esc(learnSide.text)} · ${esc(learnSide.translit)}</div>` : '';
      msg = html`<div class="feedback ${ok ? 'ok' : 'no'}">
        <h3>${ok ? (fb.typo ? 'Correct — check the spelling' : 'Correct!') : 'Not quite'}</h3>
        ${!ok && fb.explanation ? `<div>${esc(fb.explanation)}</div>` : ''}
        ${fb.note ? `<div class="small">${esc(fb.note)}</div>` : ''}
        ${!ok || fb.typo || (ex.type === 'code_write' && ok) ? exp : ''}${translit}
        ${fb.retry ? '<div class="small muted">This one will come back at the end of the session.</div>' : ''}
        ${fb.reveal ? sourceLine(fb.reveal) : ''}
      </div>`;
    }
    $('#fb').innerHTML = msg;
    if (fb.quiet && ok) { document.removeEventListener('keydown', onKey); return opts.next(); }
    checkBtn.textContent = 'Continue';
    checkBtn.disabled = false;
    checkBtn.focus();
  };
}

function sourceLine(reveal) {
  const src = reveal.source;
  if (!src) return '';
  const refs = (src.refs || []).filter(r => r.url).map(r => `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.sentence ? `#${r.sentence}` : r.entry || 'source')}</a>${r.author ? ` by ${esc(r.author)}` : ''}`);
  const name = { tatoeba: 'Tatoeba', 'cc-cedict': 'CC-CEDICT', user: 'Community', 'python-docs': 'Python docs', mdn: 'MDN', 'rust-book': 'Rust docs' }[src.id] || src.id;
  return `<div class="src">Source: ${name} ${refs.join(', ')} · ${esc(reveal.license || '')}</div>`;
}

// ------------------------------------------------------------------------------ progress
routes.progress = async () => {
  await refreshMe();
  if (!state.me.activeCourse) return (location.hash = 'onboard');
  const [p, w, m] = await Promise.all([api('/progress'), api('/report/weekly'), api('/metrics')]);
  const pc = v => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
  view().innerHTML = html`
    <h1>Progress</h1>
    <div class="card"><h3>This week</h3>
      <div class="grid">
        <div><div class="prompt">${w.minutes}</div><div class="muted small">minutes</div></div>
        <div><div class="prompt">${w.activeDays}/7</div><div class="muted small">active days</div></div>
        <div><div class="prompt">${pc(w.successRate)}</div><div class="muted small">first-try success</div></div>
        <div><div class="prompt">${pc(w.retention)}</div><div class="muted small">retention (reviews ≥1 day later)</div></div>
        <div><div class="prompt">${w.newItems}</div><div class="muted small">new items</div></div>
      </div>
      <p><strong>Next focus:</strong> ${esc(w.focus.text)}</p>
    </div>
    <h2>Mastery map</h2>
    <div class="table-wrap card"><table>
      <tr><th>Skill</th><th>Recall</th><th>Seen</th><th>Due</th><th>Ability</th><th>Certainty</th></tr>
      ${p.mastery.map(s => `<tr><td>${esc(s.name)} <span class="badge">${s.cefr}</span></td><td style="min-width:120px"><div class="bar ${s.status === 'strong' ? 'good' : ''}"><i style="width:${Math.round(s.mastery * 100)}%"></i></div></td><td>${s.seen}/${s.total}</td><td>${s.due}</td><td>${s.theta.toFixed(2)}</td><td>${Math.round((1 - s.uncertainty) * 100)}%</td></tr>`).join('')}
    </table></div>
    <h2>Is personalisation working?</h2>
    <div class="card small stack">
      <div><strong>Success rate:</strong> ${pc(m.successRate.last50)} over the last 50 answers (target ${pc(m.successRate.target)}; overall ${pc(m.successRate.overall)} of ${m.successRate.n}). The engine picks easier or harder exercise types to keep you near the target.</div>
      <div><strong>Prediction check:</strong> the model predicted ${pc(m.calibration.meanPredicted)} success on average; drift correction ${m.calibration.drift}.</div>
      <div><strong>Retention:</strong> 1–3 days ${pc(m.retention['1-3d'].rate)} (n=${m.retention['1-3d'].n}) · 4–14 days ${pc(m.retention['4-14d'].rate)} (n=${m.retention['4-14d'].n}) · 15+ days ${pc(m.retention['15d+'].rate)} (n=${m.retention['15d+'].n}).</div>
      <div><strong>Time to mastery:</strong> ${m.timeToMastery.length ? m.timeToMastery.map(t => `${esc(t.skill)} ${t.days}d`).join(', ') : 'no skill at 80% recall yet'}.</div>
      <div><strong>Sessions:</strong> ${m.engagement.sessionsCompleted}/${m.engagement.sessionsStarted} completed · ${m.engagement.activeDays14} active days in the last 14.</div>
      <div><strong>Your rating:</strong> ${m.rating.average ?? '—'} / 5 (${m.rating.n} sessions).</div>
    </div>
    <p class="muted small">How it works: every answer updates an ability score per skill and a review date per item (FSRS spaced repetition). Each session is ~70% reviews that are due, ~20% new material from your next skills (your topics first), ~10% items you keep missing. See docs/ALGORITHM.md.</p>`;
};

// ------------------------------------------------------------------------------ courses
routes.courses = async () => {
  state.courses = await api('/courses');
  const sources = await api('/sources');
  const regions = ['europe', 'asia', 'africa', 'americas'];
  const enrolled = new Set(state.me.enrolled.map(e => e.courseId));
  const card = c => html`<div class="card">
      <div class="row spread"><strong>${esc(c.learnName)}</strong><span class="badge ${c.coverage}">${c.coverage}</span></div>
      <div class="muted small">from ${esc(c.fromName)} · ${c.items} items · ${c.skills} skills · ${c.type === 'code' ? 'programming' : c.mode === 'curriculum' ? 'structured' : 'auto-built'}${c.reviewed ? ` · ${c.reviewed} reviewed` : ''}</div>
      <div class="row" style="margin-top:8px">${enrolled.has(c.id)
        ? `<button class="btn small" data-act="${c.id}">${state.me.activeCourse === c.id ? 'Current course' : 'Switch to'}</button>`
        : `<button class="btn small" data-enroll="${c.id}">Start this course</button>`}</div>
    </div>`;
  const forward = state.courses.filter(c => c.from === 'eng' && c.type !== 'code');
  const reverse = state.courses.filter(c => c.learn === 'eng');
  view().innerHTML = html`
    <h1>Courses</h1>
    <p class="muted">Every course works in both directions. Coverage reflects how much open, cited material exists:
      <span class="badge full">full</span> 150+ items, <span class="badge partial">partial</span> 40+, <span class="badge thin">thin</span> fewer.</p>
    ${regions.map(r => {
      const list = forward.filter(c => c.regions.includes(r));
      return list.length ? `<h2>${r[0].toUpperCase() + r.slice(1)}</h2><div class="grid">${list.map(card).join('')}</div>` : '';
    }).join('')}
    ${state.courses.some(c => c.type === 'code') ? `<h2>Programming</h2><p class="muted small">Explained in English. Code runs in your browser, never on the server.</p><div class="grid">${state.courses.filter(c => c.type === 'code').map(card).join('')}</div>` : ''}
    <h2>Learn English from…</h2><div class="grid">${reverse.map(card).join('')}</div>
    <h2>Sources &amp; licenses</h2>
    ${sources.map(s => `<div class="card small"><strong>${esc(s.name)}</strong> · ${esc(s.license)} ${s.licenseUrl ? `(<a href="${esc(s.licenseUrl)}" target="_blank" rel="noopener">license</a>)` : ''}<br>${esc(s.attribution)}${s.url ? `<br><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>` : ''}</div>`).join('')}`;
  view().querySelectorAll('[data-act]').forEach(b => (b.onclick = async () => { await api(`/me/courses/${b.dataset.act}/activate`, { body: {} }); location.hash = 'learn'; }));
  view().querySelectorAll('[data-enroll]').forEach(b => (b.onclick = async () => {
    await api('/me/courses', { body: { courseId: b.dataset.enroll, goal: state.me.course?.goal || 'conversation', interests: state.me.course?.interests || [] } });
    await refreshMe();
    location.hash = 'placement';
  }));
};

// ------------------------------------------------------------------------------ content (CMS)
routes.content = async (pairArg) => {
  const pairs = await api('/content/pairs');
  const pairId = pairArg || (state.me.activeCourse ? pairOf(state.me.activeCourse, pairs) : pairs[0]?.id);
  const pair = pairs.find(p => p.id === pairId) || pairs[0];
  const f = routes.content.filter || (routes.content.filter = { status: '', skill: '', q: '', offset: 0 });
  const qs = new URLSearchParams({ status: f.status, skill: f.skill, q: f.q, offset: f.offset, limit: 25 });
  const list = await api(`/content/pairs/${pair.id}/items?${qs}`);
  const [a, b] = pair.id.split('-');
  view().innerHTML = html`
    <h1>Content</h1>
    <p class="muted small">Courses live in <code>content/pairs/*.json</code>. Edit, review and import here — no code changes needed. Imported items are <em>unreviewed</em> until someone checks them.</p>
    <div class="row">
      <select id="pair" style="width:auto">${pairs.map(p => `<option value="${p.id}" ${p.id === pair.id ? 'selected' : ''}>${esc(p.title)} (${p.items})</option>`).join('')}</select>
      <select id="st" style="width:auto"><option value="">all statuses</option>${['draft', 'imported', 'reviewed', 'rejected'].map(s => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="sk" style="width:auto"><option value="">all skills</option>${pair.skills.map(s => `<option value="${s.id}" ${f.skill === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <input type="text" id="q" placeholder="Search text" value="${esc(f.q)}" style="width:180px">
    </div>
    <p class="muted small">${Object.entries(pair.status).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p>
    <div class="table-wrap card"><table>
      <tr><th>${esc(langMeta(a).name)}</th><th>${esc(langMeta(b).name)}</th><th>Skill</th><th>Status</th><th>Source</th><th></th></tr>
      ${list.items.map(i => `<tr>
        <td lang="${langMeta(a).bcp47}">${esc(i.text[a])}${i.translit?.[a] ? `<div class="translit small">${esc(i.translit[a])}</div>` : ''}</td>
        <td>${esc(i.text[b])}</td><td>${esc(i.skill)}</td><td>${esc(i.reviewStatus)}</td>
        <td class="small">${(i.source?.refs || []).filter(r => r.url).slice(0, 1).map(r => `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(i.source.id)}</a>`).join('') || esc(i.source?.id)} · ${esc(i.license)}</td>
        <td style="white-space:nowrap"><button class="btn small" data-ok="${esc(i.id)}">✓</button> <button class="btn small" data-rej="${esc(i.id)}">✕</button> <button class="btn small" data-edit="${esc(i.id)}">Edit</button></td></tr>`).join('')}
    </table></div>
    <div class="row spread"><span class="muted small">${list.total} items</span>
      <div class="row"><button class="btn small" id="prev" ${f.offset ? '' : 'disabled'}>Prev</button><button class="btn small" id="next" ${f.offset + 25 < list.total ? '' : 'disabled'}>Next</button></div></div>
    <div id="editor"></div>
    <h2>Import</h2>
    <div class="card">
      <p class="small muted">CSV header: <code>id,kind,skill,${a},${b},translit,accept_${a},accept_${b},topics,cefr,difficulty,license,author,source_url</code>.
        Required: both texts, <code>skill</code>, <code>license</code>. Use <code>|</code> to separate alternatives. Rows with an existing <code>id</code> update that item (version +1).</p>
      <div class="row"><select id="fmt" style="width:auto"><option value="csv">CSV</option><option value="json">JSON</option></select><input type="file" id="file" accept=".csv,.json,text/csv,application/json"></div>
      <textarea id="data" placeholder="Paste CSV or JSON here" style="margin-top:8px"></textarea>
      <div class="actions"><button class="btn" id="validate">Validate course</button><a class="btn" href="/api/content/export/${pair.id}" download="${pair.id}.json">Export JSON</a><button class="btn primary" id="import">Import</button></div>
      <pre id="imp-out" class="small"></pre>
    </div>`;
  const reload = () => routes.content(pair.id);
  $('#pair').onchange = e => { f.offset = 0; f.skill = ''; location.hash = `content/${e.target.value}`; };
  $('#st').onchange = e => { f.status = e.target.value; f.offset = 0; reload(); };
  $('#sk').onchange = e => { f.skill = e.target.value; f.offset = 0; reload(); };
  $('#q').onchange = e => { f.q = e.target.value; f.offset = 0; reload(); };
  $('#prev').onclick = () => { f.offset = Math.max(0, f.offset - 25); reload(); };
  $('#next').onclick = () => { f.offset += 25; reload(); };
  const setStatus = async (id, reviewStatus) => {
    await api(`/content/pairs/${pair.id}/items/${encodeURIComponent(id)}`, { method: 'PUT', body: { reviewStatus } });
    toast(`Marked ${reviewStatus}`);
    reload();
  };
  view().querySelectorAll('[data-ok]').forEach(btn => (btn.onclick = () => setStatus(btn.dataset.ok, 'reviewed')));
  view().querySelectorAll('[data-rej]').forEach(btn => (btn.onclick = () => setStatus(btn.dataset.rej, 'rejected')));
  view().querySelectorAll('[data-edit]').forEach(btn => (btn.onclick = () => editItem(pair, list.items.find(i => i.id === btn.dataset.edit), reload)));
  $('#file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    $('#data').value = await file.text();
    $('#fmt').value = file.name.endsWith('.json') ? 'json' : 'csv';
  };
  $('#import').onclick = async () => {
    try {
      const r = await api('/content/import', { body: { pair: pair.id, format: $('#fmt').value, data: $('#data').value } });
      $('#imp-out').textContent = `Created ${r.created}, updated ${r.updated}${r.errors.length ? `\nErrors:\n${r.errors.map(e => `row ${e.row}: ${e.errors.join('; ')}`).join('\n')}` : ''}`;
      if (r.created + r.updated) toast('Imported');
    } catch (e) { $('#imp-out').textContent = e.message; }
  };
  $('#validate').onclick = async () => {
    const r = await api(`/content/validate/${pair.id}`);
    $('#imp-out').textContent = r.problems.length ? r.problems.slice(0, 50).map(p => `${p.id}: ${p.problem}`).join('\n') : `All ${r.items} items valid.`;
  };
};

function pairOf(courseId, pairs) {
  const [learn, , from] = courseId.split('_');
  return pairs.find(p => p.id === `${learn}-${from}` || p.id === `${from}-${learn}`)?.id || pairs[0]?.id;
}

function editItem(pair, item, done) {
  const [a, b] = pair.id.split('-');
  $('#editor').innerHTML = html`<div class="card"><h3>Edit ${esc(item.id)} <span class="muted small">v${item.version}</span></h3>
    <div class="grid">
      <label class="field"><span>${esc(langMeta(a).name)}</span><input type="text" id="e-a" value="${esc(item.text[a])}"></label>
      <label class="field"><span>${esc(langMeta(b).name)}</span><input type="text" id="e-b" value="${esc(item.text[b])}"></label>
      <label class="field"><span>Transliteration (${a})</span><input type="text" id="e-tr" value="${esc(item.translit?.[a] || '')}"></label>
      <label class="field"><span>Also accept (${b}), separated by |</span><input type="text" id="e-acc" value="${esc((item.accept?.[b] || []).slice(1).join(' | '))}"></label>
      <label class="field"><span>Skill</span><select id="e-sk">${pair.skills.map(s => `<option value="${s.id}" ${s.id === item.skill ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Topics (| separated)</span><input type="text" id="e-top" value="${esc((item.topics || []).join(' | '))}"></label>
      <label class="field"><span>Difficulty (−4 … 4)</span><input type="number" step="0.1" id="e-d" value="${item.difficulty}"></label>
      <label class="field"><span>Status</span><select id="e-st">${['draft', 'imported', 'reviewed', 'rejected'].map(s => `<option ${s === item.reviewStatus ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    </div>
    <p class="muted small">License: ${esc(item.license)} · author: ${esc(item.author)} · source: ${esc(item.source?.id)}. Editing keeps the source citation.</p>
    <div class="actions"><button class="btn danger" id="e-del">Delete</button><button class="btn" id="e-cancel">Cancel</button><button class="btn primary" id="e-save">Save</button></div></div>`;
  $('#editor').scrollIntoView({ behavior: 'smooth' });
  $('#e-cancel').onclick = () => ($('#editor').innerHTML = '');
  $('#e-del').onclick = async () => {
    await api(`/content/pairs/${pair.id}/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    toast('Deleted');
    done();
  };
  $('#e-save').onclick = async () => {
    const tb = $('#e-b').value.trim();
    const patch = {
      text: { ...item.text, [a]: $('#e-a').value.trim(), [b]: tb },
      accept: { ...item.accept, [a]: [$('#e-a').value.trim(), ...(item.accept?.[a] || []).slice(1)], [b]: [tb, ...$('#e-acc').value.split('|').map(s => s.trim()).filter(Boolean)] },
      translit: $('#e-tr').value.trim() ? { ...(item.translit || {}), [a]: $('#e-tr').value.trim() } : undefined,
      skill: $('#e-sk').value, topics: $('#e-top').value.split('|').map(s => s.trim()).filter(Boolean),
      difficulty: +$('#e-d').value, reviewStatus: $('#e-st').value,
    };
    try {
      await api(`/content/pairs/${pair.id}/items/${encodeURIComponent(item.id)}`, { method: 'PUT', body: patch });
      toast('Saved');
      done();
    } catch (e) { toast(e.message); }
  };
}

// ------------------------------------------------------------------------------ settings
routes.settings = async () => {
  await refreshMe();
  const s = state.me.settings;
  const profiles = await api('/profiles');
  const c = state.me.course;
  view().innerHTML = html`
    <h1>Settings</h1>
    <div class="card">
      <h3>Profile</h3>
      <div class="row"><label class="field" style="flex:1"><span>Name</span><input type="text" id="name" value="${esc(state.me.name)}"></label></div>
      <div class="row">
        <select id="prof" style="width:auto">${profiles.profiles.map(p => `<option value="${p.id}" ${p.id === profiles.active ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <button class="btn small" id="newprof">New profile</button>
      </div>
    </div>
    <div class="card">
      <h3>Learning</h3>
      <label class="field"><span>Daily time (minutes)</span><input type="number" min="3" max="60" id="mins" value="${s.dailyMinutes}"></label>
      <label class="field"><span>Target success rate — how hard sessions feel (${Math.round(s.targetSuccess * 100)}%)</span><input type="range" min="0.6" max="0.95" step="0.01" id="target" value="${s.targetSuccess}" style="width:100%"></label>
      <label class="field"><span>Review retention target — higher means more frequent reviews (${Math.round(s.retention * 100)}%)</span><input type="range" min="0.7" max="0.97" step="0.01" id="ret" value="${s.retention}" style="width:100%"></label>
      ${c ? html`<label class="field"><span>Goal for ${esc(courseName(c.courseId))}</span><select id="goal">${state.me.options.goals.map(g => `<option ${g === c.goal ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
      <div class="field"><span class="muted small">Topics first</span><div class="pills" id="topics">${state.me.options.topics.map(t => `<button class="pill ${c.interests.includes(t) ? 'sel' : ''}" data-topic="${t}">${t}</button>`).join('')}</div></div>` : ''}
    </div>
    <div class="card">
      <h3>Display &amp; motivation</h3>
      <label class="toggle"><input type="checkbox" id="translit" ${s.showTranslit ? 'checked' : ''}> Show transliteration (pinyin etc.)</label>
      <label class="toggle"><input type="checkbox" id="tts" ${s.tts ? 'checked' : ''}> Audio and listening exercises (uses your device's built-in voices)</label>
      <label class="toggle"><input type="checkbox" id="hearts" ${s.hearts ? 'checked' : ''}> Hearts — lose one per mistake; at zero, only review until they refill (1 every 4 h). Off by default.</label>
    </div>
    <div class="card">
      <h3>Your data</h3>
      <p class="muted small">Progress is stored locally in <code>data/learner.json</code>.</p>
      <div class="row"><a class="btn" href="/api/export" download="learner-backup.json">Export progress</a>
        <label class="btn">Import progress<input type="file" id="imp" accept=".json" hidden></label></div>
    </div>`;
  const save = async patch => {
    try { await api('/me/settings', { method: 'PUT', body: patch }); await refreshMe(); toast('Saved'); } catch (e) { toast(e.message); }
  };
  $('#name').onchange = e => save({ name: e.target.value });
  $('#mins').onchange = e => save({ dailyMinutes: +e.target.value });
  $('#target').onchange = e => save({ targetSuccess: +e.target.value }).then(routes.settings);
  $('#ret').onchange = e => save({ retention: +e.target.value }).then(routes.settings);
  for (const k of ['translit', 'tts', 'hearts']) $(`#${k}`).onchange = e => save({ [k === 'translit' ? 'showTranslit' : k]: e.target.checked });
  if (c) {
    $('#goal').onchange = e => save({ goal: e.target.value });
    view().querySelectorAll('[data-topic]').forEach(b => (b.onclick = () => {
      b.classList.toggle('sel');
      save({ interests: [...view().querySelectorAll('#topics .pill.sel')].map(x => x.dataset.topic) });
    }));
  }
  $('#prof').onchange = async e => { await api(`/profiles/${e.target.value}/activate`, { body: {} }); location.hash = 'learn'; route(); };
  $('#newprof').onclick = async () => {
    await api('/profiles', { body: { name: `Learner ${profiles.profiles.length + 1}` } });
    location.hash = 'onboard';
  };
  $('#imp').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { await api('/import', { body: JSON.parse(await f.text()) }); toast('Progress imported'); route(); } catch (err) { toast(err.message); }
  };
};

// ------------------------------------------------------------------------------ boot
(async function boot() {
  loadVoices();
  [state.languages, state.courses] = await Promise.all([api('/languages'), api('/courses')]);
  await refreshMe();
  route();
})();
