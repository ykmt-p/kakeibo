import * as c from './core.js';
import {createStore} from './store.js';

const store = createStore(() => window.localStorage, navigator.locks);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const yen = n => `${n.toLocaleString('ja-JP')}円`;
const mLabel = m => `${+m.slice(5)}月`;
const dLabel = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const pic = (n, w, cls = '') => `<img class="${cls}" src="./img/${n}" width="${w}" alt="">`;
const uid = head => head + [...crypto.getRandomValues(new Uint8Array(8))].map(n => n.toString(16).padStart(2, '0')).join('');

let today = c.dateText(new Date());
let month = today.slice(0, 7);
let view = {name: 'home'};
let offline = '確かめています';
let waitingWorker = null;
let followToday = false;

const bankOf = id => store.state.banks.find(b => b.id === id);
const itemOf = id => store.state.items.find(i => i.id === id);
const entryOf = (m, id) => c.entriesOf(store.state, m).find(e => e.item.id === id);
const isInput = () => ['bill', 'form', 'bankForm'].includes(view.name);
const isBusy = () => isInput() || $('#dlg').open;

// ---- 画面 ----

const missingText = n => n ? `<small class="todo">未入力 ${n}件</small>` : '';
const head = (title, back) => `<div class="head">${back ? `<button data-a="${back}" aria-label="もどる">‹</button>` : ''}<span>${title}</span></div>`;

function depositButton(m, bankId) {
  const d = c.depositOf(store.state, m, bankId);
  const [cls, text] = !d.done ? ['', 'いれた？'] : d.diff === 0 ? ['on', '✓ いれた']
    : ['warn', d.diff > 0 ? `あと ${yen(d.diff)}` : `${yen(-d.diff)} 多い`];
  return `<button class="ok num ${cls}" data-a="deposit" data-m="${m}" data-v="${bankId}">${text}</button>`;
}

function eveBanner() {
  const date = c.addDays(today, 1), due = c.dueOn(store.state, date);
  if (!due.length) return '';
  const lines = store.state.banks.filter(b => due.some(e => e.item.bankId === b.id)).map(b => {
    const list = due.filter(e => e.item.bankId === b.id), t = c.summarize(list);
    return `<div>${esc(b.name)}から <b class="num">${yen(t.total)}</b><br><small>${list.map(e => esc(e.item.name)).join('・')}</small>${t.missing ? ` <small class="todo">金額がまだ ${t.missing}件</small>` : ''}</div>`;
  }).join('');
  return `<div class="ban">${pic('funi_sad.png', 84)}<div>あした ${dLabel(date)}${lines}</div></div>`;
}

function nextLine() {
  const n = c.nextDue(store.state, today);
  if (!n || n.days === 1) return '';
  const first = n.entries[0], more = n.entries.length - 1;
  const sameBank = n.entries.every(e => e.item.bankId === first.item.bankId);
  return `<div class="next">${n.days >= 7 ? pic('funi_sleep.png', 56) : ''}<span>つぎは ${dLabel(n.date)} ${esc(first.item.name)}${more ? ` ほか${more}件` : ''}${sameBank ? `（${esc(bankOf(first.item.bankId).name)}）` : ''}<br>
    <span class="num">${yen(n.total)}</span>${n.missing ? ` <small class="todo">＋未入力${n.missing}件</small>` : ''}・${n.days ? `あと${n.days}日` : 'きょう'}</span></div>`;
}

