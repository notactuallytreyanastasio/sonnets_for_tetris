// Run with: node --test daughter/test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './lib.mjs';

const d = load();
const run = o => d.generate(o).map(s => s.text);

test('layout matches the config', () => {
  assert.equal(d.vocab.length, 384);
  assert.equal(new Set(d.vocab).size, 384);
  assert.equal(d.meta.weights.reduce((n, [, [r, c]]) => n + r * c, 0), 638976);
});

test('seeded output matches the recorded samples', () => {
  assert.deepEqual(run({ prompt: '今夜的月', seed: 42, count: 2, length: 48 }), [
    '字。昨日來也。春夜的花字。愛你。~說。夢君。春。愛。~昨日。愛你。愛你。~我也聽，春來。春去也。',
    '雙歲。~我有我。又唱你的玉。我的歲月。又唱我嗎？\n我有愛你吧。\n我愛你呀。\n愛你戴你呀。\n的我的',
  ]);
});

test('a seed gives the same sample in any batch', () => {
  assert.equal(run({ seed: 8, length: 40 })[0], run({ seed: 7, count: 2, length: 40 })[1]);
});

test('probabilities sum to 1', () => {
  const c = d.model.context();
  c.write('~今夜的月');
  const p = c.logProbs();
  assert.equal(p.length, 384);
  assert.ok(Math.abs(p.reduce((s, x) => s + Math.exp(x), 0) - 1) < 1e-4);
});

test('generation continues past the 128-character context', () => {
  assert.equal(Array.from(run({ seed: 1, length: 300 })[0]).length, 300);
});

test('unknown characters are reported and tolerated', () => {
  assert.deepEqual(d.unknown('我爱你Q'), ['爱', 'Q']);
  assert.equal(Array.from(run({ prompt: '爱', seed: 1, length: 8 })[0]).length, 8);
});
