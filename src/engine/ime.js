/*
 * ime.js — typing in other writing systems. One file, used in two places:
 *   - the server (require): romanising answers and prompts, converting tux input;
 *   - the browser (served at /ime.js, global `IME`): live conversion while typing, on-screen keyboards.
 *
 * Every method converts a "buffer" of raw keys typed since the last commit (space, punctuation)
 * into script. Conversion is pure and stateless, so backspace just shortens the buffer.
 * Dictionary-backed pickers (pinyin → 汉字, かな → 漢字) live on the server: /api/ime/:lang?q=.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IME = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------ helpers
  const upperFirst = (src, out) => (src && src[0] !== src[0].toLowerCase() ? out.charAt(0).toUpperCase() + out.slice(1) : out);

  /** Longest-match transliteration, case-insensitive with case carried over. */
  function greedy(table) {
    const max = Math.max(...Object.keys(table).map(k => k.length));
    return function (text) {
      let out = '';
      for (let i = 0; i < text.length;) {
        let hit = false;
        for (let n = Math.min(max, text.length - i); n > 0; n--) {
          const chunk = text.slice(i, i + n);
          const v = table[chunk.toLowerCase()];
          if (v !== undefined) { out += upperFirst(chunk, v); i += n; hit = true; break; }
        }
        if (!hit) out += text[i++];
      }
      return out;
    };
  }

  /** Physical keyboard layout: one key → one character, shifted keys listed explicitly or by case. */
  function layout(map) {
    return text => [...text].map(ch => {
      if (map[ch] !== undefined) return map[ch];
      const lo = ch.toLowerCase();
      if (lo !== ch && map[lo] !== undefined) return map[lo].toUpperCase();
      return ch;
    }).join('');
  }

  // ------------------------------------------------------------------ Cyrillic
  const RUS_PHONETIC = {
    shch: 'щ', sch: 'щ', yo: 'ё', jo: 'ё', zh: 'ж', kh: 'х', ch: 'ч', sh: 'ш', yu: 'ю', ju: 'ю', ya: 'я', ja: 'я', "e'": 'э',
    a: 'а', b: 'б', v: 'в', g: 'г', d: 'д', e: 'е', z: 'з', i: 'и', j: 'й', y: 'ы', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о',
    p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', f: 'ф', h: 'х', x: 'х', c: 'ц', w: 'в', "''": 'ъ', '#': 'ъ', "'": 'ь',
  };
  const UKR_PHONETIC = {
    shch: 'щ', zh: 'ж', kh: 'х', ch: 'ч', sh: 'ш', yu: 'ю', ju: 'ю', ya: 'я', ja: 'я', ye: 'є', je: 'є', yi: 'ї', ji: 'ї',
    a: 'а', b: 'б', v: 'в', h: 'г', g: 'ґ', d: 'д', e: 'е', z: 'з', y: 'и', i: 'і', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н',
    o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', f: 'ф', x: 'х', c: 'ц', w: 'в', "''": 'ʼ', "'": 'ь',
  };
  const RUS_LAYOUT = {
    q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
    a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
    z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'ё',
    '{': 'Х', '}': 'Ъ', ':': 'Ж', '"': 'Э', '<': 'Б', '>': 'Ю', '~': 'Ё', '/': '.', '?': ',',
  };
  const UKR_LAYOUT = Object.assign({}, RUS_LAYOUT, {
    s: 'і', ']': 'ї', "'": 'є', '`': 'ʼ', '\\': 'ґ', '}': 'Ї', '"': 'Є', '|': 'Ґ', '~': 'ʼ',
  });

  // ------------------------------------------------------------------ Greek (standard layout, ; = accent dead key)
  const GREEK_LAYOUT = {
    w: 'ς', e: 'ε', r: 'ρ', t: 'τ', y: 'υ', u: 'θ', i: 'ι', o: 'ο', p: 'π', a: 'α', s: 'σ', d: 'δ', f: 'φ', g: 'γ',
    h: 'η', j: 'ξ', k: 'κ', l: 'λ', z: 'ζ', x: 'χ', c: 'ψ', v: 'ω', b: 'β', n: 'ν', m: 'μ', q: ';',
  };
  const TONOS = { α: 'ά', ε: 'έ', η: 'ή', ι: 'ί', ο: 'ό', υ: 'ύ', ω: 'ώ', Α: 'Ά', Ε: 'Έ', Η: 'Ή', Ι: 'Ί', Ο: 'Ό', Υ: 'Ύ', Ω: 'Ώ' };
  const DIALYTIKA = { ι: 'ϊ', υ: 'ϋ', Ι: 'Ϊ', Υ: 'Ϋ' };
  const greekKey = layout(GREEK_LAYOUT);
  function greek(text, final) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if ((ch === ';' || ch === ':') && i + 1 < text.length) {
        const v = greekKey(text[i + 1]);
        const table = ch === ';' ? TONOS : DIALYTIKA;
        if (table[v]) { out += table[v]; i++; continue; }
      }
      if ((ch === ';' || ch === ':') && i === text.length - 1 && !final) { out += ch === ';' ? '´' : '¨'; continue; }
      out += greekKey(ch);
    }
    return final ? out.replace(/σ(?=$|[^\p{L}])/gu, 'ς') : out;
  }

  // ------------------------------------------------------------------ Devanagari / Bengali (ITRANS-style)
  const DV_VOWELS = [ // [keys, independent, matra]
    ['aa', 'आ', 'ा'], ['A', 'आ', 'ा'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ii', 'ई', 'ी'], ['ee', 'ई', 'ी'], ['I', 'ई', 'ी'],
    ['uu', 'ऊ', 'ू'], ['oo', 'ऊ', 'ू'], ['U', 'ऊ', 'ू'], ['RRi', 'ऋ', 'ृ'], ['Ri', 'ऋ', 'ृ'],
    ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
  ];
  const DV_CONS = [
    ['ksh', 'क्ष'], ['kSh', 'क्ष'], ['GY', 'ज्ञ'], ['chh', 'छ'], ['Ch', 'छ'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'],
    ['Th', 'ठ'], ['Dh', 'ढ'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['Sh', 'ष'], ['sh', 'श'], ['~N', 'ङ'], ['~n', 'ञ'],
    ['Rh', 'ढ़'], ['R', 'ड़'], ['k', 'क'], ['g', 'ग'], ['c', 'च'], ['j', 'ज'], ['T', 'ट'], ['D', 'ड'], ['N', 'ण'], ['t', 'त'], ['d', 'द'],
    ['n', 'न'], ['p', 'प'], ['f', 'फ़'], ['b', 'ब'], ['m', 'म'], ['y', 'य'], ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'],
    ['s', 'स'], ['h', 'ह'], ['z', 'ज़'], ['q', 'क़'], ['x', 'क्ष'],
  ];
  const DV_SIGNS = [['.N', 'ँ'], ['.n', 'ं'], ['M', 'ं'], ['H', 'ः'], ['.h', '्'], ['||', '॥'], ['|', '।'], ['OM', 'ॐ']];
  const VIRAMA = '्';
  function matchList(list, text, i) {
    for (const entry of list) if (text.startsWith(entry[0], i)) return entry;
    return null;
  }
  const byLen = list => list.slice().sort((a, b) => b[0].length - a[0].length);
  const DV_V = byLen(DV_VOWELS), DV_C = byLen(DV_CONS), DV_S = byLen(DV_SIGNS);
  function devanagari(text) {
    let out = '', bareCons = false;
    for (let i = 0; i < text.length;) {
      let m;
      if ((m = matchList(DV_C, text, i))) {
        if (bareCons) out += VIRAMA;
        out += m[1]; bareCons = true; i += m[0].length; continue;
      }
      if ((m = matchList(DV_V, text, i))) {
        out += bareCons ? m[2] : m[1]; bareCons = false; i += m[0].length; continue;
      }
      if ((m = matchList(DV_S, text, i))) {
        out += m[1]; bareCons = false; i += m[0].length; continue;
      }
      out += text[i++]; bareCons = false;
    }
    return out; // a final bare consonant keeps its inherent vowel (Hindi drops it in speech anyway)
  }
  const BN_FIX = { 'व': 'ব', 'ॐ': 'ওঁ' };
  const toBengali = s => [...s].map(ch => {
    if (BN_FIX[ch]) return BN_FIX[ch];
    const c = ch.codePointAt(0);
    return c >= 0x0900 && c <= 0x097f && c !== 0x0964 && c !== 0x0965 ? String.fromCodePoint(c + 0x80) : ch;
  }).join('');
  const fromBengali = s => [...s].map(ch => {
    const c = ch.codePointAt(0);
    return c >= 0x0980 && c <= 0x09ff ? String.fromCodePoint(c - 0x80) : ch;
  }).join('');

  // Romanising Devanagari (for display + accepting romanised answers). Simple, schwa dropped at word end.
  const DV_ROMAN = {};
  for (const [k, ind, mat] of DV_VOWELS) { if (!DV_ROMAN[ind]) DV_ROMAN[ind] = k.toLowerCase(); if (mat && !DV_ROMAN[mat]) DV_ROMAN[mat] = k.toLowerCase(); }
  for (const [k, v] of DV_CONS) if (!DV_ROMAN[v] && [...v].length <= 2) DV_ROMAN[v] = k.toLowerCase();
  Object.assign(DV_ROMAN, { 'आ': 'aa', 'ा': 'aa', 'ई': 'ii', 'ी': 'ii', 'ऊ': 'uu', 'ू': 'uu', 'ं': 'n', 'ँ': 'n', 'ः': 'h', 'ऑ': 'o', 'ॉ': 'o', 'ऍ': 'e', 'ॅ': 'e', '़': '', '।': '.', 'य़': 'y' });
  const DV_CONS_SET = new Set(DV_CONS.map(c => c[1]).filter(c => [...c].length === 1).concat(['क़', 'ख़', 'ग़', 'ज़', 'ड़', 'ढ़', 'फ़', 'य़']));
  function romanizeDevanagari(text) {
    const s = text.normalize('NFC');
    let out = '';
    const chars = [...s];
    for (let i = 0; i < chars.length; i++) {
      let ch = chars[i];
      if (chars[i + 1] === '़') { ch += '़'; i++; }
      const isCons = DV_CONS_SET.has(ch) || DV_CONS_SET.has(ch.normalize('NFD')[0]);
      if (isCons) {
        out += DV_ROMAN[ch] ?? DV_ROMAN[ch[0]] ?? ch;
        const next = chars[i + 1];
        if (next === VIRAMA) { i++; continue; }
        const isMatra = next && /[ा-ौॢॣ]/.test(next);
        const wordEnd = !next || /[\s.,!?।]/.test(next);
        if (!isMatra && !wordEnd && !/[ँ-ः]/.test(next)) out += 'a';
        else if (/[ँ-ः]/.test(next || '')) out += 'a';
        continue;
      }
      out += DV_ROMAN[ch] ?? ch;
    }
    return out;
  }

  /*
   * Loose phonetic key for Hindi/Bengali words, so typed Latin can find the real spelling in a word list
   * even though Latin input can't show which vowels are silent (bolte → बोलते, not बोल्ते).
   * Short "a" is dropped except word-initially, long/short vowels merge, doubled letters collapse.
   */
  function looseKey(latin) {
    let k = latin.toLowerCase().replace(/[^a-z]/g, '')
      .replace(/chh/g, 'ch').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/x/g, 'ksh')
      .replace(/ai/g, 'e').replace(/au/g, 'o').replace(/ee|ii/g, 'i').replace(/oo|uu/g, 'u').replace(/ri/g, 'r');
    k = k[0] ? k[0] + k.slice(1).replace(/a/g, '') : k;
    return k.replace(/(.)+/g, '$1');
  }
  const DV_KEY = {
    'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o',
    'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o',
    'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', '़': '',
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'ch', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
    'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ॐ': 'om',
  };
  /** Same key, computed from a Devanagari (or Bengali) word. */
  function scriptKey(word, lang) {
    const dv = lang === 'ben' ? fromBengali(word) : word;
    let latin = '';
    for (const ch of dv.normalize('NFD')) latin += DV_KEY[ch] ?? (/[a-z]/i.test(ch) ? ch : '');
    return looseKey(latin);
  }

  // ------------------------------------------------------------------ Korean (2-set / dubeolsik)
  const KO_KEYS = {
    q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ',
    a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ',
    z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ',
    Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ',
  };
  const KO_REVERSE = Object.fromEntries(Object.entries(KO_KEYS).map(([k, v]) => [v, k]));
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const VCOMB = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
  const CCOMB = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
  const CSPLIT = Object.fromEntries(Object.entries(CCOMB).map(([k, v]) => [v, [...k]]));
  const isVowel = j => JUNG.includes(j);
  function composeHangul(jamo) {
    let out = '', cho = null, jung = null, jong = null;
    const flush = () => {
      if (cho && jung) out += String.fromCharCode(0xac00 + (CHO.indexOf(cho) * 21 + JUNG.indexOf(jung)) * 28 + JONG.indexOf(jong || ''));
      else out += (cho || '') + (jung || '');
      cho = jung = jong = null;
    };
    for (const j of jamo) {
      if (!CHO.includes(j) && !isVowel(j) && !JONG.includes(j)) { flush(); out += j; continue; }
      if (isVowel(j)) {
        if (jong) {
          const [keep, move] = CSPLIT[jong] || [null, jong];
          if (CHO.includes(move)) { jong = keep; const c = move; flush(); cho = c; jung = j; continue; }
        }
        if (jung && !jong && VCOMB[jung + j]) { jung = VCOMB[jung + j]; continue; }
        if (cho && !jung) { jung = j; continue; }
        flush(); jung = j; continue;
      }
      // consonant
      if (cho && jung && !jong && JONG.includes(j)) { jong = j; continue; }
      if (jong && CCOMB[jong + j]) { jong = CCOMB[jong + j]; continue; }
      flush(); cho = j;
    }
    flush();
    return out;
  }
  const korean = text => composeHangul([...text].map(ch => KO_KEYS[ch] || KO_KEYS[ch.toLowerCase()] || ch));

  const RR_CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  const RR_JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  const RR_JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
  function romanizeHangul(text) {
    return [...text].map(ch => {
      const c = ch.charCodeAt(0) - 0xac00;
      if (c < 0 || c > 11171) return ch;
      return RR_CHO[Math.floor(c / 588)] + RR_JUNG[Math.floor((c % 588) / 28)] + RR_JONG[c % 28];
    }).join('');
  }

  // ------------------------------------------------------------------ Japanese (romaji → kana)
  const KANA = {
    a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
    ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ', kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
    sa: 'さ', shi: 'し', si: 'し', su: 'す', se: 'せ', so: 'そ', sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
    ta: 'た', chi: 'ち', ti: 'ち', tsu: 'つ', tu: 'つ', te: 'て', to: 'と', cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
    na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の', nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
    ha: 'は', hi: 'ひ', fu: 'ふ', hu: 'ふ', he: 'へ', ho: 'ほ', hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ', fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
    ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も', mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
    ya: 'や', yu: 'ゆ', yo: 'よ',
    ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ', rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
    wa: 'わ', wo: 'を', wi: 'うぃ', we: 'うぇ',
    ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご', gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
    za: 'ざ', ji: 'じ', zi: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ', ja: 'じゃ', ju: 'じゅ', jo: 'じょ', je: 'じぇ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ',
    da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど', dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
    ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ', bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
    pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ', pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
    va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
    xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ', la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
    xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ', xtu: 'っ', xtsu: 'っ', ltu: 'っ',
    nn: 'ん', "n'": 'ん', '-': 'ー', ',': '、', '.': '。', '[': '「', ']': '」',
  };
  const KANA_MAX = 4;
  function romajiToKana(text, final) {
    const s = text.toLowerCase();
    let out = '';
    for (let i = 0; i < s.length;) {
      const c = s[i], next = s[i + 1];
      if (c === next && /[bcdfghjkmpqrstvwxyz]/.test(c)) { out += 'っ'; i++; continue; } // doubled consonant
      if (c === 'n' && next === 'n') { out += 'ん'; i += /[aiueo]/.test(s[i + 2] || '') ? 1 : 2; continue; } // konnichiha → こんにちは
      if (c === 'n' && next && !/[aiueoy']/.test(next)) { out += 'ん'; i++; continue; }
      if (c === 'n' && !next && final) { out += 'ん'; i++; continue; }
      let hit = false;
      for (let n = Math.min(KANA_MAX, s.length - i); n > 0; n--) {
        const v = KANA[s.slice(i, i + n)];
        if (v) { out += v; i += n; hit = true; break; }
      }
      if (!hit) out += s[i++];
    }
    return out;
  }
  const toKatakana = s => s.replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  const toHiragana = s => s.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  const KANA_REVERSE = {};
  for (const [k, v] of Object.entries(KANA)) if (!KANA_REVERSE[v] || k.length < KANA_REVERSE[v].length) KANA_REVERSE[v] = k;
  Object.assign(KANA_REVERSE, { 'し': 'shi', 'ち': 'chi', 'つ': 'tsu', 'ふ': 'fu', 'じ': 'ji', 'ん': "n'", 'を': 'wo' });
  /** Kana back to romaji (used to put unconverted kana back into the typing buffer). */
  function kanaToRomaji(kana) {
    const s = toHiragana(kana);
    let out = '';
    for (let i = 0; i < s.length;) {
      if (s[i] === 'っ' && i + 1 < s.length) {
        const r = KANA_REVERSE[s.slice(i + 1, i + 3)] || KANA_REVERSE[s[i + 1]] || '';
        out += r[0] || ''; i++; continue;
      }
      const two = KANA_REVERSE[s.slice(i, i + 2)];
      if (two && s.length - i >= 2) { out += two; i += 2; continue; }
      out += KANA_REVERSE[s[i]] || s[i]; i++;
    }
    return out;
  }

  // ------------------------------------------------------------------ Vietnamese (Telex)
  const TONE_KEYS = { s: '́', f: '̀', r: '̉', x: '̃', j: '̣' };
  const TONE_RE = /[̣̀́̃̉]/g;
  const VOWEL_BASE = /[aeiouyAEIOUY]/;
  function vnLetters(word) { // NFD letters: [{base, marks}]
    const out = [];
    for (const ch of word.normalize('NFD')) {
      if (/\p{M}/u.test(ch) && out.length) out[out.length - 1].marks += ch;
      else out.push({ base: ch, marks: '' });
    }
    return out;
  }
  const vnJoin = letters => letters.map(l => l.base + l.marks).join('').normalize('NFC');
  function placeTone(letters, tone) {
    letters.forEach(l => { l.marks = l.marks.replace(TONE_RE, ''); });
    if (!tone) return;
    let start = 0;
    const lower = letters.map(l => l.base.toLowerCase()).join('');
    if (/^(qu|gi)[aeiouy]/.test(lower)) start = 2;
    const idx = [];
    for (let i = start; i < letters.length; i++) if (VOWEL_BASE.test(letters[i].base)) idx.push(i); else if (idx.length) break;
    if (!idx.length) return;
    const hasModified = idx.filter(i => /[̛̂̆]/.test(letters[i].marks));
    let target;
    if (hasModified.length) target = hasModified[hasModified.length - 1];
    else if (idx.length === 1) target = idx[0];
    else if (idx[idx.length - 1] < letters.length - 1) target = idx[idx.length - 1]; // closed syllable
    else if (idx.length === 3) target = idx[1];
    else target = idx[0];
    letters[target].marks += tone;
  }
  function telexWord(raw) {
    let letters = [];
    let tone = '';
    for (const ch of raw) {
      const lo = ch.toLowerCase();
      const hasVowel = letters.some(l => VOWEL_BASE.test(l.base));
      const last = letters[letters.length - 1];
      if (TONE_KEYS[lo] !== undefined && hasVowel) {
        if (tone === TONE_KEYS[lo]) { tone = ''; letters.push({ base: ch, marks: '' }); } else tone = TONE_KEYS[lo];
        continue;
      }
      if (lo === 'z' && hasVowel && tone) { tone = ''; continue; }
      if (lo === 'w') {
        const n = letters.length;
        const a = letters[n - 2], b = letters[n - 1];
        if (a && b && /u/i.test(a.base) && /o/i.test(b.base) && !a.marks && !b.marks) { a.marks = '̛'; b.marks = '̛'; continue; }
        if (last && /[aA]/.test(last.base) && !last.marks) { last.marks = '̆'; continue; }
        if (last && /[ouOU]/.test(last.base) && !last.marks) { last.marks = '̛'; continue; }
        if (last && last.marks && /[̛̆]/.test(last.marks)) { last.marks = ''; letters.push({ base: ch, marks: '' }); continue; }
        letters.push({ base: ch === 'W' ? 'U' : 'u', marks: '̛' }); continue;
      }
      if (/[aeo]/.test(lo) && last && last.base.toLowerCase() === lo && !last.marks) { last.marks = '̂'; continue; }
      if (lo === 'd' && last && last.base.toLowerCase() === 'd') { last.base = last.base === 'D' ? 'Đ' : 'đ'; continue; }
      letters.push({ base: ch, marks: '' });
    }
    placeTone(letters, tone);
    return vnJoin(letters);
  }
  const telex = text => text.split(/(\s+)/).map(w => (/\s/.test(w) ? w : telexWord(w))).join('');
  /** Same word, tone mark moved to a canonical spot — so hoà and hòa compare equal. */
  function vnCanonical(text) {
    return text.split(' ').map(w => {
      const tones = (w.normalize('NFD').match(TONE_RE) || []).join('');
      return w.normalize('NFD').replace(TONE_RE, '').normalize('NFC') + tones;
    }).join(' ');
  }

  // ------------------------------------------------------------------ Arabic, Persian, Thai keyboard layouts
  const ARA_LAYOUT = {
    '`': 'ذ', q: 'ض', w: 'ص', e: 'ث', r: 'ق', t: 'ف', y: 'غ', u: 'ع', i: 'ه', o: 'خ', p: 'ح', '[': 'ج', ']': 'د',
    a: 'ش', s: 'س', d: 'ي', f: 'ب', g: 'ل', h: 'ا', j: 'ت', k: 'ن', l: 'م', ';': 'ك', "'": 'ط',
    z: 'ئ', x: 'ء', c: 'ؤ', v: 'ر', b: 'لا', n: 'ى', m: 'ة', ',': 'و', '.': 'ز', '/': 'ظ',
    Q: 'َ', W: 'ً', E: 'ُ', R: 'ٌ', T: 'لإ', Y: 'إ', A: 'ِ', S: 'ٍ', G: 'لأ', H: 'أ', J: 'ـ', K: '،', P: '؛',
    X: 'ْ', B: 'لآ', N: 'آ', '~': 'ّ', '?': '؟',
  };
  const PES_LAYOUT = {
    q: 'ض', w: 'ص', e: 'ث', r: 'ق', t: 'ف', y: 'غ', u: 'ع', i: 'ه', o: 'خ', p: 'ح', '[': 'ج', ']': 'چ',
    a: 'ش', s: 'س', d: 'ی', f: 'ب', g: 'ل', h: 'ا', j: 'ت', k: 'ن', l: 'م', ';': 'ک', "'": 'گ',
    z: 'ظ', x: 'ط', c: 'ز', v: 'ر', b: 'ذ', n: 'د', m: 'پ', ',': 'و',
    A: 'ؤ', S: 'ئ', D: 'ي', F: 'إ', G: 'أ', H: 'آ', J: 'ة', C: 'ژ', M: 'ء', '?': '؟', K: '«', L: '»',
  };
  const THA_LAYOUT = {
    '1': 'ๅ', '2': '/', '3': '-', '4': 'ภ', '5': 'ถ', '6': 'ุ', '7': 'ึ', '8': 'ค', '9': 'ต', '0': 'จ', '-': 'ข', '=': 'ช',
    q: 'ๆ', w: 'ไ', e: 'ำ', r: 'พ', t: 'ะ', y: 'ั', u: 'ี', i: 'ร', o: 'น', p: 'ย', '[': 'บ', ']': 'ล', '\\': 'ฃ',
    a: 'ฟ', s: 'ห', d: 'ก', f: 'ด', g: 'เ', h: '้', j: '่', k: 'า', l: 'ส', ';': 'ว', "'": 'ง',
    z: 'ผ', x: 'ป', c: 'แ', v: 'อ', b: 'ิ', n: 'ื', m: 'ท', ',': 'ม', '.': 'ใ', '/': 'ฝ',
    '^': 'ู', '@': '๑', '#': '๒', '$': '๓', '%': '๔', '*': '๕', '(': '๖', ')': '๗', '_': '๘', '+': '๙',
    Q: '๐', W: '"', E: 'ฎ', R: 'ฑ', T: 'ธ', Y: 'ํ', U: '๊', I: 'ณ', O: 'ฯ', P: 'ญ', '{': 'ฐ', '}': ',', '|': 'ฅ',
    A: 'ฤ', S: 'ฆ', D: 'ฏ', F: 'โ', G: 'ฌ', H: '็', J: '๋', K: 'ษ', L: 'ศ', ':': 'ซ', '"': '.',
    Z: '(', X: ')', C: 'ฉ', V: 'ฮ', B: 'ฺ', N: '์', M: '?', '<': 'ฒ', '>': 'ฬ', '?': 'ฦ',
  };

  // ------------------------------------------------------------------ registry
  const LETTERS = /[A-Za-z]/;
  const keysOf = map => ch => Object.prototype.hasOwnProperty.call(map, ch) || Object.prototype.hasOwnProperty.call(map, ch.toLowerCase());
  const M = {
    rus: [
      { id: 'phonetic', label: 'Phonetic (privet → привет)', example: 'privet', captures: ch => LETTERS.test(ch) || ch === "'" || ch === '#', convert: greedy(RUS_PHONETIC) },
      { id: 'layout', label: 'Russian keyboard (ЙЦУКЕН)', example: 'ghbdtn', captures: keysOf(RUS_LAYOUT), convert: layout(RUS_LAYOUT) },
    ],
    ukr: [
      { id: 'phonetic', label: 'Phonetic (dyakuyu → дякую)', example: 'dyakuyu', captures: ch => LETTERS.test(ch) || ch === "'", convert: greedy(UKR_PHONETIC) },
      { id: 'layout', label: 'Ukrainian keyboard (ЙЦУКЕН)', example: 'ghbdsn', captures: keysOf(UKR_LAYOUT), convert: layout(UKR_LAYOUT) },
    ],
    ell: [{ id: 'layout', label: 'Greek keyboard (; then a vowel adds the accent)', example: 'ue;lv', captures: ch => LETTERS.test(ch) || ch === ';' || ch === ':', convert: greek }],
    hin: [{ id: 'phonetic', label: 'Phonetic (namaste → नमस्ते), word suggestions', example: 'namaste', candidates: true, captures: ch => LETTERS.test(ch) || ch === '~' || ch === '|' || ch === '^', convert: devanagari }],
    ben: [{ id: 'phonetic', label: 'Phonetic (dhanyabaad → ধন্যবাদ), word suggestions', example: 'dhanyabaad', candidates: true, captures: ch => LETTERS.test(ch) || ch === '~' || ch === '|' || ch === '^', convert: t => toBengali(devanagari(t)) }],
    kor: [{ id: 'layout', label: 'Korean 2-set keyboard (dkssud → 안녕)', example: 'dkssudgktpdy', captures: ch => !!KO_KEYS[ch] || !!KO_KEYS[ch.toLowerCase()], convert: korean }],
    jpn: [
      { id: 'romaji', label: 'Romaji → ひらがな, then pick 漢字', example: 'konnichiha', candidates: true, captures: ch => LETTERS.test(ch) || ch === '-' || ch === "'", convert: romajiToKana },
      { id: 'katakana', label: 'Romaji → カタカナ', example: 'kohi-', captures: ch => LETTERS.test(ch) || ch === '-' || ch === "'", convert: (t, f) => toKatakana(romajiToKana(t, f)) },
    ],
    cmn: [{ id: 'pinyin', label: 'Pinyin → 汉字 (space or 1–9 to pick)', example: 'nihao', candidates: true, captures: ch => /[a-z']/.test(ch), convert: t => t }],
    vie: [{ id: 'telex', label: 'Telex (vieetj → việt)', example: 'xin chaof', captures: ch => LETTERS.test(ch), convert: telex }],
    ara: [{ id: 'layout', label: 'Arabic keyboard', example: 'lvpfh', captures: keysOf(ARA_LAYOUT), convert: layout(ARA_LAYOUT) }],
    pes: [{ id: 'layout', label: 'Persian keyboard (ISIRI 9147)', example: 'sghl', captures: keysOf(PES_LAYOUT), convert: layout(PES_LAYOUT) }],
    tha: [{ id: 'layout', label: 'Thai keyboard (Kedmanee)', example: 'l;yfu', captures: keysOf(THA_LAYOUT), convert: layout(THA_LAYOUT) }],
  };

  /** Characters a Latin-script keyboard is missing for each language (always shown under the answer box). */
  const EXTRA = {
    spa: 'á é í ó ú ü ñ ¿ ¡', fra: 'é è ê ë à â î ï ô û ù ü ÿ ç œ æ « »', deu: 'ä ö ü ß', ita: 'à è é ì ò ù',
    por: 'á â ã à ç é ê í ó ô õ ú', pol: 'ą ć ę ł ń ó ś ź ż', nld: 'é ë ï ö ü', swe: 'å ä ö', tur: 'ç ğ ı İ ö ş ü',
    vie: 'ă â đ ê ô ơ ư', hau: 'ɓ ɗ ƙ ƴ ʼ', grn: 'ã ẽ ĩ õ ũ ỹ g̃ ñ ʼ', ind: '', swh: '', eng: '',
    cmn: 'ā á ǎ à ē é ě è ī í ǐ ì ō ó ǒ ò ū ú ǔ ù ǖ ǘ ǚ ǜ ü',
  };

  /** Full on-screen keyboards for non-Latin scripts: rows of keys (space-separated). */
  const KEYBOARDS = {
    rus: ['й ц у к е н г ш щ з х ъ', 'ф ы в а п р о л д ж э', 'я ч с м и т ь б ю ё'],
    ukr: ['й ц у к е н г ш щ з х ї', 'ф і в а п р о л д ж є', 'я ч с м и т ь б ю ʼ ґ'],
    ell: ['ς ε ρ τ υ θ ι ο π', 'α σ δ φ γ η ξ κ λ', 'ζ χ ψ ω β ν μ', 'ά έ ή ί ό ύ ώ ϊ ϋ'],
    ara: ['ض ص ث ق ف غ ع ه خ ح ج د', 'ش س ي ب ل ا ت ن م ك ط', 'ذ ئ ء ؤ ر ى ة و ز ظ', 'أ إ آ لا ـ َ ً ُ ٌ ِ ٍ ْ ّ ، ؟'],
    pes: ['ض ص ث ق ف غ ع ه خ ح ج چ', 'ش س ی ب ل ا ت ن م ک گ', 'ظ ط ز ر ذ د پ و ژ', 'آ ء ئ ؤ أ ة « » ، ؟'],
    hin: ['अ आ इ ई उ ऊ ऋ ए ऐ ओ औ', 'क ख ग घ ङ च छ ज झ ञ', 'ट ठ ड ढ ण त थ द ध न', 'प फ ब भ म य र ल व श ष स ह', 'ा ि ी ु ू ृ े ै ो ौ ं ँ ः ् ़ ।'],
    ben: ['অ আ ই ঈ উ ঊ ঋ এ ঐ ও ঔ', 'ক খ গ ঘ ঙ চ ছ জ ঝ ঞ', 'ট ঠ ড ঢ ণ ত থ দ ধ ন', 'প ফ ব ভ ম য র ল শ ষ স হ ড় ঢ় য়', 'া ি ী ু ূ ৃ ে ৈ ো ৌ ং ঁ ঃ ্ ৎ ।'],
    kor: ['ㅂ ㅈ ㄷ ㄱ ㅅ ㅛ ㅕ ㅑ ㅐ ㅔ', 'ㅁ ㄴ ㅇ ㄹ ㅎ ㅗ ㅓ ㅏ ㅣ', 'ㅋ ㅌ ㅊ ㅍ ㅠ ㅜ ㅡ', 'ㅃ ㅉ ㄸ ㄲ ㅆ ㅒ ㅖ'],
    jpn: ['あ い う え お か き く け こ', 'さ し す せ そ た ち つ て と', 'な に ぬ ね の は ひ ふ へ ほ', 'ま み む め も や ゆ よ ら り',
      'る れ ろ わ を ん っ ゃ ゅ ょ', 'が ぎ ぐ げ ご ざ じ ず ぜ ぞ', 'だ ぢ づ で ど ば び ぶ べ ぼ', 'ぱ ぴ ぷ ぺ ぽ ぁ ぃ ぅ ぇ ぉ ー 、 。'],
    tha: ['ก ข ฃ ค ฅ ฆ ง จ ฉ ช ซ ฌ ญ ฎ ฏ', 'ฐ ฑ ฒ ณ ด ต ถ ท ธ น บ ป ผ ฝ พ', 'ฟ ภ ม ย ร ล ว ศ ษ ส ห ฬ อ ฮ ฯ',
      'ะ ั า ำ ิ ี ึ ื ุ ู เ แ โ ใ ไ ๅ', '็ ่ ้ ๊ ๋ ์ ํ ๆ'],
  };

  const ROMANIZE = {
    rus: greedy({ щ: 'shch', ё: 'yo', ж: 'zh', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', ю: 'yu', я: 'ya', ы: 'y', э: 'e', ь: '', ъ: '', й: 'y',
      а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', з: 'z', и: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f' }),
    ukr: greedy({ щ: 'shch', ж: 'zh', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', ю: 'yu', я: 'ya', є: 'ye', ї: 'yi', ь: '', ʼ: '', "'": '', й: 'y',
      а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', з: 'z', и: 'y', і: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f' }),
    ell: t => greedy({ θ: 'th', χ: 'ch', ψ: 'ps', ξ: 'x', α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n',
      ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', ω: 'o' })(t.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')),
    hin: romanizeDevanagari,
    ben: t => romanizeDevanagari(fromBengali(t)),
    kor: romanizeHangul,
  };

  function methods(lang) { return (M[lang] || []).map(({ id, label, example, candidates }) => ({ id, label, example, candidates: !!candidates })); }
  function method(lang, id) { return (M[lang] || []).find(m => m.id === id) || null; }
  function captures(lang, id, ch, buffer) {
    const m = method(lang, id);
    if (!m) return false;
    if (lang === 'cmn' && ch === "'" && !buffer) return false;
    return m.captures(ch, buffer);
  }
  function convert(lang, id, buffer, opts = {}) {
    const m = method(lang, id);
    return m ? m.convert(buffer, !!opts.final) : buffer;
  }
  /** Convert a whole typed phrase (word by word) — for the terminal client and tests. */
  function convertText(lang, id, text) {
    const m = method(lang, id || (M[lang] || [])[0]?.id);
    if (!m || lang === 'cmn') return text;
    let out = '', buf = '';
    for (const ch of text) {
      if (m.captures(ch, buf)) buf += ch;
      else { out += m.convert(buf, true) + ch; buf = ''; }
    }
    return out + m.convert(buf, true);
  }
  function romanize(lang, text) {
    const f = ROMANIZE[lang];
    return f && text ? f(text).replace(/\s+/g, ' ').trim() : null;
  }
  function keyboard(lang) {
    const rows = (KEYBOARDS[lang] || []).map(r => r.split(' '));
    const extra = (EXTRA[lang] || '').split(' ').filter(Boolean);
    return { rows, extra, shift: /^(rus|ukr|ell)$/.test(lang) || !KEYBOARDS[lang] };
  }
  /** On-screen jamo for Korean go through the composer, so map them back to the 2-set keys. */
  function keyFor(lang, ch) { return lang === 'kor' ? KO_REVERSE[ch] || null : null; }

  return {
    methods, method, captures, convert, convertText, romanize, keyboard, keyFor,
    looseKey, scriptKey, romajiToKana, kanaToRomaji, toKatakana, toHiragana, composeHangul, telex, vnCanonical, devanagari, toBengali,
  };
});
