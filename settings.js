/*
 * 連絡ボード 設定（画面側）
 *
 * 上の帯の「設定」から開く。使わない項目を自分で隠せる（このスマホだけ・名前ごとに覚える）。
 * 仕事に必要な項目（連絡・振られたタスク・管理者の画面）は隠せない。
 * 暗証番号の変更も、ここから開く（pin.js）。
 */
(function () {
  // 隠せる項目。ここにないものは隠せない
  const HIDEABLE = [
    { key: 'handover', label: '申し送り', note: '次に出勤する人への伝言' },
    { key: 'manual', label: 'マニュアル', note: '手順やルール' },
    { key: 'todo', label: 'ToDo（タスクの中）', note: '自分だけのやることメモ' },
  ];
  const keyOf = () => 'hide:' + (me || '');
  function hiddenList() {
    try { const v = JSON.parse(localStorage.getItem(keyOf()) || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }

  /** その項目を隠しているか（index.html・tasks.js から使う） */
  window.hiddenItem = function (key) {
    return !!me && HIDEABLE.some(h => h.key === key) && hiddenList().includes(key);
  };

  function setHidden(key, hide) {
    const list = hiddenList().filter(k => k !== key);
    if (hide) list.push(key);
    localStorage.setItem(keyOf(), JSON.stringify(list));
  }

  function renderSettings() {
    const fixed = ['連絡'];
    if (isAdmin) fixed.push('出した連絡');
    fixed.push('振られたタスク');
    if (isAdmin) fixed.push('振ったタスク');
    if (isAdmin && myInfo && !['スタッフ', '社員', '準社員'].includes(myInfo.role)) fixed.push('スタッフ');

    const row = h => {
      const cb = el('input', { type: 'checkbox', style: 'width:24px;height:24px;flex:none;margin:0',
        onchange: e => { setHidden(h.key, !e.target.checked); renderNav(); renderSettings(); } });
      cb.checked = !hiddenItem(h.key);
      return el('label', { style: 'display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid #eee;cursor:pointer' },
        cb,
        el('span', { style: 'flex:1' }, el('b', {}, h.label), el('div', { class: 'meta', style: 'margin:2px 0 0' }, h.note)),
        el('span', { class: 'badge ' + (hiddenItem(h.key) ? 'gray' : 'green') }, hiddenItem(h.key) ? '隠している' : '表示'));
    };

    const themeNow = (() => { try { return localStorage.getItem('theme') || 'light'; } catch (e) { return 'light'; } })();
    const THEMES = [['light', '明るい'], ['dark', '暗い（ダーク）'], ['auto', 'スマホに合わせる']];
    const setTheme = t => { try { localStorage.setItem('theme', t); } catch (e) {} if (window.applyTheme) applyTheme(); renderSettings(); };

    show(
      notice && el('div', { class: 'ok-msg' }, notice),
      error && el('div', { class: 'msg' }, error),
      typeof pushParts === 'function' && el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, 'スマホに通知'),
        pushParts()),
      el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, '画面の明るさ'),
        el('div', { class: 'meta' }, '暗い画面（ダークモード）にできます。このスマホだけの設定です'),
        el('div', { class: 'chips', style: 'margin-top:10px' },
          THEMES.map(([k, label]) => el('button', { class: themeNow === k ? 'on' : '', 'aria-pressed': themeNow === k ? 'true' : 'false',
            onclick: () => setTheme(k) }, label)))),
      el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, '表示する項目'),
        el('div', { class: 'meta' }, 'チェックを外すと、その項目が下のメニューから消えます。いつでも戻せます（このスマホだけの設定です）'),
        HIDEABLE.map(row),
        el('div', { class: 'meta', style: 'margin-top:12px;padding-top:12px;border-top:1px solid #eee' },
          '仕事に必要なため隠せない項目：' + fixed.join('・'))),
      el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, '暗証番号'),
        el('div', { class: 'meta' }, '店長や本部からもらった番号を、自分の番号に変えられます'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn sub', onclick: () => go('pin') }, '暗証番号を変える'))),
      el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, '別の人に切り替える'),
        el('div', { class: 'meta' }, 'このスマホを別の人が使うときだけ押してください。押すと名前を選ぶ画面に戻ります'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn sub', onclick: () => {
            if (confirm(me + ' さんをやめて、名前を選ぶ画面に戻りますか？')) logout();
          } }, '別の人に切り替える'))),
      typeof openUpdates === 'function' && el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, 'アップデートのお知らせ'),
        el('div', { class: 'meta' }, '最近変わったことを見直せます'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn sub', onclick: () => openUpdates() }, 'お知らせを見る'))));
  }

  /* ---- 今の画面の仕組みに足す ---- */
  const origRender = render, origGo = go;

  render = function () {
    if (view === 'settings') { renderNav(); renderSettings(); return; }
    origRender();
  };

  go = async function (next, keepNotice) {
    // 隠した画面は開かない（連絡へ）
    if (hiddenItem(next)) next = 'notice';
    if (next !== 'settings') return origGo(next, keepNotice);
    view = 'settings'; error = '';
    if (!keepNotice) notice = '';
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    renderSettings();
  };
})();
