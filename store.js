import {emptyState, isValidState, parseState} from './core.js';

// localStorage は同じオリジンのほかのサイトと共有されるため、アプリ固有のキーにする
export const KEY = 'kakeibo.app.v1';

/**
 * mode: ok / readonly（書き込めないが読めている）/ corrupt（保存データが読めない）/ unavailable
 */
export function createStore(getStorage, locks) {
  const st = {mode: 'ok', state: emptyState(), raw: null};
  let failures = 0;

  const accept = raw => {
    const r = raw === null ? {kind: 'ok', data: emptyState()} : parseState(raw);
    st.raw = raw;
    if (r.kind === 'ok') st.state = r.data;
    st.mode = r.kind === 'ok' ? (st.mode === 'readonly' ? 'readonly' : 'ok') : 'corrupt';
  };

  st.load = () => {
    let raw;
    try { raw = getStorage().getItem(KEY); } catch { st.mode = 'unavailable'; return; }
    accept(raw);
    if (st.mode === 'corrupt') return;
    try {
      getStorage().setItem(`${KEY}.probe`, '1');
      getStorage().removeItem(`${KEY}.probe`);
    } catch { st.mode = raw === null ? 'unavailable' : 'readonly'; }
  };

  /** 別の画面で変わっていれば読み直し、変わったかどうかを返す */
  st.refresh = () => {
    let raw;
    try { raw = getStorage().getItem(KEY); } catch { return false; }
    if (raw === null || raw === st.raw) return false;
    accept(raw);
    return true;
  };

  // 確認と書き込みの間に別のタブが割り込まないよう、ひとまとまりで行う
  const exclusive = fn => locks ? locks.request(KEY, fn) : Promise.resolve(fn());

  const write = next => {
    if (!isValidState(next)) return 'failed';
    const text = JSON.stringify(next);
    try { getStorage().setItem(KEY, text); } catch {
      if (++failures >= 2 && st.mode === 'ok') st.mode = 'readonly';
      return 'failed';
    }
    failures = 0;
    Object.assign(st, {state: next, raw: text, mode: 'ok'});
    return 'ok';
  };

  // 保存データだけが消えた場合は、手元のデータを書き戻せるよう、別の画面での変更とはみなさない
  const changedElsewhere = () => {
    try {
      const now = getStorage().getItem(KEY);
      return now !== null && now !== st.raw;
    } catch { return false; }
  };

  /** change は複製したデータを書き換える。対象が無くなっていたら false を返す */
  st.commit = change => exclusive(() => {
    if (st.mode !== 'ok') return 'locked';
    if (changedElsewhere()) return 'conflict';
    const next = structuredClone(st.state);
    if (change(next) === false) return 'gone';
    return write(next);
  });

  st.replace = data => exclusive(() => {
    if (st.mode !== 'ok' && st.mode !== 'corrupt') return 'locked';
    return changedElsewhere() ? 'conflict' : write(data);
  });
  return st;
}