function homeView() {
  const s = store.state, t = c.totalOf(s, month), isNow = month === today.slice(0, 7);
  const eve = isNow ? eveBanner() : '';
  const notes = (waitingWorker ? '<button class="note" data-a="update">新しい版があります（ひらきなおす）</button>' : '')
    + (c.needsExport(s, today) ? '<button class="note" data-a="go" data-v="setting">そろそろ 書き出しておこう</button>' : '');
  const body = !s.banks.length ? '<div class="mid"><button class="main" data-a="newBank">まず ぎんこうを たそう</button></div>'
    : !s.items.length ? '<div class="mid"><button class="main" data-a="newItem">ひきおとしを とうろくする</button></div>'
    : s.banks.map(b => {
      const bt = c.totalOf(s, month, b.id);
      return `<div class="paper bank"><button class="open" data-a="openBank" data-v="${b.id}">${esc(b.name)}<br><b class="num">${yen(bt.total)}</b><br><small>${bt.count}件</small> ${missingText(bt.missing)}</button>${bt.count ? depositButton(month, b.id) : ''}</div>`;
    }).join('');
  return `<div class="scr">${eve || `<div class="room">${pic('futari_room.jpg', 410)}</div>`}
    <div class="mon"><button data-a="month" data-v="-1" aria-label="前の月">‹</button><b>${isNow ? '' : `<small>${month.slice(0, 4)}年</small> `}${mLabel(month)}</b><button data-a="month" data-v="1" aria-label="次の月">›</button></div>
    <div class="tot"><small>ぎんこうに いれておく額</small><b class="num">${yen(t.total)}</b>
      ${t.missing ? `<small class="todo">まだ いれていない請求額 ${t.missing}件</small>` : t.count ? '<small>ぜんぶ そろったよ</small>' : ''}</div>
    ${body}${isNow ? nextLine() : ''}${notes}</div>`;
}

function bankView() {
  const b = bankOf(view.id), list = c.entriesOf(store.state, month, b.id), t = c.summarize(list);
  const d = c.depositOf(store.state, month, b.id);
  const rows = list.map(e => `<button class="row" data-a="openEntry" data-v="${e.item.id}">
    <span class="${e.skip ? 'skip' : ''}"><small class="num">${e.day}日</small> ${esc(e.item.name)} ${e.item.kind === 'variable' ? '<span class="tag v">かわる</span>' : ''}${e.item.freq === 'yearly' ? '<span class="tag">年1回</span>' : ''}</span>
    ${e.skip ? '<small>今月なし</small>' : `<span class="num ${e.val === null ? 'todo' : ''}">${e.val === null ? 'いれる ›' : yen(e.val)}</span>`}</button>`).join('');
  const action = !t.count ? '' : `<div class="mid">
    ${d.done && d.diff ? `<p class="todo pic">${d.diff > 0 ? `あと ${yen(d.diff)}` : `${yen(-d.diff)} 多い`}</p><small>いれた額 ${yen(d.saved)}</small>` : ''}
    ${d.done && !d.diff ? '<p class="pic">✓ ぎんこうに いれた</p>' : `<button class="main" data-a="deposit" data-m="${month}" data-v="${b.id}">${d.done ? 'この合計で いれた' : 'ぎんこうに いれた'}</button>`}
    ${d.done ? `<button class="sub" data-a="undeposit" data-m="${month}" data-v="${b.id}">いれた を とりけす</button>` : ''}</div>`;
  return `<div class="scr">${head(`${esc(b.name)}　${mLabel(month)}`, 'home')}
    <div class="paper">${rows || '<div class="row">この月の引き落としは ありません</div>'}
      <div class="row"><b>ごうけい ${missingText(t.missing)}</b><b class="num">${yen(t.total)}</b></div></div>
    ${pic(d.done && !d.diff ? 'funi_happy.png' : 'funi_douzo.png', 180, 'pic')}${action}</div>`;
}

function entryView() {
  const e = entryOf(view.m, view.id), i = e.item;
  return `<div class="scr">${head(`${esc(i.name)}　${mLabel(view.m)}`, 'backBank')}
    <div class="paper"><div class="row"><span>${e.day}日</span><b class="num">${e.skip ? '今月なし' : e.val === null ? '未入力' : yen(e.val)}</b></div></div>
    <p class="lb">ここで変えるのは ${mLabel(view.m)}だけです</p><div class="mid">
    ${e.skip ? '<button class="main" data-a="unskip">今月なしを やめる</button>' : `<button class="main" data-a="editAmount">この月だけ 金額を変える</button>
      ${e.changed && i.kind === 'fixed' ? `<button class="sub" data-a="clearAmount">登録額（${yen(i.amount)}）に もどす</button>` : ''}
      <button class="sub" data-a="skip">今月は なし</button>`}</div></div>`;
}

