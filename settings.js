/*
 * 連絡ボード 設定（画面側）
 *
 * 上の帯の「設定」から開く。使わない項目を自分で隠せる（このスマホだけ・名前ごとに覚える）。
 * 仕事に必要な項目（連絡・振られたタスク・管理者の画面）は隠せない。
 * 店長・SV・本部は、店ごとに「やること」「タスク」などを出さないようにできる（店の全員に効く。連絡だけの店にもできる）。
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
    if (!me) return false;
    if (key !== 'tasks' && storeOff(key)) return true; // 店の設定（タスクは tasks.js で決める）
    return HIDEABLE.some(h => h.key === key) && hiddenList().includes(key);
  };

  function setHidden(key, hide) {
    const list = hiddenList().filter(k => k !== key);
    if (hide) list.push(key);
    localStorage.setItem(keyOf(), JSON.stringify(list));
  }

  /* ---- 店で使う項目（店長・SV・本部） ---- */
  const USE = [
    ['daily', 'やること', '毎日・毎週・毎月のチェックリスト'],
    ['tasks', 'タスク', '人に振る仕事と、自分用のToDo'],
    ['weekly', '週のまとめ', '店長以上に出るまとめと、月曜の通知'],
    ['handover', '申し送り', '次に出勤する人への伝言'],
    ['manual', 'マニュアル', '手順やルール'],
  ];
  let useSaving = false;
  async function saveUse(stores, off, msg) {
    if (useSaving) return;
    if (!pin) { renderPinForm(); return; }   // 合言葉を入れたら、設定に戻ってくる
    const prev = storeOffs;
    storeOffs = Object.assign({}, storeOffs);
    stores.forEach(s => { storeOffs[s] = off; });
    useSaving = true; error = ''; notice = '';
    renderNav(); renderSettings();
    try { storeOffs = await call('setStoreUse', me, pin, stores, off); notice = msg; saveCache(); }
    catch (e) { storeOffs = prev; error = handleAdminError(e); }
    useSaving = false;
    renderNav();
    if (view === 'settings') { renderSettings(); if (error) window.scrollTo(0, 0); }
  }
  function storeUseCard() {
    if (!isAdmin || !myInfo || !['店長', 'SV', '本部'].includes(myInfo.role)) return null;
    const store = viewStore || myInfo.store, area = myInfo.area || [store];
    const off = (storeOffs || {})[store] || [];
    const row = ([key, label, note]) => {
      const isOff = off.includes(key);
      const cb = el('input', { type: 'checkbox', disabled: useSaving, style: 'width:24px;height:24px;flex:none;margin:0',
        onchange: () => saveUse([store], isOff ? off.filter(k => k !== key) : off.concat(key), store + 'の「' + label + '」を' + (isOff ? '出すようにしました。' : '出さないようにしました。')) });
      cb.checked = !isOff;
      return el('label', { style: 'display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid rgba(128,128,128,.2);cursor:pointer' }, cb,
        el('span', { style: 'flex:1' }, el('b', {}, label), el('div', { class: 'meta', style: 'margin:2px 0 0' }, note)),
        el('span', { class: 'badge ' + (isOff ? 'gray' : 'green') }, isOff ? '出さない' : '出す'));
    };
    const onNames = USE.filter(u => !off.includes(u[0])).map(u => u[1]);
    const allOff = off.length === USE.length;
    return el('div', { class: 'card' },
      el('h2', { style: 'margin:0 0 4px' }, '店で使う項目（' + store + '）'),
      el('div', { class: 'meta' }, 'はじめは「連絡」だけです。使いたい項目にチェックを入れると、' + store + 'の全員の画面に出ます。外しても、書いた内容は残ります' +
        (area.length > 1 ? '。ほかの店は、上の「見ている店舗」を切り替えてください' : '')),
      USE.map(row),
      off.includes('tasks') && el('div', { class: 'hint' }, 'タスクは、振られて終わっていないものがある人にだけ、終わるまで出ます。SVと本部にはいつも出ます'),
      el('div', { class: 'actions', style: 'flex-wrap:wrap' },
        el('button', { class: 'btn sub', disabled: useSaving, onclick: () => {
          if (allOff) saveUse([store], [], store + 'で全部の項目を出すようにしました。');
          else if (confirm(store + 'を「連絡だけ」にしますか？\nやること・タスク・週のまとめ・申し送り・マニュアルが、店の全員の画面から消えます（いつでも戻せます）。')) saveUse([store], USE.map(u => u[0]), store + 'を「連絡だけ」にしました。');
        } }, allOff ? '全部出す' : '連絡だけにする'),
        area.length > 1 && el('button', { class: 'btn sub', disabled: useSaving, onclick: () => {
          if (confirm('担当の' + area.length + '店舗を、全部' + store + 'と同じ設定にしますか？\n出す項目：' + ['連絡'].concat(onNames).join('・'))) saveUse(area, off.slice(), area.length + '店舗を同じ設定にしました。');
        } }, '担当の' + area.length + '店舗を同じにする')));
  }

  function renderSettings() {
    const fixed = ['連絡'];
    if (isAdmin) fixed.push('出した連絡');
    if (!storeOff('tasks')) fixed.push('振られたタスク');
    if (isAdmin && !storeOff('tasks')) fixed.push('振ったタスク');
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
        HIDEABLE.filter(h => !storeOff(h.key === 'todo' ? 'tasks' : h.key)).map(row),
        el('div', { class: 'meta', style: 'margin-top:12px;padding-top:12px;border-top:1px solid #eee' },
          '仕事に必要なため隠せない項目：' + fixed.join('・'))),
      storeUseCard(),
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
      typeof openGuide === 'function' && el('div', { class: 'card' },
        el('h2', { style: 'margin:0 0 4px' }, 'はじめの設定・使い方'),
        el('div', { class: 'meta' }, 'ホーム画面に置く・暗証番号・通知の設定と、使い方をもう一度見られます'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn sub', onclick: () => openMovie() }, '使い方の動画'),
          el('button', { class: 'btn sub', onclick: () => openGuide() }, 'はじめの設定を見る'))),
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
