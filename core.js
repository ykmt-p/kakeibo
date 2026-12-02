export const MAX_AMOUNT = 99999999;
export const APP_ID = 'kakeibo-hikiotoshi';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const pad = n => String(n).padStart(2, '0');

export const isMonth = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && isMonth(s.slice(0, 7))
  && isInt(+s.slice(8), 1, lastDay(s.slice(0, 7)));
export const dateText = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const shiftMonth = (m, n) => {
  const k = +m.slice(0, 4) * 12 + (+m.slice(5) - 1) + n;
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${pad(k % 12 + 1)}`;
};
const utc = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8));
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const addDays = (s, n) => new Date(utc(s) + n * 86400000).toISOString().slice(0, 10);

export const emptyState = () => ({app: APP_ID, version: 1, banks: [], items: [], months: {}, deposits: {}, settings: {}});

export const isName = s => typeof s === 'string' && s === s.trim() && [...s].length >= 1 && [...s].length <= 20;

// 年1回の日は、閏年に存在すれば登録できる（平年は月末日に読み替える）
export const maxDayOf = month => lastDay(`2024-${pad(month)}`);

/** 問題があれば利用者向けの文、なければ空文字を返す */
export function itemError(i) {
  if (!isName(i.name)) return 'なまえを 20文字までで いれてね';
  if (typeof i.bankId !== 'string' || !i.bankId) return 'ぎんこうを えらんでね';
  if (i.freq === 'yearly') {
    if (!isInt(i.month, 1, 12)) return '月を えらんでね';
  } else if (i.freq !== 'monthly' || i.month !== null) return 'いつ おちるかを えらんでね';
  if (!isInt(i.day, 0, i.freq === 'yearly' ? maxDayOf(i.month) : 31)) return '日を えらんでね';
  if (i.kind === 'fixed') {
    if (!isInt(i.amount, 1, MAX_AMOUNT)) return 'きんがくを 1円〜99,999,999円で いれてね';
  } else if (i.kind !== 'variable' || i.amount !== null) return 'きんがくの きまりかたを えらんでね';
  if (!isMonth(i.start)) return 'いつからを いれてね';
  if (i.end !== '' && (!isMonth(i.end) || i.end < i.start)) return 'いつまでは、いつから より後にしてね';
  return '';
}

export function isValidState(s) {
  if (!isObj(s) || s.app !== APP_ID || s.version !== 1) return false;
  if (!Array.isArray(s.banks) || !Array.isArray(s.items) || !isObj(s.months) || !isObj(s.deposits) || !isObj(s.settings)) return false;
  const okId = (v, head) => typeof v === 'string' && new RegExp(`^${head}[0-9a-f]{8,32}$`).test(v);

  if (!s.banks.every(b => isObj(b) && okId(b.id, 'b') && isName(b.name))) return false;
  const bankIds = new Set(s.banks.map(b => b.id));
  if (bankIds.size !== s.banks.length || new Set(s.banks.map(b => b.name)).size !== s.banks.length) return false;

  if (!s.items.every(i => isObj(i) && okId(i.id, 'i') && bankIds.has(i.bankId) && itemError(i) === '')) return false;
  const itemIds = new Set(s.items.map(i => i.id));
  if (itemIds.size !== s.items.length) return false;

  for (const [m, row] of Object.entries(s.months)) {
    if (!isMonth(m) || !isObj(row)) return false;
    for (const [id, e] of Object.entries(row)) {
      if (!itemIds.has(id) || !isObj(e)) return false;
      if ('amount' in e && !isInt(e.amount, 0, MAX_AMOUNT)) return false;
      if ('skip' in e && e.skip !== true) return false;
    }
  }
  for (const [m, row] of Object.entries(s.deposits)) {
    if (!isMonth(m) || !isObj(row)) return false;
    if (!Object.entries(row).every(([id, v]) => bankIds.has(id) && isInt(v, 0, Number.MAX_SAFE_INTEGER))) return false;
  }
  const {lastOpenedMonth: lm, lastExportedAt: le, firstItemAt: fi} = s.settings;
  return (lm === undefined || isMonth(lm)) && (le === undefined || isDate(le)) && (fi === undefined || isDate(fi));
}

/** その月の引き落とし（今月なしを含む）を日付順に返す。val が null のものは未入力 */
export function entriesOf(s, m, bankId) {
  return s.items
    .filter(i => (!bankId || i.bankId === bankId) && i.start <= m && (i.end === '' || m <= i.end)
      && (i.freq === 'monthly' || i.month === +m.slice(5)))
    .map(item => {
      const e = s.months[m]?.[item.id] ?? {};
      const day = item.day === 0 ? lastDay(m) : Math.min(item.day, lastDay(m));
      return {item, date: `${m}-${pad(day)}`, day, skip: e.skip === true, changed: e.amount !== undefined, val: e.amount ?? item.amount};
    })
    .sort((a, b) => a.day - b.day);
}

export function summarize(entries) {
  const live = entries.filter(e => !e.skip);
  return {count: live.length, total: live.reduce((n, e) => n + (e.val ?? 0), 0), missing: live.filter(e => e.val === null).length};
}
export const totalOf = (s, m, bankId) => summarize(entriesOf(s, m, bankId));

export const dueOn = (s, date) => entriesOf(s, date.slice(0, 7)).filter(e => !e.skip && e.date === date);

export function nextDue(s, today) {
  for (let k = 0; k <= 12; k++) {
    const hit = entriesOf(s, shiftMonth(today.slice(0, 7), k)).find(e => !e.skip && e.date >= today);
    if (hit) {
      const entries = dueOn(s, hit.date);
      return {date: hit.date, days: daysBetween(today, hit.date), entries, ...summarize(entries)};
    }
  }
  return null;
}

/** 入れた時点の額と今の合計の差。diff が正なら不足 */
export function depositOf(s, m, bankId) {
  const saved = s.deposits[m]?.[bankId];
  return saved === undefined ? {done: false} : {done: true, saved, diff: totalOf(s, m, bankId).total - saved};
}

export function previousAmount(s, item, m) {
  const pm = shiftMonth(m, item.freq === 'yearly' ? -12 : -1);
  const e = entriesOf(s, pm).find(x => x.item.id === item.id);
  return e && !e.skip ? e.val : null;
}

export function needsExport(s, today) {
  const base = s.settings.lastExportedAt ?? s.settings.firstItemAt;
  return s.items.length > 0 && base !== undefined && daysBetween(base, today) >= 30;
}

/** 月ごとの値を変える。patch の値が undefined なら、その値を取り除く */
export function setMonthEntry(s, m, id, patch) {
  if (!s.items.some(i => i.id === id)) return false;
  const e = {...s.months[m]?.[id], ...patch};
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const row = {...s.months[m], [id]: e};
  if (!Object.keys(e).length) delete row[id];
  if (Object.keys(row).length) s.months[m] = row; else delete s.months[m];
  return true;
}

export function setDeposit(s, m, bankId, total) {
  if (!s.banks.some(b => b.id === bankId)) return false;
  const row = {...s.deposits[m], [bankId]: total};
  if (total === undefined) delete row[bankId];
  if (Object.keys(row).length) s.deposits[m] = row; else delete s.deposits[m];
  return true;
}

export function removeItem(s, id) {
  if (!s.items.some(i => i.id === id)) return false;
  s.items = s.items.filter(i => i.id !== id);
  for (const m of Object.keys(s.months)) {
    delete s.months[m][id];
    if (!Object.keys(s.months[m]).length) delete s.months[m];
  }
  return true;
}

export function removeBank(s, id) {
  if (!s.banks.some(b => b.id === id) || s.items.some(i => i.bankId === id)) return false;
  s.banks = s.banks.filter(b => b.id !== id);
  for (const m of Object.keys(s.deposits)) {
    delete s.deposits[m][id];
    if (!Object.keys(s.deposits[m]).length) delete s.deposits[m];
  }
  return true;
}

/** 保存文字列・ファイルの中身を読む。旧版のファイルは kind で区別する */
export function parseState(text) {
  let data;
  try { data = JSON.parse(text); } catch { return {kind: 'broken'}; }
  if (isValidState(data)) return {kind: 'ok', data};
  return {kind: isObj(data) && Array.isArray(data.accounts) && Array.isArray(data.variable) ? 'old' : 'broken'};
}
