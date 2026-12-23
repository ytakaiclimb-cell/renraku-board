/*
 * 連絡ボード 暗証番号の変更（画面側）
 *
 * 上の帯の「暗証番号」から開く。管理者からもらった仮の番号を、自分の番号に変えられる。
 * サーバー側はコード.gs の changePin を使う。古いサーバーのときは案内だけ出す。
 */
(function () {
  let pinBusy = false;

  function box(id, label) {
    return el('div', { style: 'margin-top:14px' },
      el('label', { for: id, style: 'font-weight:700' }, label),
      el('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '4', pattern: '[0-9]*', id,
        style: 'width:100%;min-height:52px;margin-top:6px;border-radius:10px;border:1px solid #d4d0c8;font-size:24px;letter-spacing:12px;text-align:center' }));
  }

  /** 自分の番号に変えた印（はじめの設定で使う） */
  const markMine = () => { try { localStorage.setItem('pinMine:' + me, '1'); } catch (e) {} };

  /** 入力欄とボタン。redraw＝描き直し、done＝変え終わったとき（暗証番号の画面と「はじめの設定」の両方で使う） */
  function pinParts(redraw, done) {
    const hasPin = !!(myInfo && myInfo.pinAuth);
    const val = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const save = async () => {
      if (pinBusy) return;
      const oldP = val('pin-old'), a = val('pin-new'), b = val('pin-new2');
      if (hasPin && !/^\d{4}$/.test(oldP)) { error = '今の暗証番号を4けたで入れてください。'; redraw(); return; }
      if (!/^\d{4}$/.test(a)) { error = '新しい暗証番号を4けたで入れてください。'; redraw(); return; }
      if (a !== b) { error = '新しい暗証番号が、確認用と合っていません。'; redraw(); return; }
      pinBusy = true; error = ''; redraw();
      try {
        const r = await call('changePin', me, oldP, a);
        token = r.token; localStorage.setItem(TOKEN_KEY, token);
        if (myInfo) myInfo.pinAuth = true;
        pinBusy = false;
        markMine();
        done();
      } catch (e) {
        pinBusy = false;
        const m = String(e && e.message || e).replace(/^.*Error:\s*/, '');
        error = m.includes('不正な操作') ? 'まだこの機能が使えません。本部に「サーバーの更新」を頼んでください。' : m;
        redraw();
      }
    };
    return [
      el('div', { class: 'meta', style: 'margin-top:6px' }, hasPin
        ? '店長や本部からもらった番号を、自分だけが知っている番号に変えられます。'
        : '決めると、次からこの番号で入るようになります（ほかの人があなたの名前で入れなくなります）。'),
      hasPin && box('pin-old', '今の暗証番号'),
      box('pin-new', '新しい暗証番号（4けた）'),
      box('pin-new2', '新しい暗証番号（確認のため、もう一度）'),
      el('div', { class: 'meta', style: 'margin-top:8px' }, '1111 や 1234 のような番号は使えません。誕生日もさけてください。'),
      error && el('div', { class: 'msg', style: 'margin:12px 0 0' }, error),
      el('button', { class: 'btn ok', style: 'width:100%;margin-top:14px', disabled: pinBusy, onclick: save },
        pinBusy ? '変えています…' : (hasPin ? '変える' : '決める'))];
  }
  window.pinParts = pinParts;

  function renderPin() {
    const hasPin = !!(myInfo && myInfo.pinAuth);
    show(el('div', { class: 'login' },
      el('h2', { style: 'margin:0;font-size:18px' }, hasPin ? '暗証番号を変える' : '暗証番号を決める'),
      pinParts(renderPin, () => {
        notice = '暗証番号を変えました。次に入るときから新しい番号を使います。（ほかのスマホで入っていた場合は、そちらは入り直しになります）';
        go('notice', true);
      }),
      el('button', { class: 'linkbtn', style: 'width:100%;min-height:44px;margin-top:6px', onclick: () => go('settings') }, 'やめる')));
    const first = document.getElementById(hasPin ? 'pin-old' : 'pin-new');
    if (first && !error) setTimeout(() => first.focus(), 0);
  }

  /* ---- 今の画面の仕組みに足す ---- */
  const origRender = render, origGo = go, origWho = renderWho;

  render = function () {
    if (view === 'pin') { renderNav(); renderPin(); return; }
    origRender();
  };

  go = async function (next, keepNotice) {
    if (next !== 'pin') return origGo(next, keepNotice);
    view = 'pin'; error = '';
    if (!keepNotice) notice = '';
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    renderPin();
  };

  renderWho = function () {
    origWho();
    if (!me) return;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '3');
    const g = document.createElementNS(NS, 'path');
    g.setAttribute('d', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z');
    svg.append(c, g);
    const b = el('button', { class: 'topbtn gear', onclick: () => go('settings'), 'aria-label': '設定', title: '設定' });
    b.append(svg);
    who.append(b);
  };
})();
