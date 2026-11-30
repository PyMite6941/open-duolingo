'use strict';
// Candidate lookups for the typing pickers (pinyin → 汉字, かな → 漢字, Latin → Hindi/Bengali words).
// Data comes from content/ime/*.json (built by tools/build_ime.py); loaded lazily, once.

const fs = require('fs');
const path = require('path');
const IME = require('./ime');

const cache = {};

function contentDir() {
  return process.env.CONTENT_DIR || path.join(__dirname, '..', '..', 'content');
}

function load(lang) {
  if (lang in cache) return cache[lang];
  const file = path.join(contentDir(), 'ime', `${lang}.json`);
  if (!fs.existsSync(file)) return (cache[lang] = null);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data.kind === 'words') {
    const byKey = new Map();
    for (const [word, count] of data.words) {
      const key = IME.scriptKey(word, lang);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push([word, count]);
    }
    const keys = [...byKey.keys()].sort();
    data.byKey = byKey;
    data.keys = keys;
  }
  return (cache[lang] = data);
}

const uniq = list => {
  const seen = new Set();
  return list.filter(c => c.text && !seen.has(c.text) && seen.add(c.text));
};

/** Longest-prefix dictionary lookup: like a real IME, pick a word and keep typing the rest. */
function prefixCandidates(index, raw, limit, strip = s => s) {
  const out = [];
  for (let n = raw.length; n > 0 && out.length < limit; n--) {
    for (const text of index[strip(raw.slice(0, n))] || []) out.push({ text, consumed: n });
  }
  return out;
}

/**
 * @param {string} lang
 * @param {string} q  cmn: pinyin letters · jpn: kana · hin/ben: Latin letters
 * @returns {{text: string, consumed: number}[]}  consumed = how many characters of q the pick replaces
 */
function candidates(lang, q, limit = 9) {
  q = String(q || '').slice(0, 40);
  if (!q) return [];
  const data = load(lang);
  if (lang === 'cmn') {
    const raw = q.toLowerCase().replace(/ü/g, 'v');
    return data ? uniq(prefixCandidates(data.index, raw, limit, s => s.replace(/'/g, ''))).slice(0, limit) : [];
  }
  if (lang === 'jpn') {
    const kana = IME.toHiragana(q);
    const found = data ? prefixCandidates(data.index, kana, limit) : [];
    return uniq([...found, { text: kana, consumed: kana.length }, { text: IME.toKatakana(kana), consumed: kana.length }]).slice(0, limit);
  }
  if (lang === 'hin' || lang === 'ben') {
    const phonetic = IME.convert(lang, 'phonetic', q, { final: true });
    const out = [];
    if (data) {
      const key = IME.looseKey(q);
      for (const [word] of (data.byKey.get(key) || []).slice().sort((a, b) => b[1] - a[1])) out.push({ text: word, consumed: q.length });
      if (out.length < limit && key.length >= 2) { // completions: words whose key starts with what's typed
        const more = [];
        let lo = 0, hi = data.keys.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (data.keys[mid] < key) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < data.keys.length && data.keys[i].startsWith(key) && more.length < 200; i++) {
          if (data.keys[i] !== key) more.push(...data.byKey.get(data.keys[i]));
        }
        more.sort((a, b) => b[1] - a[1]).forEach(([word]) => out.push({ text: word, consumed: q.length }));
      }
    }
    out.push({ text: phonetic, consumed: q.length });
    return uniq(out).slice(0, limit);
  }
  return [];
}

/** Convert a whole typed phrase in one go (terminal client): first candidate for each piece. */
function convertPhrase(lang, text) {
  if (lang === 'cmn') {
    return text.split(/(\s+)/).map(part => {
      if (!/^[a-z'üv]+$/i.test(part)) return part;
      let rest = part, out = '';
      while (rest) {
        const c = candidates('cmn', rest, 1)[0];
        if (!c) return out + rest;
        out += c.text;
        rest = rest.slice(c.consumed);
      }
      return out;
    }).join('').replace(/\s+/g, '');
  }
  if (lang === 'jpn') {
    const data = load('jpn');
    return text.split(/(\s+)/).map(part => {
      if (!/^[a-z'-]+$/i.test(part)) return part;
      // Whole words only: splitting inflected verbs greedily gives nonsense (話マス), so anything that
      // isn't a dictionary word stays in hiragana and the learner can correct it.
      const kana = IME.convert('jpn', 'romaji', part.toLowerCase(), { final: true });
      const first = data?.index[kana]?.[0];
      if (!first) return kana;
      return /^[゠-ヿ]+$/.test(first) && !kana.includes('ー') ? kana : first;
    }).join('').replace(/\s+/g, '');
  }
  if (lang === 'hin' || lang === 'ben') {
    return text.split(/(\s+)/).map(part => (/^[A-Za-z~|^]+$/.test(part) ? candidates(lang, part, 1)[0]?.text || part : part)).join('');
  }
  return IME.convertText(lang, null, text);
}

module.exports = { candidates, convertPhrase };
