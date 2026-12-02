import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.js';

const A = 'b00000001', C = 'b00000002';
const item = (n, o) => ({id: `i0000000${n}`, name: `項目${n}`, bankId: A, freq: 'monthly', month: null, day: 27, kind: 'fixed', amount: 1000, start: '2026-01', end: '', ...o});
const state = (...items) => ({...c.emptyState(), banks: [{id: A, name: 'A銀行'}, {id: C, name: 'C銀行'}], items});
const variable = {kind: 'variable', amount: null};

test('銀行別と全体の合計、未入力と0円の区別', () => {
  const s = state(item(1), item(2, variable), item(3, {...variable, bankId: C}));
  c.setMonthEntry(s, '2026-12', 'i00000002', {amount: 0});
  assert.deepEqual(c.totalOf(s, '2026-12', A), {count: 2, total: 1000, missing: 0});
  assert.deepEqual(c.totalOf(s, '2026-12', C), {count: 1, total: 0, missing: 1});
  assert.deepEqual(c.totalOf(s, '2026-12'), {count: 3, total: 1000, missing: 1});
});

test('今月なしと解除、登録額に戻す', () => {
  const s = state(item(1));
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: 500});
  c.setMonthEntry(s, '2026-12', 'i00000001', {skip: true});
  assert.equal(c.totalOf(s, '2026-12').count, 0);
  assert.equal(c.entriesOf(s, '2026-12').length, 1);
  c.setMonthEntry(s, '2026-12', 'i00000001', {skip: undefined});
  assert.equal(c.totalOf(s, '2026-12').total, 500);
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: undefined});
  assert.equal(c.totalOf(s, '2026-12').total, 1000);
  assert.deepEqual(s.months, {});
});

test('開始月前・終了月後・年1回', () => {
  const s = state(item(1, {start: '2026-03', end: '2026-05'}), item(2, {freq: 'yearly', month: 12, day: 20}));
  assert.deepEqual(['2026-02', '2026-03', '2026-05', '2026-06', '2026-12'].map(m => c.totalOf(s, m).count), [0, 1, 1, 0, 1]);
});

test('引落日は無い日を月末日にする', () => {
  const day = (o, m) => c.entriesOf(state(item(1, {start: '2020-01', ...o})), m)[0].day;
  assert.equal(day({day: 31}, '2026-02'), 28);
  assert.equal(day({day: 31}, '2026-04'), 30);
  assert.equal(day({day: 0}, '2028-02'), 29);
  const leap = {freq: 'yearly', month: 2, day: 29};
  assert.equal(day(leap, '2027-02'), 28);
  assert.equal(day(leap, '2028-02'), 29);
});

test('次の引き落とし：当日・年またぎ・同日複数・未入力・年1回・なし', () => {
  const s = state(item(1, {day: 5}), item(2, {...variable, day: 5, bankId: C}));
  assert.equal(c.nextDue(s, '2026-12-05').days, 0);
  const n = c.nextDue(s, '2026-12-06');
  assert.deepEqual([n.date, n.days, n.count, n.total, n.missing], ['2027-01-05', 30, 2, 1000, 1]);
  assert.equal(c.nextDue(state(item(1, {freq: 'yearly', month: 12, day: 1})), '2026-12-02').date, '2027-12-01');
  c.setMonthEntry(s, '2027-01', 'i00000001', {skip: true});
  assert.equal(c.nextDue(s, '2026-12-06').count, 1);
  assert.equal(c.nextDue(state(item(1, {end: '2026-11'})), '2026-12-02'), null);
});

test('明日の引き落としは月と年をまたぐ', () => {
  const s = state(item(1, {day: 1}));
  assert.equal(c.dueOn(s, c.addDays('2026-12-31', 1)).length, 1);
  assert.equal(c.dueOn(s, c.addDays('2026-12-30', 1)).length, 0);
});

