/*
 * 連絡ボード スタッフ管理（画面側）
 *
 * 店長は自分の店、SVは担当店舗、本部は全店舗の人を、追加・変更・仮の暗証番号の発行ができる。
 * 暗証番号そのものはサーバーから来ない（発行したときに、その場で1回だけ見せる）。
 * サーバー側はコード.gs の getStaffAdmin / saveStaff / issuePin を使う。
 */
(function () {
  let sData = null;      // { stores, roles, canArea, list }
  let sStore = '';       // 見ている店舗
  let sOpen = '';        // 開いている人（'+' は追加）
  let sForm = {};        // 入力中の内容
  let sIssued = null;    // { name, pin } 発行したばかりの番号
  let sBusy = false;
  let sShowOff = false;  // 在籍していない人も見る

  const canUse = () => isAdmin && myInfo && !['スタッフ', '社員', '準社員'].includes(myInfo.role);

  /** 右上の店名のボタンで、この一覧の店を全部選べるか（選べるなら、画面の中の店舗えらびは出さない） */
  const byHeader = () => {
    const area = (myInfo && myInfo.area) || [];
    return area.length > 1 && sData.stores.indexOf(viewStore) >= 0 && sData.stores.every(s => area.indexOf(s) >= 0);
  };
  function pickStore(v) { sStore = v; sOpen = ''; sIssued = null; notice = ''; }

  async function load() {
    if (!pin) { render(); return; }
    if (!sData) loading();
    try {
      sData = checked(await call('getStaffAdmin', me, pin));
      if (sData.stores.indexOf(sStore) < 0) sStore = sData.stores.indexOf(viewStore) >= 0 ? viewStore : sData.stores[0] || '';
    } catch (e) { if (view === 'staff') error = staffError(e); }
    if (view === 'staff') render();
  }

  /** サーバーからの返事が正しい形か確かめる（古いサーバーや別の関数と取り違えたとき） */
  function checked(r) {
    if (!r || !Array.isArray(r.stores) || !Array.isArray(r.list)) {
      sData = null;
      throw new Error('スタッフの一覧を読み込めませんでした。本部に「サーバーの更新（最新のコード.gs）」を頼んでください。');
    }
    return r;
  }

  function staffError(e) {
    const m = String(e && e.message || e);
    if (m.includes('不正な操作')) return 'まだこの機能が使えません。本部に「サーバーの更新」を頼んでください。';
    return handleAdminError(e);
  }

  function openForm(p) {
    sIssued = null; error = ''; notice = '';
    if (!p) { sOpen = '+'; sForm = { name: '', store: sStore, role: sData.roles[sData.roles.length - 1], active: true, area: '' }; }
    else { sOpen = p.name; sForm = { orig: p.name, name: p.name, store: p.store, role: p.role, active: p.active, area: p.area.join('、') }; }
    render();
  }

  async function save() {
    if (sBusy) return;
    if (!String(sForm.name || '').trim()) { error = '名前を書いてください。'; render(); return; }
    const renamed = sForm.orig && sForm.name.trim() !== sForm.orig;
    if (renamed && !confirm(sForm.orig + ' さんの名前を「' + sForm.name.trim() + '」に変えますか？\n今までの連絡・タスクなどの記録も新しい名前になります。\n本人は、新しい名前を選んで入り直します（暗証番号はそのまま）。')) return;
    sBusy = true; error = ''; render();
    try {
      sData = checked(await call('saveStaff', me, pin, sForm));
      notice = renamed ? sForm.orig + ' さんの名前を「' + sForm.name.trim() + '」に変えました。本人に、新しい名前を選んで入り直すよう伝えてください（暗証番号はそのまま）。'
        : (sForm.orig || sForm.name.trim()) + ' さんを' + (sForm.orig ? '変更しました。' : '追加しました。続けて「仮の暗証番号を発行」すると、本人だけが入れるようになります。');
      const added = sForm.orig ? '' : sForm.name.trim();
      sOpen = added; sForm = {};
      if (added) { const p = sData.list.find(x => x.name === added); if (p) { sOpen = ''; openForm(p); notice = added + ' さんを追加しました。続けて「仮の暗証番号を発行」すると、本人だけが入れるようになります。'; } }
      else sOpen = '';
    } catch (e) { error = staffError(e); }
    sBusy = false; render();
  }

  async function issue(name) {
    if (sBusy) return;
    if (!confirm(name + ' さんの仮の暗証番号を発行しますか？\n今の番号と、今入っているスマホは使えなくなります（新しい番号で入り直しになります）。')) return;
    sBusy = true; error = ''; render();
    try {
      const r = await call('issuePin', me, pin, name);
      if (!r || !/^\d{4}$/.test(String(r.pin))) throw new Error('番号を発行できませんでした。本部に「サーバーの更新（最新のコード.gs）」を頼んでください。');
      sIssued = r;
      const p = sData.list.find(x => x.name === name);
      if (p) p.hasPin = true;
    } catch (e) { error = staffError(e); }
    sBusy = false; render();
  }

  /** 本人にLINEで送る文（仮の番号・入り方・番号の変え方） */
  function pinText(r) {
    const url = location.href.split('#')[0].split('?')[0];
    return [r.name + ' さん', '', '連絡ボードの仮の暗証番号です。', '暗証番号：' + r.pin, '',
      '【入り方】', '1. 下のアドレスを開く', '2. 店舗と自分の名前を選ぶ', '3. 上の暗証番号を入れて入る', '',
      '入ったら、右上の「設定」→「暗証番号を変える」で自分だけの番号に変えてください。', '', url].join('\n');
  }

  async function copyPin(r) {
    try { await navigator.clipboard.writeText(pinText(r)); notice = 'コピーしました。LINEなどに貼り付けて、本人に送ってください。'; }
    catch (e) { error = 'コピーできませんでした。番号をメモして伝えてください。'; }
    render();
  }

  /** 最後に使った日（今日・昨日・M/D） */
  function seenText(t) {
    if (!t) return '';
    const d = new Date(t), now = new Date();
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 864e5);
    return diff <= 0 ? '今日' : diff === 1 ? '昨日' : (d.getMonth() + 1) + '/' + d.getDate();
  }

  function sel(value, options, onchange) {
    return el('select', { onchange: e => onchange(e.target.value) },
      options.map(o => el('option', { value: o, selected: o === value }, o)));
  }

  function editBox(p) {
    const isNew = !p;
    const roleOpts = p && sData.roles.indexOf(p.role) < 0 ? [p.role].concat(sData.roles) : sData.roles;
    return el('div', { class: 'card form', style: 'margin:8px 0 12px' },
      el('label', {}, '名前', el('input', { type: 'text', value: sForm.name, maxlength: '20', placeholder: '例：山田 花子',
        oninput: e => { sForm.name = e.target.value; } })),
      el('div', { class: 'meta' }, isNew ? '同じ名前の人がいるときは「山田 花子」のように区別してください。'
        : '名前を変えると、今までの記録も新しい名前になります。本人は新しい名前で入り直します。'),
      el('label', {}, '役割', sel(sForm.role, roleOpts, v => { sForm.role = v; render(); })),
      sData.stores.length > 1 && el('label', {}, '店舗', sel(sForm.store, sData.stores, v => { sForm.store = v; })),
      sData.canArea && sForm.role === 'SV' && el('label', {}, '担当店舗（「、」で区切る）',
        el('input', { type: 'text', value: sForm.area, placeholder: '例：船橋店、八千代店', oninput: e => { sForm.area = e.target.value; } })),
      !isNew && el('label', { style: 'display:flex;align-items:center;gap:8px' },
        el('input', { type: 'checkbox', checked: sForm.active, onchange: e => { sForm.active = e.target.checked; } }),
        '在籍している（外すと、この人はボードに入れなくなります）'),
      el('div', { style: 'display:flex;gap:8px;margin-top:12px' },
        el('button', { class: 'btn ok', style: 'flex:1', disabled: sBusy, onclick: save }, sBusy ? '保存しています…' : (isNew ? '追加する' : '保存する')),
        el('button', { class: 'btn sub', onclick: () => { sOpen = ''; sIssued = null; error = ''; render(); } }, 'とじる')),
      !isNew && el('div', { style: 'margin-top:16px;border-top:1px solid #e5e5ea;padding-top:12px' },
        el('div', { style: 'font-weight:700' }, '暗証番号'),
        sIssued && sIssued.name === p.name
          ? el('div', { style: 'margin-top:8px;padding:12px;border-radius:12px;background:#fef9c3;text-align:center' },
              el('div', { class: 'meta' }, p.name + ' さんの仮の暗証番号'),
              el('div', { style: 'font-size:36px;font-weight:800;letter-spacing:10px;margin:4px 0' }, sIssued.pin),
              el('div', { class: 'meta' }, 'この番号は、とじると二度と表示されません。本人には、入ったあと右上の「設定」→「暗証番号を変える」から自分の番号に変えてもらってください。'),
              el('a', { class: 'btn line', target: '_blank', rel: 'noopener', href: 'https://line.me/R/share?text=' + encodeURIComponent(pinText(sIssued)) }, 'LINEで本人に送る'),
              el('button', { class: 'linkbtn', style: 'width:100%;min-height:44px', onclick: () => copyPin(sIssued) }, '文をコピーする（メールなどで送るとき）'),
              el('div', { class: 'hint', style: 'text-align:left' }, '送り先は本人だけにしてください（グループには送らない）。入り方とボードのアドレスも一緒に入ります。'))
          : el('div', {},
              el('div', { class: 'meta', style: 'margin:4px 0 8px' }, p.hasPin ? '設定されています（番号はだれにも見えません）。忘れたときは、仮の番号を発行し直します。' : 'まだありません。発行すると、この番号を知っている本人だけが入れるようになります。'),
              el('button', { class: 'btn main', style: 'width:100%', disabled: sBusy, onclick: () => issue(p.name) },
                p.hasPin ? '仮の暗証番号を発行し直す' : '仮の暗証番号を発行する'))));
  }

  function row(p) {
    const open = sOpen === p.name;
    return el('div', {},
      el('button', { class: 'card', disabled: !p.editable,
        style: 'display:flex;align-items:center;gap:10px;width:100%;text-align:left;margin:0 0 8px;border:none;cursor:' + (p.editable ? 'pointer' : 'default') + (p.active ? '' : ';opacity:.6'),
        onclick: () => { if (!p.editable) return; if (open) { sOpen = ''; sIssued = null; render(); } else openForm(p); } },
        el('span', { class: 'avatar r-' + p.role, style: 'flex:none' }, p.name.slice(0, 1)),
        el('span', { style: 'flex:1;min-width:0' },
          el('div', { style: 'font-weight:700' }, p.name),
          el('div', { class: 'badges', style: 'margin-top:4px' },
            el('span', { class: 'badge gray' }, p.role),
            p.role === 'SV' && p.area.length > 0 && el('span', { class: 'badge gray' }, '担当 ' + p.area.join('・')),
            !p.active && el('span', { class: 'badge red' }, '在籍していない'),
            p.active && typeof p.seen === 'number' && (p.seen ? el('span', { class: 'badge blue' }, '入った・最後 ' + seenText(p.seen)) : el('span', { class: 'badge red' }, 'まだ入っていない')),
            p.active && p.seen > 0 && (p.push ? el('span', { class: 'badge green' }, '通知オン') : el('span', { class: 'badge gray' }, '通知オフ')),
            p.hasPin ? el('span', { class: 'badge green' }, '暗証番号あり') : el('span', { class: 'badge yellow' }, '暗証番号なし'))),
        el('span', { class: 'meta', style: 'flex:none' }, p.editable ? (open ? '▲' : '変更 ›') : '')),
      open && editBox(p));
  }

  function renderStaff() {
    if (!canUse()) {
      show(el('div', { class: 'msg' }, '店長・SV・本部だけが見られます。'),
        el('button', { class: 'btn sub', style: 'width:100%', onclick: () => go('notice') }, 'もどる'));
      return;
    }
    if (!pin) { renderPinForm(); return; }
    if (!sData) { show(error ? el('div', { class: 'msg' }, error) : el('div', { class: 'loading' }, '読み込み中…')); return; }
    const header = byHeader();
    if (header && sStore !== viewStore) pickStore(viewStore);
    const inStore = sData.list.filter(p => p.store === sStore);
    const on = inStore.filter(p => p.active), off = inStore.filter(p => !p.active);
    const noPin = on.filter(p => !p.hasPin).length;
    const entered = on.filter(p => p.seen).length;
    const notYet = on.filter(p => !p.seen);
    show(
      error && el('div', { class: 'msg' }, error),
      notice && el('div', { class: 'ok-msg' }, notice),
      !header && sData.stores.length > 1 && el('label', { class: 'storepick' }, el('span', {}, '店舗'),
        sel(sStore, sData.stores, v => { pickStore(v); render(); })),
      el('div', { class: 'note' }, sStore + '：在籍 ' + on.length + '名' + (noPin ? '（暗証番号なし ' + noPin + '名）' : '') + '。名前を押すと変更できます。'),
      on.length > 0 && on.every(p => typeof p.seen === 'number') && el('div', { class: 'card', style: 'margin:0 0 10px' },
        el('div', { style: 'font-weight:700' }, 'ボードに入った人　' + entered + ' / ' + on.length + '名'),
        el('div', { style: 'height:8px;border-radius:4px;background:#e5e5ea;margin:8px 0 6px;overflow:hidden' },
          el('div', { style: 'height:100%;background:#34c759;width:' + Math.round(entered / on.length * 100) + '%' })),
        el('div', { class: 'meta' }, notYet.length ? 'まだの人：' + notYet.map(p => p.name).join('、') : '全員入りました')),
      sOpen === '+' ? editBox(null) : el('button', { class: 'newbtn', onclick: () => openForm(null) }, '＋ 人を追加'),
      on.map(row),
      off.length > 0 && el('button', { class: 'linkbtn', style: 'width:100%;min-height:44px', onclick: () => { sShowOff = !sShowOff; render(); } },
        (sShowOff ? '▲ ' : '▼ ') + '在籍していない人（' + off.length + '名）'),
      sShowOff && off.map(row),
      el('div', { class: 'meta', style: 'margin:16px 4px' }, 'ここで変えられない人（自分・同じ役割以上の人）は本部に頼んでください。'));
  }

  /* ---- 今の画面の仕組みに足す ---- */
  const origRender = render, origGo = go, origNav = renderNav, origLogout = logout;

  render = function () {
    if (view === 'staff') { renderNav(); renderStaff(); return; }
    origRender();
  };

  go = async function (next, keepNotice) {
    if (next !== 'staff') return origGo(next, keepNotice);
    view = 'staff'; error = '';
    if (!keepNotice) notice = '';
    sOpen = ''; sIssued = null;
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    render();
    if (canUse()) load();
  };

  renderNav = function () {
    origNav();
    if (!canUse()) return;
    nav.append(el('button', { class: view === 'staff' ? 'on' : '', onclick: () => go('staff') }, navIcon('staff'), 'スタッフ'));
  };

  logout = function () {
    sData = null; sStore = ''; sOpen = ''; sIssued = null;
    return origLogout();
  };
})();