function billView() {
  const e = entryOf(view.m, view.id), i = e.item, prev = c.previousAmount(store.state, i, view.m);
  const isVar = i.kind === 'variable';
  return `<div class="bill"><div class="top">${head('', 'backBank')}
    <div class="ask">${pic('yoha_hello.png', 96)}<div class="bub">${esc(i.name)}の ${mLabel(view.m)}の<br>${isVar ? '請求' : '金額'}は いくら？</div></div>
    <div class="amt num ${view.typed === '' ? 'empty' : ''}" aria-live="polite">${yen(+view.typed)}</div>
    <div class="lb num">${esc(bankOf(i.bankId).name)}から ${e.day}日に おちる${prev !== null ? `<br>${i.freq === 'yearly' ? '前の年' : '先月'}は ${yen(prev)}` : ''}</div>
    ${isVar ? `<div class="links"><button class="sub" data-a="skip">今月は なし</button>${e.changed ? '<button class="sub" data-a="clearAmount">未入力に もどす</button>' : ''}</div>` : ''}</div>
    <div class="keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', '⌫'].map(k => `<button data-a="key" data-v="${k}" ${k === '⌫' ? 'aria-label="1文字けす"' : ''}>${k}</button>`).join('')}
      <button class="main" data-a="saveAmount" ${view.typed === '' ? 'disabled' : ''}>かく</button></div></div>`;
}

function doneView() {
  const i = itemOf(view.id), t = c.totalOf(store.state, view.m, i.bankId);
  return `<div class="done"><div class="bub">${esc(i.name)} <b class="num">${yen(entryOf(view.m, view.id)?.val ?? 0)}</b><br>かけた！</div>
    ${pic('yoha_yatta.png', 230, 'bob')}<p><small>${esc(bankOf(i.bankId).name)}の ${mLabel(view.m)}は</small><br><b class="num">${yen(t.total)}</b><br>${missingText(t.missing)}</p></div>`;
}

function listView() {
  const s = store.state;
  return `<div class="scr">${head('ひきおとし いちらん')}
    ${s.banks.map(b => `<div class="lb">${esc(b.name)}</div><div class="paper">${s.items.filter(i => i.bankId === b.id).sort((x, y) => (x.day || 32) - (y.day || 32)).map(i => `<button class="row" data-a="editItem" data-v="${i.id}">
      <span>${esc(i.name)}<br><small>${i.freq === 'yearly' ? `まいとし ${i.month}月` : 'まいつき'} ${i.day === 0 ? '末日' : `${i.day}日`}${i.start > today.slice(0, 7) ? `・${i.start.replace('-', '年')}月から` : ''}${i.end ? `・${i.end.replace('-', '年')}月まで` : ''}</small></span>
      ${i.kind === 'fixed' ? `<span class="num">${yen(i.amount)}</span>` : '<span class="tag v">かわる</span>'}</button>`).join('') || '<div class="row">まだ ありません</div>'}</div>`).join('')}
    <button class="main" data-a="${s.banks.length ? 'newItem' : 'newBank'}">${s.banks.length ? '＋ とうろくする' : 'まず ぎんこうを たそう'}</button>${pic('funi_douzo.png', 160, 'pic')}</div>`;
}

const readForm = f => ({name: f.name.trim(), bankId: f.bankId, freq: f.freq, month: f.freq === 'yearly' ? +f.month : null, day: +f.day,
  kind: f.kind, amount: f.kind === 'fixed' ? (/^\d{1,8}$/.test(f.amount) ? +f.amount : NaN) : null, start: f.start, end: f.end});
const formError = f => c.itemError(readForm(f)) || (bankOf(f.bankId) ? '' : 'ぎんこうを えらんでね');

