'use strict';
const IME = require('./ime');
// Builds concrete exercises from content items. An exercise has a public part (sent to the
// interface) and a private `key` that only the server uses to grade.

const { predict, EXERCISE_OFFSETS } = require('./model');
const { normalize } = require('./answers');

function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let counter = 0;
const exId = () => `x${Date.now().toString(36)}${(counter++).toString(36)}`;

function canTile(course, item) {
  const toks = item.tokens?.[course.learn];
  return course.learnLang.segment !== 'none' && Array.isArray(toks) && toks.length >= 2 && toks.length <= 12;
}

const CODE_TYPES = {
  predict: ['code_predict_mc', 'code_predict'],
  fill: ['code_fill'],
  order: ['code_order'],
  bug: ['code_bug'],
  write: ['code_write'],
};

// Which exercise types are possible for this item in this course on this interface.
function availableTypes(course, item, caps = {}) {
  if (CODE_TYPES[item.kind]) {
    const t = CODE_TYPES[item.kind];
    return caps.typing === false ? t.filter(x => x !== 'code_predict') : t;
  }
  const types = ['mc_meaning', 'mc_target', 'translate_to_l1'];
  if (caps.typing !== false) types.push('translate_to_target');
  if (canTile(course, item)) {
    types.push('word_bank', 'order');
    if (item.tokens[course.learn].length >= 3) types.push('fill_blank');
  }
  if (caps.tts) types.push('listen_mc', 'listen_type');
  // translate_to_l1 needs typing too
  return caps.typing === false ? types.filter(t => !t.startsWith('translate') && t !== 'listen_type') : types;
}

// Goal-dependent nudges on exercise-type choice (in logits added to the selection score).
const GOAL_BIAS = {
  conversation: { translate_to_target: 0.15, word_bank: 0.1, order: 0.1 },
  travel: { mc_target: 0.1, word_bank: 0.1 },
  reading: { mc_meaning: 0.1, translate_to_l1: 0.15, fill_blank: 0.1 },
  media: { listen_mc: 0.2, listen_type: 0.15 },
  exam: { translate_to_target: 0.1, fill_blank: 0.1, order: 0.1 },
};

// Pick the exercise type whose predicted success is closest to the learner's target rate.
function chooseType(course, learnerCourse, item, { target = 0.82, caps = {}, isNew = false, goal } = {}) {
  const types = availableTypes(course, item, caps);
  if (isNew) return types.includes('mc_meaning') ? 'mc_meaning' : types[0]; // first exposure = recognition
  let best = null;
  for (const t of types) {
    const p = predict(learnerCourse, item, t);
    const score = -Math.abs(p - target) + (GOAL_BIAS[goal]?.[t] || 0);
    if (!best || score > best.score) best = { type: t, p, score };
  }
  return best.type;
}

function distractors(course, item, field, lang, n, rng) {
  const want = normalize(item.text[lang], lang);
  const accepted = new Set((item.accept?.[lang] || []).map(a => normalize(a, lang)));
  const pool = course.items.filter(o => o.id !== item.id && o.kind === item.kind && o.text[lang]);
  const same = shuffle(pool.filter(o => o.skill === item.skill), rng);
  const other = shuffle(pool.filter(o => o.skill !== item.skill), rng);
  const out = [], seen = new Set([want]);
  for (const o of [...same, ...other]) {
    const t = normalize(o.text[lang], lang);
    if (seen.has(t) || accepted.has(t)) continue;
    seen.add(t);
    out.push(o);
    if (out.length >= n) break;
  }
  return out;
}

// Stored transliteration (pinyin, curated) wins; otherwise a generated one for scripts that have a
// reliable scheme (Cyrillic, Greek, Devanagari, Bengali, Hangul). None for Arabic/Persian/Thai/Japanese.
function translitFor(course, item, lang) {
  return item.translit?.[lang] || IME.romanize(lang, item.text[lang]) || undefined;
}

function textCard(course, item, lang) {
  return { text: item.text[lang], lang, translit: translitFor(course, item, lang) };
}

