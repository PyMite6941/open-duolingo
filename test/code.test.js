'use strict';
// Programming-course tests: content shape and grading of every code exercise type.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'langstudy-code-'));
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}
copyDir(path.join(__dirname, '..', 'content'), path.join(tmp, 'content'));
process.env.CONTENT_DIR = path.join(tmp, 'content');
process.env.DATA_DIR = path.join(tmp, 'data');

const content = require('../src/engine/content');
const exercises = require('../src/engine/exercises');
const session = require('../src/engine/session');

function seeded(seed = 7) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
const codeCourses = () => content.listCourses().filter(c => c.type === 'code');

test('code content: each course is from-scratch only, cited, executed and big enough', () => {
  const list = codeCourses();
  assert.ok(list.length >= 1, 'at least one programming course');
  for (const meta of list) {
    const c = content.getCourse(meta.id);
    assert.equal(c.type, 'code');
    assert.equal(content.getCourse(`eng_from_${c.learn}`), null, `${c.learn} has no reverse course`);
    assert.ok(c.items.length >= 150, `${c.id} has ${c.items.length} items`);
    for (const item of c.items) {
      assert.ok(item.source && item.license, `${item.id} is cited and licensed`);
      assert.equal(item.verified, 'executed', `${item.id} was run at build time`);
      assert.ok(item.text.eng && item.text[c.learn], `${item.id} has a task and code`);
    }
  }
});

test('code grading: every exercise type accepts the key and rejects a wrong answer', () => {
  const rng = seeded();
  for (const meta of codeCourses()) {
    const c = content.getCourse(meta.id);
    const seen = new Set();
    for (const item of c.items) {
      for (const type of exercises.availableTypes(c, item)) {
        const ex = exercises.build(c, item, type, rng);
        const k = ex.key;
        let right, wrong;
        if (k.kind === 'choice') {
          right = k.optionId;
          wrong = ex.options.find(o => o.id !== k.optionId).id;
        } else if (k.kind === 'output') {
          right = k.accepted[0] + '\n';  // a trailing newline must not matter
          wrong = k.accepted[0] + 'x';
        } else if (k.kind === 'lines') {
          right = k.display.split('\n');
          wrong = right.slice().reverse();
          if (wrong.join('\n') === right.join('\n')) continue;
        } else if (k.kind === 'code') {
          right = { code: k.display, run: { ran: false } };
          wrong = { code: 'nope', run: { ran: false } };
        }
        assert.equal(session.grade(ex, right).correct, true, `${item.id} ${type}: key is accepted`);
        assert.equal(session.grade(ex, wrong).correct, false, `${item.id} ${type}: wrong answer is rejected`);
        seen.add(type);
      }
    }
    for (const t of ['code_predict_mc', 'code_predict', 'code_fill', 'code_order', 'code_bug', 'code_write']) {
      assert.ok(seen.has(t), `${c.id} exercises ${t}`);
    }
  }
});

test('code grading: a browser run result decides write exercises; whitespace and comments are ignored otherwise', () => {
  const c = content.getCourse('python_from_eng');
  const item = c.items.find(i => i.kind === 'write');
  const ex = exercises.build(c, item, 'code_write', seeded());
  assert.ok(!('solution' in ex.editor), 'the solution never goes to the client');
  assert.equal(session.grade(ex, { code: 'anything', run: { ran: true, passed: true } }).correct, true);
  assert.equal(session.grade(ex, { code: ex.key.display, run: { ran: true, passed: false } }).correct, false);
  const spaced = ex.key.display.replace(/\n/g, '\n\n') + '\n# done';
  assert.equal(session.grade(ex, { code: spaced, run: { ran: false } }).correct, true);
});

test('code session: plans only code exercises with a longer per-exercise time', () => {
  const learner = require('../src/engine/learner');
  const placement = require('../src/engine/placement');
  const c = content.getCourse('python_from_eng');
  const lc = learner.newLearnerCourse(c.id);
  placement.skip(c, lc, Date.now());
  const out = session.plan(c, lc, { minutes: 10, now: Date.now(), rng: seeded(3) });
  assert.ok(out.exercises.length > 0);
  assert.ok(out.exercises.every(e => e.type.startsWith('code_')), 'only code exercise types');
  assert.ok(out.exercises.length < 40, `${out.exercises.length} exercises fit in 10 minutes of code`);
});
