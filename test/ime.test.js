'use strict';
// Typing in other writing systems: conversion rules, dictionary pickers and answer leniency.
const test = require('node:test');
const assert = require('node:assert/strict');
const IME = require('../src/engine/ime');
const D = require('../src/engine/imedict');
const { checkText } = require('../src/engine/answers');

const typed = (lang, method, text) => IME.convertText(lang, method, text);

test('phonetic and layout methods produce the script', () => {
  assert.equal(typed('rus', 'phonetic', 'privet'), 'привет');
  assert.equal(typed('rus', 'layout', 'ghbdtn'), 'привет');
  assert.equal(typed('ell', 'layout', 'u;elv'), 'θέλω');
  assert.equal(typed('kor', 'layout', 'dkssudgktpdy'), '안녕하세요');
  assert.equal(typed('jpn', 'romaji', 'konnichiha'), 'こんにちは');
  assert.equal(typed('jpn', 'romaji', 'kitte'), 'きって');
  assert.equal(typed('vie', 'telex', 'vieetj nam'), 'việt nam');
  assert.equal(typed('tha', 'layout', 'l;ylfu'), 'สวัสดี');
  assert.equal(typed('hin', 'phonetic', 'namaste'), 'नमस्ते');
});

test('romanize gives a usable Latin form', () => {
  assert.equal(IME.romanize('kor', '안녕하세요'), 'annyeonghaseyo');
  assert.equal(IME.romanize('rus', 'Привет').toLowerCase(), 'privet');
});

test('dictionary pickers rank common words first', () => {
  assert.equal(D.candidates('cmn', 'nihao')[0].text, '你好');
  assert.equal(D.candidates('cmn', 'zhongguo')[0].text, '中国');
  const partial = D.candidates('cmn', 'woxiang')[0];
  assert.equal(partial.consumed, 2); // picks 我, leaves "xiang" to keep typing
  assert.equal(D.candidates('jpn', 'にほん')[0].text, '日本');
  assert.equal(D.candidates('hin', 'bolte')[0].text, 'बोलते');
  assert.equal(D.candidates('ben', 'aami')[0].text, 'আমি');
});

test('phrase conversion for the terminal', () => {
  assert.equal(D.convertPhrase('cmn', 'wo xiang chi jiaozi'), '我想吃饺子');
  assert.equal(D.convertPhrase('jpn', 'watashi ha nihongo wo hanashimasu'), '私は日本語をはなします');
  assert.equal(D.convertPhrase('kor', 'dkssudgktpdy'), '안녕하세요');
});

test('answers: spelling variants count as correct', () => {
  assert.equal(checkText('हिन्दी', ['हिंदी'], 'hin').correct, true);
  assert.equal(checkText('hoà bình', ['Hòa bình'], 'vie').correct, true);
  const ar = checkText('مرحبا', ['مَرْحَبًا'], 'ara');
  assert.equal(ar.correct, true);
  assert.equal(ar.typo, false);
});

test('answers: missing accents and Latin letters are accepted but flagged', () => {
  const fr = checkText('cafe', ['café'], 'fra');
  assert.deepEqual([fr.correct, fr.typo], [true, true]);
  const ru = checkText('privet', ['Привет!'], 'rus', { translit: IME.romanize('rus', 'Привет!') });
  assert.deepEqual([ru.correct, ru.typo, ru.romanized], [true, true, true]);
  const hi = checkText('bolte', ['बोलते'], 'hin', { translit: IME.romanize('hin', 'बोलते') });
  assert.equal(hi.correct, true);
  assert.equal(checkText('mir', ['Привет'], 'rus', { translit: 'privet' }).correct, false);
});