function formView() {
  const f = view.f, seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-a="set" data-k="${key}" data-v="${v}" class="${f[key] === v ? 'on' : ''}" aria-pressed="${f[key] === v}">${l}</button>`).join('')}</div>`;
  const select = (key, label, opts) => `<select class="in" data-f="${key}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${v}" ${+f[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const max = f.freq === 'yearly' ? c.maxDayOf(+f.month) : 31;
  const range = (n, unit) => Array.from({length: n}, (_, k) => [k + 1, `${k + 1}${unit}`]);
  const err = formError(f);
  return `<div class="scr">${head(view.id ? 'ひきおとしを なおす' : 'ひきおとしを とうろく', 'backList')}
    ${view.id ? '<p class="lb">過去の月も変わります。値上げなどは、今の項目に「いつまで」を入れて、新しく登録してください。</p>' : ''}
    <label class="lb" for="name" style="display:block">なまえ</label><input class="in" id="name" data-f="name" value="${esc(f.name)}" placeholder="ガス、〇〇カード など" autocomplete="off">
    <div class="lb">どこから</div>${seg('bankId', store.state.banks.map(b => [b.id, esc(b.name)]))}
    <div class="lb">いつ</div>${seg('freq', [['monthly', 'まいつき'], ['yearly', '年1回']])}
    ${f.freq === 'yearly' ? select('month', '月', range(12, '月')) : ''}${select('day', '日', [...range(max, '日'), [0, '末日']])}
    <div class="lb">きんがく</div>${seg('kind', [['fixed', 'きまっている'], ['variable', 'そのつど かわる']])}
    ${f.kind === 'fixed' ? `<input class="in num" data-f="amount" inputmode="numeric" value="${esc(f.amount)}" placeholder="3000" aria-label="金額（円）" autocomplete="off">` : '<p class="lb">カードの請求額や電気代など。毎月、金額を入れます</p>'}
    <div class="two" style="margin-top:14px"><label>いつから<input class="in" type="month" data-f="start" value="${f.start}" placeholder="2026-12"></label><label>いつまで（空欄も可）<input class="in" type="month" data-f="end" value="${f.end}" placeholder="なし"></label></div>
    <p class="err" id="err">${err}</p><button class="main" id="save" data-a="saveItem" ${err ? 'disabled' : ''}>${view.id ? 'なおす' : 'とうろくする'}</button>
    ${view.id ? '<button class="sub" data-a="deleteItem">この引き落としを けす</button>' : ''}</div>`;
}

const bankError = () => {
  const name = view.name_.trim();
  return !c.isName(name) ? 'なまえを 20文字までで いれてね' : store.state.banks.some(b => b.name === name && b.id !== view.id) ? '同じ なまえが あります' : '';
};
function bankFormView() {
  const err = bankError(), used = store.state.items.some(i => i.bankId === view.id);
  return `<div class="scr">${head(view.id ? 'ぎんこうを なおす' : 'ぎんこうを たす', 'backSetting')}
    <label class="lb" for="name" style="display:block">なまえ</label><input class="in" id="name" data-f="bank" value="${esc(view.name_)}" placeholder="〇〇銀行" autocomplete="off">
    <p class="err" id="err">${err}</p><button class="main" id="save" data-a="saveBank" ${err ? 'disabled' : ''}>${view.id ? 'なおす' : 'たす'}</button>
    ${!view.id ? '' : used ? '<p class="lb mid">引き落としが登録されているので けせません</p>' : '<button class="sub" data-a="deleteBank">このぎんこうを けす</button>'}</div>`;
}

function settingView() {
  const s = store.state, at = s.settings.lastExportedAt;
  return `<div class="scr">${head('せってい')}
    <div class="lb">ぎんこう</div><div class="paper">${s.banks.map(b => `<button class="row" data-a="editBank" data-v="${b.id}"><span>${esc(b.name)}</span><small>なおす ›</small></button>`).join('')}<button class="row" data-a="newBank"><span>＋ ぎんこうを たす</span></button></div>
    <div class="lb">データ</div><div class="paper"><button class="row" data-a="export"><span>ファイルに 書き出す<br><small>最後に書き出した日：${at ? at.replaceAll('-', '/') : 'まだ'}</small></span></button><button class="row" data-a="import"><span>ファイルから もどす</span></button></div>
    <p class="lb">データは このスマホの、このアプリの中だけにあります。月に1回くらい 書き出して「ファイル」に保存しておくと、消えたときや機種変更のときに もどせます。</p>
    <p class="lb">Safari と ホーム画面のアイコンでは、保存場所が別々です。ホーム画面に追加して、いつもアイコンから開いてください。プライベートブラウズでは使わないでください。</p>
    <p class="lb">オフライン：${offline}</p>${pic('yoha_hitoyasumi.png', 140, 'pic')}</div>`;
}

function startView() {
  const m = today.slice(0, 7), list = c.entriesOf(store.state, m).filter(e => !e.skip && e.val === null);
  return `<div class="scr"><div class="head" style="justify-content:center">${mLabel(m)}に なったよ</div>
    <div class="duo">${pic('funi_shy.png', 160)}${pic('yoha_pekori.png', 120)}</div><p class="mid">請求額が わかったら いれてね</p>
    <div class="paper">${list.map(e => `<div class="row"><span>${esc(e.item.name)}<br><small>${esc(bankOf(e.item.bankId).name)}・${e.day}日</small></span><span class="todo">未入力</span></div>`).join('')}</div>
    <button class="main" data-a="home">${mLabel(m)}を ひらく</button></div>`;
}

const brokenView = () => `<div class="done">${pic('funi_sad.png', 180)}<p>保存データが 読めませんでした。<br>元のデータは そのまま残しています。</p>
  <div><button class="main" data-a="exportRaw">読めなかったデータを 書き出す</button><button class="sub" data-a="import">バックアップから もどす</button></div></div>`;
const unavailableView = () => `<div class="done">${pic('funi_sad.png', 180)}<p>このブラウザでは 保存できません。<br>プライベートブラウズを切ってください。</p></div>`;

const views = {home: homeView, bank: bankView, entry: entryView, bill: billView, done: doneView, list: listView, form: formView, bankForm: bankFormView, setting: settingView, start: startView};
const icons = {home: '<path d="M4 11 12 4l8 7v9H4z"/>', list: '<path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/>', setting: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>'};

function targetExists() {
  if (view.name === 'bank') return !!bankOf(view.id);
  if (['entry', 'bill', 'done'].includes(view.name)) return !!entryOf(view.m, view.id);
  return !((view.name === 'form' || view.name === 'bankForm') && view.id) || !!(view.name === 'form' ? itemOf(view.id) : bankOf(view.id));
}

function render() {
  if (store.mode === 'corrupt' || store.mode === 'unavailable') {
    $('#app').innerHTML = store.mode === 'corrupt' ? brokenView() : unavailableView();
    return;
  }
  if (!targetExists()) view = {name: 'home'};
  const tab = {home: 'home', bank: 'home', entry: 'home', list: 'list', setting: 'setting'}[view.name];
  const locked = store.mode === 'readonly' ? '<p class="note">保存できない状態のため、変更を止めています。「せってい」から 書き出せます。</p>' : '';
  $('#app').innerHTML = locked + views[view.name]() + (tab ? `<nav class="tb">${[['home', 'ほーむ'], ['list', 'ひきおとし'], ['setting', 'せってい']]
    .map(([v, l]) => `<button data-a="go" data-v="${v}" class="${tab === v ? 'on' : ''}" ${tab === v ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${icons[v]}</svg>${l}</button>`).join('')}</nav>` : '');
}

function show(next) {
  view = next;
  if (!isInput()) {
    store.refresh();
    if (followToday) { followToday = false; month = today.slice(0, 7); if (['bank', 'entry'].includes(view.name)) view = {name: 'home'}; checkMonthStart(); }
  }
  render();
  window.scrollTo(0, 0);
}

// ---- 確認・保存 ----

function ask(text, yes = 'OK', no = '') {
  const d = $('#dlg');
  d.innerHTML = `<p>${esc(text)}</p><button class="main" value="yes">${esc(yes)}</button>${no ? `<button class="sub" value="no">${esc(no)}</button>` : ''}`;
  d.returnValue = '';
  d.showModal();
  return new Promise(resolve => {
    d.onclick = e => { const b = e.target.closest('button'); if (b) d.close(b.value); };
    d.onclose = () => resolve(d.returnValue === 'yes');
  });
}

async function report(result) {
  if (result === 'ok') return true;
  if (result === 'conflict') {
    if (await ask('別の画面で変更されています。\n最新を読み込んでから、もう一度 保存してください。', '最新を読み込む', 'あとで')) {
      store.refresh();
      if (!targetExists()) await ask('この引き落としや銀行は、別の画面で変わったため 保存できません。');
      render();
    }
    return false;
  }
  await ask({gone: '別の画面で消されているため、保存できません。', locked: '保存できない状態のため、変更を止めています。', failed: '保存できませんでした。'}[result]);
  if (store.mode !== 'ok') render();
  return false;
}
const save = async change => report(await store.commit(change));

// 画面の操作によらない保存。失敗しても利用者の入力は失われないため、知らせない
const quietSave = change => store.commit(change).catch(() => {});

function checkMonthStart() {
  const now = today.slice(0, 7), last = store.state.settings.lastOpenedMonth;
  if (store.mode !== 'ok' || (last && last >= now)) return;
  if (last && c.totalOf(store.state, now).missing) view = {name: 'start'};
  quietSave(s => { s.settings.lastOpenedMonth = now; });
}

async function deliver(text, name) {
  const file = new File([text], name, {type: 'application/json'});
  if (navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

// ---- 操作 ----

const patchMonth = patch => save(s => c.setMonthEntry(s, view.m, view.id, patch));
const backToBank = () => { month = view.m; show({name: 'bank', id: itemOf(view.id)?.bankId}); };
const toBill = (m, id) => { const e = entryOf(m, id); show({name: 'bill', m, id, typed: e.changed ? String(e.val) : ''}); };

const actions = {
  go: d => show({name: d.v}),
  home: () => show({name: 'home'}),
  backBank: backToBank,
  backList: () => show({name: 'list'}),
  backSetting: () => show({name: 'setting'}),
  month: d => { month = c.shiftMonth(month, +d.v); render(); },
  openBank: d => show({name: 'bank', id: d.v}),
  openEntry: d => {
    const e = entryOf(month, d.v);
    if (e.item.kind === 'variable' && !e.skip) toBill(month, d.v); else show({name: 'entry', m: month, id: d.v});
  },
  editAmount: () => toBill(view.m, view.id),
  key: d => {
    if (d.v === '⌫') view.typed = view.typed.slice(0, -1);
    else if ((view.typed + d.v).length <= 8) view.typed = String(+(view.typed + d.v));
    const amt = $('.amt');
    amt.textContent = yen(+view.typed);
    amt.classList.toggle('empty', view.typed === '');
    $('.keys .main').disabled = view.typed === '';
  },
  saveAmount: async () => {
    const {m, id, typed} = view;
    if (typed === '' || !await patchMonth({amount: +typed})) return;
    const done = {name: 'done', m, id};
    view = done;
    render();
    setTimeout(() => { if (view === done) backToBank(); }, 1500);
  },
  clearAmount: async () => { if (await patchMonth({amount: undefined})) backToBank(); },
  skip: async () => { if (await patchMonth({skip: true})) backToBank(); },
  unskip: async () => { if (await patchMonth({skip: undefined})) backToBank(); },
  deposit: async d => {
    const dep = c.depositOf(store.state, d.m, d.v);
    if (dep.done && dep.diff === 0) return actions.undeposit(d);
    const t = c.totalOf(store.state, d.m, d.v);
    if (t.missing && !await ask(`未入力が ${t.missing}件 あります。\n${yen(t.total)}で「いれた」にしますか？`, 'いれた', 'やめる')) return;
    if (!t.missing && dep.done && !await ask(`${yen(t.total)}で「いれた」にしなおしますか？`, 'いれた', 'やめる')) return;
    if (await save(s => c.setDeposit(s, d.m, d.v, t.total))) render();
  },
  undeposit: async d => {
    if (await ask('「いれた」を とりけしますか？', 'とりけす', 'やめる') && await save(s => c.setDeposit(s, d.m, d.v, undefined))) render();
  },
  newItem: () => show({name: 'form', f: {name: '', bankId: store.state.banks.length === 1 ? store.state.banks[0].id : '', freq: 'monthly', month: +today.slice(5, 7), day: 27, kind: 'fixed', amount: '', start: today.slice(0, 7), end: ''}}),
  editItem: d => {
    const i = itemOf(d.v);
    show({name: 'form', id: d.v, f: {...i, month: i.month ?? +today.slice(5, 7), amount: i.amount === null ? '' : String(i.amount)}});
  },
  set: d => { view.f[d.k] = d.v; clampDay(); render(); },
  saveItem: async () => {
    const data = readForm(view.f), id = view.id;
    if (formError(view.f)) return;
    const ok = await save(s => {
      if (!s.banks.some(b => b.id === data.bankId)) return false;
      if (!id) {
        s.items.push({id: uid('i'), ...data});
        s.settings.firstItemAt ??= today;
        return true;
      }
      const at = s.items.findIndex(i => i.id === id);
      if (at < 0) return false;
      s.items[at] = {id, ...data};
      return true;
    });
    if (ok) show({name: 'list'});
  },
  deleteItem: async () => {
    const id = view.id;
    if (await ask('過去の月からも消えます。\nやめた場合は「いつまで」を入れてください。\n本当に けしますか？', 'けす', 'やめる') && await save(s => c.removeItem(s, id))) show({name: 'list'});
  },
  newBank: () => show({name: 'bankForm', name_: ''}),
  editBank: d => show({name: 'bankForm', id: d.v, name_: bankOf(d.v).name}),
  saveBank: async () => {
    const name = view.name_.trim(), id = view.id;
    if (bankError()) return;
    const ok = await save(s => {
      if (!id) { s.banks.push({id: uid('b'), name}); return true; }
      const b = s.banks.find(x => x.id === id);
      if (!b) return false;
      b.name = name;
      return true;
    });
    if (ok) show({name: store.state.items.length || id ? 'setting' : 'home'});
  },
  deleteBank: async () => {
    const id = view.id;
    if (await ask('このぎんこうを けしますか？', 'けす', 'やめる') && await save(s => c.removeBank(s, id))) show({name: 'setting'});
  },
  export: async () => {
    if (!await deliver(JSON.stringify(store.state, null, 1), `kakeibo-${today}.json`)) return;
    await quietSave(s => { s.settings.lastExportedAt = today; });
    render();
  },
  exportRaw: () => deliver(store.raw, `kakeibo-broken-${today}.json`),
  import: () => $('#file').click(),
  update: () => {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true});
    waitingWorker.postMessage('activate');
  },
};

function clampDay() {
  if (view.f.freq === 'yearly') view.f.day = Math.min(+view.f.day, c.maxDayOf(+view.f.month));
}

let running = false;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || running) return;
  running = true;
  try { await actions[b.dataset.a](b.dataset); } finally { running = false; }
});

document.addEventListener('input', e => {
  const k = e.target.dataset.f;
  if (!k) return;
  if (k === 'bank') view.name_ = e.target.value;
  else view.f[k] = k === 'amount' ? e.target.value.normalize('NFKC').replace(/[,\s円]/g, '') : e.target.value;
  if (k === 'month') { clampDay(); render(); return; }
  const err = k === 'bank' ? bankError() : formError(view.f);
  $('#err').textContent = err;
  $('#save').disabled = !!err;
});

$('#file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const r = c.parseState(await file.text().catch(() => ''));
  if (r.kind !== 'ok') return void ask(r.kind === 'old' ? '以前の版のファイルなので 読み込めません。' : 'このファイルは 読み込めません。\n今のデータは 変わっていません。');
  if (!await ask('今のデータは すべて置き換わります。', '置き換える', 'やめる')) return;
  if (!await report(await store.replace(r.data))) return;
  view = {name: 'home'};
  checkMonthStart();
  render();
});

// ---- 日付・ほかの画面・更新 ----

function tick() {
  const now = c.dateText(new Date());
  if (now === today) return;
  if (now.slice(0, 7) !== today.slice(0, 7)) followToday = true;
  today = now;
  if (!isBusy()) show(view);
}
setInterval(tick, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  tick();
  if (!isBusy() && store.refresh()) render();
  navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
});
window.addEventListener('storage', () => { if (!isBusy() && store.refresh()) render(); });

async function setupOffline() {
  const set = text => { offline = text; if (view.name === 'setting' && !isBusy()) render(); };
  if (!navigator.serviceWorker) return set('このブラウザでは使えません');
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'});
    const found = w => { waitingWorker = w; if (view.name === 'home' && !isBusy()) render(); };
    const watch = w => w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && reg.active) found(w);
      if (w.state === 'activated') set('オフラインでも使えます');
      if (w.state === 'redundant' && !reg.active) set('準備ができていません');
    });
    if (reg.waiting && reg.active) found(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    set(reg.active ? 'オフラインでも使えます' : '準備しています');
  } catch { set(navigator.serviceWorker.controller ? 'オフラインでも使えます' : '準備ができていません'); }
}

store.load();
checkMonthStart();
render();
setupOffline();