function mc(course, item, type, rng) {
  const showLang = type === 'mc_target' ? course.from : course.learn;
  const optLang = type === 'mc_target' ? course.learn : course.from;
  const wrong = distractors(course, item, 'text', optLang, 3, rng);
  const options = shuffle([item, ...wrong], rng).map((o, i) => ({ id: `o${i}`, ...textCard(course, o, optLang), _correct: o.id === item.id }));
  const correctId = options.find(o => o._correct).id;
  options.forEach(o => delete o._correct);
  const listen = type === 'listen_mc';
  return {
    instruction: listen ? 'Listen and choose the meaning' : type === 'mc_target' ? `Choose the ${course.learnLang.name}` : 'Choose the meaning',
    prompt: listen ? null : textCard(course, item, showLang),
    audio: listen ? { text: item.text[course.learn], bcp47: course.learnLang.bcp47 } : undefined,
    options,
    key: { kind: 'choice', optionId: correctId, display: item.text[optLang] },
  };
}

function tileExercise(course, item, type, rng) {
  const toks = item.tokens[course.learn];
  const joiner = course.learnLang.segment === 'space' ? ' ' : '';
  let tiles = [...toks];
  if (type === 'word_bank') {
    const extra = distractors(course, item, 'tokens', course.learn, 6, rng)
      .flatMap(o => o.tokens?.[course.learn] || [])
      .filter(t => !toks.includes(t));
    tiles = tiles.concat(shuffle([...new Set(extra)], rng).slice(0, Math.min(3, Math.ceil(toks.length / 2))));
  }
  return {
    instruction: type === 'order' ? 'Put the words in order' : 'Build the translation',
    prompt: textCard(course, item, course.from),
    tiles: shuffle(tiles, rng),
    joiner,
    key: { kind: 'text', lang: course.learn, accepted: item.accept?.[course.learn] || [item.text[course.learn]],
      display: item.text[course.learn], translit: translitFor(course, item, course.learn), allowTypos: false },
  };
}

function fillBlank(course, item, rng) {
  const toks = item.tokens[course.learn];
  // Blank the longest token (most content-bearing), ties -> first.
  let idx = 0;
  toks.forEach((t, i) => { if (t.length > toks[idx].length) idx = i; });
  const answer = toks[idx];
  const pool = [...new Set(course.items.flatMap(o => (o.id !== item.id ? o.tokens?.[course.learn] || [] : [])))]
    .filter(t => t !== answer && Math.abs(t.length - answer.length) <= 2);
  const wrong = shuffle(pool, rng).slice(0, 3);
  const options = shuffle([answer, ...wrong], rng).map((t, i) => ({ id: `o${i}`, text: t, lang: course.learn }));
  const joiner = course.learnLang.segment === 'space' ? ' ' : '';
  return {
    instruction: 'Fill in the blank',
    prompt: { text: toks.map((t, i) => (i === idx ? '____' : t)).join(joiner), lang: course.learn },
    hint: textCard(course, item, course.from),
    options,
    key: { kind: 'choice', optionId: options.find(o => o.text === answer).id, display: item.text[course.learn] },
  };
}

function typed(course, item, type) {
  const toTarget = type === 'translate_to_target' || type === 'listen_type';
  const answerLang = toTarget ? course.learn : course.from;
  const listen = type === 'listen_type';
  return {
    instruction: listen ? 'Type what you hear' : `Write this in ${(toTarget ? course.learnLang : course.fromLang).name}`,
    prompt: listen ? null : textCard(course, item, toTarget ? course.from : course.learn),
    audio: listen ? { text: item.text[course.learn], bcp47: course.learnLang.bcp47 } : undefined,
    answerLang,
    key: { kind: 'text', lang: answerLang, accepted: item.accept?.[answerLang] || [item.text[answerLang]],
      display: item.text[answerLang], translit: toTarget ? translitFor(course, item, course.learn) : undefined },
  };
}

