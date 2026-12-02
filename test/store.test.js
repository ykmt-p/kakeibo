import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore, KEY} from '../store.js';

const memory = (init = {}) => {
  const map = new Map(Object.entries(init));
  return {
    full: false,
    getItem: k => map.get(k) ?? null,
    setItem(k, v) { if (this.full) throw new Error('full'); map.set(k, v); },
    removeItem: k => map.delete(k),
  };
};
const open = mem => { const s = createStore(() => mem); s.load(); return s; };
const addBank = (n, name) => s => { s.banks.push({id: `b0000000${n}`, name}); };

test('2つのタブで交互に保存しても、先の保存が消えない', async () => {
  const mem = memory(), one = open(mem), two = open(mem);
  assert.equal(await one.commit(addBank(1, 'A')), 'ok');
  assert.equal(await two.commit(addBank(2, 'B')), 'conflict');
  assert.equal(two.refresh(), true);
  assert.equal(await two.commit(addBank(2, 'B')), 'ok');
  assert.deepEqual(open(mem).state.banks.map(b => b.name), ['A', 'B']);
});

test('書き込みに失敗したらデータを変えず、続けて失敗したら更新を止める', async () => {
  const mem = memory(), s = open(mem);
  await s.commit(addBank(1, 'A'));
  mem.full = true;
  assert.equal(await s.commit(addBank(2, 'B')), 'failed');
  assert.equal(s.state.banks.length, 1);
  assert.equal(s.mode, 'ok');
  await s.commit(addBank(2, 'B'));
  assert.equal(s.mode, 'readonly');
  assert.equal(await s.commit(addBank(2, 'B')), 'locked');
});

test('壊れたデータは上書きせず、復元はできる', async () => {
  const mem = memory({[KEY]: '{broken'}), s = open(mem);
  assert.equal(s.mode, 'corrupt');
  assert.equal(await s.commit(addBank(1, 'A')), 'locked');
  assert.equal(mem.getItem(KEY), '{broken');
  assert.equal(await s.replace(open(memory()).state), 'ok');
  assert.equal(s.mode, 'ok');
});

test('保存が使えない', () => {
  const s = createStore(() => { throw new Error('denied'); });
  s.load();
  assert.equal(s.mode, 'unavailable');
});

test('読めるが書けないときは、データを見せて更新だけ止める', async () => {
  const mem = memory();
  await open(mem).commit(addBank(1, 'A'));
  mem.full = true;
  const s = open(mem);
  assert.deepEqual([s.mode, s.state.banks.length], ['readonly', 1]);
});

test('対象が消えていたら保存しない', async () => {
  assert.equal(await open(memory()).commit(() => false), 'gone');
});