test('いれた後に合計が変わると差が出る。月ごとに独立', () => {
  const s = state(item(1));
  c.setDeposit(s, '2026-12', A, 1000);
  assert.equal(c.depositOf(s, '2026-12', A).diff, 0);
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: 1300});
  assert.equal(c.depositOf(s, '2026-12', A).diff, 300);
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: 800});
  assert.equal(c.depositOf(s, '2026-12', A).diff, -200);
  assert.equal(c.depositOf(s, '2027-01', A).done, false);
  c.setDeposit(s, '2026-12', A, undefined);
  assert.deepEqual(s.deposits, {});
});

test('先月・前年の金額', () => {
  const s = state(item(1, variable), item(2, {...variable, freq: 'yearly', month: 12, start: '2025-01'}));
  c.setMonthEntry(s, '2026-11', 'i00000001', {amount: 700});
  c.setMonthEntry(s, '2025-12', 'i00000002', {amount: 900});
  assert.equal(c.previousAmount(s, s.items[0], '2026-12'), 700);
  assert.equal(c.previousAmount(s, s.items[1], '2026-12'), 900);
  assert.equal(c.previousAmount(s, s.items[0], '2026-11'), null);
});

test('削除すると関係する記録も消え、検証に通る。使用中の銀行は消せない', () => {
  const s = state(item(1));
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: 1});
  c.setDeposit(s, '2026-12', A, 1);
  assert.equal(c.removeBank(s, A), false);
  assert.equal(c.removeItem(s, 'i00000001'), true);
  assert.equal(c.removeBank(s, A), true);
  assert.deepEqual([s.months, s.deposits], [{}, {}]);
  assert.ok(c.isValidState(s));
});

test('書き出しの案内は30日から', () => {
  const s = state(item(1));
  s.settings.firstItemAt = '2026-11-02';
  assert.equal(c.needsExport(s, '2026-12-01'), false);
  assert.equal(c.needsExport(s, '2026-12-02'), true);
  s.settings.lastExportedAt = '2026-12-01';
  assert.equal(c.needsExport(s, '2026-12-02'), false);
});

test('検証：正しいデータは通り、書き出して戻しても同じ', () => {
  const s = state(item(1), item(2, {freq: 'yearly', month: 2, day: 29}));
  c.setMonthEntry(s, '2026-12', 'i00000001', {amount: 0, skip: true});
  assert.deepEqual(c.parseState(JSON.stringify(s)), {kind: 'ok', data: s});
});

test('検証：不正なデータと旧版を拒む', () => {
  const bad = {
    版: s => { s.version = 2; },
    銀行の参照: s => { s.items[0].bankId = 'b99999999'; },
    金額の小数: s => { s.items[0].amount = 1.5; },
    金額の文字列: s => { s.items[0].amount = '1000'; },
    金額の上限: s => { s.items[0].amount = 100000000; },
    種類と金額: s => { s.items[0].kind = 'variable'; },
    毎月なのに月: s => { s.items[0].month = 3; },
    年1回の存在しない日: s => { Object.assign(s.items[0], {freq: 'yearly', month: 4, day: 31}); },
    終了が開始より前: s => { s.items[0].end = '2025-12'; },
    項目idの重複: s => { s.items.push({...s.items[0]}); },
    銀行名の重複: s => { s.banks[1].name = 'A銀行'; },
    monthsがnull: s => { s.months = null; },
    存在しない月: s => { s.months['2026-13'] = {}; },
    月ごとの項目参照: s => { s.months['2026-12'] = {constructor: {amount: 1}}; },
    負の金額: s => { s.months['2026-12'] = {i00000001: {amount: -1}}; },
    入金の銀行参照: s => { s.deposits['2026-12'] = {b99999999: 1}; },
    存在しない日付: s => { s.settings.lastExportedAt = '2026-02-30'; },
  };
  for (const [name, change] of Object.entries(bad)) {
    const s = state(item(1));
    change(s);
    assert.equal(c.isValidState(s), false, name);
  }
  assert.equal(c.parseState('{').kind, 'broken');
  assert.equal(c.parseState('null').kind, 'broken');
  assert.equal(c.parseState('{"accounts":[],"variable":[]}').kind, 'old');
});