// ---- programming exercises. `code` is shown as a block; options/tiles are monospace.
function codeBody(course, item, type, rng) {
  const lang = course.learn;
  const c = item.code;
  const block = text => ({ lang, text });
  if (type === 'code_predict_mc' || type === 'code_predict') {
    const base = { instruction: 'What does this program print?', code: block(c.source) };
    if (type === 'code_predict') {
      return { ...base, answerKind: 'output', key: { kind: 'output', accepted: [c.output], display: c.output, note: c.explain } };
    }
    const pool = c.wrong.length >= 2 ? c.wrong : c.wrong.concat(distractors(course, item, 'code', lang, 6, rng)
      .filter(o => o.kind === 'predict').map(o => o.code.output).filter(o => o !== c.output));
    const opts = shuffle([c.output, ...shuffle([...new Set(pool)], rng).slice(0, 3)], rng).map((t, i) => ({ id: `o${i}`, text: t, mono: true }));
    return { ...base, options: opts, key: { kind: 'choice', optionId: opts.find(o => o.text === c.output).id, display: c.output, note: c.explain } };
  }
  if (type === 'code_fill') {
    const opts = shuffle([c.answer, ...shuffle(c.wrong, rng).slice(0, 3)], rng).map((t, i) => ({ id: `o${i}`, text: t, mono: true }));
    return { instruction: 'Fill in the blank', prompt: { text: item.text.eng, lang: course.from }, code: block(c.source), options: opts,
      key: { kind: 'choice', optionId: opts.find(o => o.text === c.answer).id, display: item.text[lang] } };
  }
  if (type === 'code_order') {
    return { instruction: 'Put the lines in order', prompt: { text: item.text.eng, lang: course.from }, tiles: shuffle(c.lines, rng), joiner: '\n', codeLines: true,
      key: { kind: 'lines', accepted: [c.lines.join('\n'), ...c.alt], display: c.lines.join('\n') } };
  }
  if (type === 'code_bug') {
    const opts = c.lines.map((t, i) => ({ id: `L${i + 1}`, text: t, mono: true, line: i + 1 })).filter(o => o.text.trim());
    return { instruction: 'Which line has the bug?', prompt: { text: item.text.eng, lang: course.from }, code: block(c.lines.join('\n')), options: opts, bugPick: true,
      key: { kind: 'choice', optionId: `L${c.bug}`, display: `Line ${c.bug}: ${c.fix.trim()}`, note: c.why } };
  }
  // code_write: tests go to the browser, which runs them; the server keeps the reference solution.
  return { instruction: 'Write the code', prompt: { text: item.text.eng, lang: course.from }, editor: { lang, starter: c.starter || '' }, tests: c.tests,
    key: { kind: 'code', lang, accepted: c.accept, display: c.solution } };
}

function build(course, item, type, rng = Math.random, meta = {}) {
  let body;
  if (type.startsWith('code_')) {
    body = codeBody(course, item, type, rng);
    return { id: exId(), type, itemId: item.id, skill: item.skill, kind: item.kind, ...meta, ...body,
      reveal: { learn: { text: item.text[course.learn], lang: course.learn }, from: { text: item.text.eng, lang: course.from }, source: item.source, license: item.license } };
  }
  if (type === 'mc_meaning' || type === 'mc_target' || type === 'listen_mc') body = mc(course, item, type, rng);
  else if (type === 'word_bank' || type === 'order') body = tileExercise(course, item, type, rng);
  else if (type === 'fill_blank') body = fillBlank(course, item, rng);
  else body = typed(course, item, type);
  return { id: exId(), type, itemId: item.id, skill: item.skill, kind: item.kind, ...meta, ...body,
    reveal: { learn: textCard(course, item, course.learn), from: textCard(course, item, course.from), source: item.source, license: item.license } };
}

// Matching: several word items at once; each pair is graded separately.
function buildMatch(course, items, rng = Math.random, meta = {}) {
  const left = shuffle(items.map(i => ({ id: i.id, ...textCard(course, i, course.learn) })), rng);
  const right = shuffle(items.map(i => ({ id: i.id, ...textCard(course, i, course.from) })), rng);
  return { id: exId(), type: 'match', itemIds: items.map(i => i.id), skill: items[0].skill, kind: 'word', ...meta,
    instruction: 'Match the pairs', left, right, key: { kind: 'match' } };
}

function publicView(ex) {
  if (!ex) return ex;
  const { key, reveal, ...pub } = ex;
  return pub;
}

module.exports = { build, buildMatch, chooseType, availableTypes, publicView, shuffle, EXERCISE_OFFSETS };
