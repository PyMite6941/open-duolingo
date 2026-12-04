'use strict';
// Answer checking and error classification. Shared by every interface — the server is the only
// place answers are graded.

const IME = require('./ime');

const PUNCT = /[\s.,!?;:"'“”‘’«»()[\]{}…。，！？；：、「」『』（）《》〈〉·\-—–¿¡]+/gu;
const NO_SPACE_LANGS = new Set(['cmn', 'jpn', 'tha']);

function stripMarks(s) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
}

// Spelling variants that mean the same thing, so a learner isn't marked wrong for them.
const VARIANTS = {
  vie: t => IME.vnCanonical(t), // hoà = hòa
  hin: t => t.replace(/़/g, '').replace(/ँ/g, 'ं').replace(/[ङञणनम]्(?=[क-ह])/g, 'ं'), // हिन्दी = हिंदी, ज़ = ज
  ben: t => t.replace(/়/g, '').replace(/[ঙঞণনম]্(?=[ক-হ])/g, 'ং'),
  ara: t => t.replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك'), // vowel marks optional
  pes: t => t.replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/‌/g, ''),
};

function normalize(text, lang) {
  let t = String(text || '').normalize('NFKC').toLowerCase().replace(/’/g, "'");
  t = t.replace(PUNCT, ' ').trim().replace(/\s+/g, ' ');
  if (VARIANTS[lang]) t = VARIANTS[lang](t);
  if (NO_SPACE_LANGS.has(lang)) t = t.replace(/ /g, '');
  return t;
}

const MARKED_SCRIPTS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\s\d'-]*$/u;
const looseLatin = s => stripMarks(String(s).toLowerCase()).replace(/[^a-z]/g, '');

function tokens(text, lang) {
  const n = normalize(text, lang);
  if (!n) return [];
  return NO_SPACE_LANGS.has(lang) ? [...n] : n.split(' ');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function typoAllowance(len) {
  return len >= 10 ? 2 : len >= 4 ? 1 : 0;
}

const sorted = arr => [...arr].sort().join('\u0000');

function classify(answerToks, expectedToks) {
  if (!answerToks.length) return 'blank';
  if (sorted(answerToks) === sorted(expectedToks)) return 'word_order';
  const a = new Set(answerToks), e = new Set(expectedToks);
  const missing = [...e].filter(t => !a.has(t));
  const extra = [...a].filter(t => !e.has(t));
  if (missing.length && !extra.length) return 'missing_word';
  if (extra.length && !missing.length) return 'extra_word';
  if (missing.length === 1 && extra.length === 1) return 'wrong_word';
  return 'meaning';
}

/**
 * Grade a free-text answer.
 * @param {string} answer
 * @param {string[]} accepted  every acceptable answer (first = canonical)
 * @param {string} lang        language of the answer
 * @param {object} opts        { translit: pinyin etc. for the target, allowTypos }
 * @returns {{correct, typo, errorType, closest}}
 */
function checkText(answer, accepted, lang, opts = {}) {
  const ans = normalize(answer, lang);
  const variants = accepted.filter(Boolean);
  let best = { dist: Infinity, text: variants[0] || '' };
  for (const v of variants) {
    const nv = normalize(v, lang);
    if (nv === ans) return { correct: true, typo: false, errorType: null, closest: v };
    const d = levenshtein(ans, nv);
    if (d < best.dist) best = { dist: d, text: v };
  }

  // Right letters, missing or wrong accents (é/e, ё/е, ά/α): accepted, flagged like a typo.
  if (ans) {
    for (const v of variants) {
      const nv = normalize(v, lang);
      if (MARKED_SCRIPTS.test(nv) && stripMarks(nv) === stripMarks(ans)) {
        return { correct: true, typo: true, errorType: null, closest: v, typoNote: 'Accepted — check the accents.' };
      }
    }
  }

  // Answer typed in Latin letters for a language written in another script (privet, annyeonghaseyo, namaste):
  // accepted so beginners aren't blocked, but scheduled like a typo so writing the script still pays off.
  if (lang !== 'cmn' && opts.translit && ans && /^[a-z' -]+$/.test(stripMarks(ans))) {
    const target = variants[0];
    const roman = looseLatin(opts.translit), typed = looseLatin(ans);
    const indic = (lang === 'hin' || lang === 'ben') && variants.some(v => IME.scriptKey(v.replace(PUNCT, ''), lang) === IME.looseKey(ans));
    if (indic || typed === roman || (roman.length >= 4 && levenshtein(typed, roman) <= typoAllowance(roman.length))) {
      return { correct: true, typo: true, errorType: null, closest: target, romanized: true, typoNote: `Accepted in Latin letters. Written: ${target}` };
    }
  }

  // Romanisation (e.g. pinyin) for a target written in another script: accept with or without tones.
  if (lang === 'cmn' && opts.translit && ans) {
    const tl = normalize(opts.translit, 'eng').replace(/ /g, '');
    const a = ans.replace(/ /g, '');
    if (a === tl) return { correct: true, typo: false, errorType: null, closest: variants[0] };
    if (stripMarks(a) === stripMarks(tl)) {
      // No tone marks at all = accepted (keyboards); wrong tone marks = a tone error.
      if (a === stripMarks(a)) return { correct: true, typo: false, errorType: null, closest: variants[0], note: 'Accepted without tone marks.' };
      return { correct: false, typo: false, errorType: 'tone', closest: variants[0] };
    }
  }

  const canonical = normalize(best.text, lang);
  if (opts.allowTypos !== false && !NO_SPACE_LANGS.has(lang) && best.dist <= typoAllowance(canonical.length)) {
    return { correct: true, typo: true, errorType: null, closest: best.text };
  }
  return { correct: false, typo: false, errorType: classify(tokens(answer, lang), tokens(best.text, lang)), closest: best.text };
}

const EXPLANATIONS = {
  blank: 'No answer was given.',
  word_order: 'All the right words, but in the wrong order.',
  missing_word: 'Part of the answer is missing.',
  extra_word: 'The answer has an extra word that does not belong.',
  wrong_word: 'One word is different from the expected answer.',
  tone: 'The syllables are right but at least one tone mark is wrong.',
  wrong_choice: 'That option does not match.',
  meaning: 'The meaning is different from the expected answer.',
  typo: 'Accepted — watch the spelling.',
  wrong_output: 'The program prints something different.',
  wrong_order: 'Those lines would not run in that order.',
  tests_failed: 'The code does not pass the tests yet.',
};

module.exports = { normalize, tokens, checkText, classify, levenshtein, stripMarks, EXPLANATIONS, NO_SPACE_LANGS };
