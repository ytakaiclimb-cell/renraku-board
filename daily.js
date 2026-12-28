/*
 * 連絡ボード 毎日のやること（日常タスク）
 *
 * 店ごとのチェック表。やった人が押すと「済 名前 時刻」が付き、朝4時に全部が未チェックに戻る。
 * 店長・社員・準社員（とSV・本部）は、自分の店の項目の内容・優先度を書き換えたり、足したり外したりできる。
 * 管理者は、前の日に誰が何をやったかも見られる。
 * 毎週・毎月の項目は、その日になると出て、やるまで残る（「その日だけ」にした項目は、過ぎたら消える）。
 * サーバー側は コード.gs の dailyApi（「日常タスク」「日常記録」シート）。
 */
(function () {
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  const CATS = ['掃除', '店舗メンテナンス', 'セット準備', 'その他', '最優先'];
  let dData = null;        // { store, today, date, canEdit, items:[{id,prio,text,cat,ask,active}], done:{id:{name,at}} }
  let dLoading = null;
  let dLoaded = 0;
  let dFor = '';           // 誰・どの店の分を読んだか
  let dEdit = false;       // 書き換えの画面か
  let dEditId = '';        // 開いている項目のID（'new' は足すとき）
  let dDate = '';          // 管理者が見ている日（空なら今日）
  let dLog = null;         // 「手が空いたら」のこの7日間の記録（開いているときだけ）{ key, loading, error, days }
  // 店だけのチェックリスト（決まった分類以外＝開店準備・閉店作業など）と、全店共通のやることを分けて出す
  const TAB_KEY = 'renraku_daily_tab';
  let dTab = localStorage.getItem(TAB_KEY) || 'check';   // check（店のチェックリスト）／common（全店共通）／spare（手が空いたら。社員・準社員・店長・SV）
  const isCheck = x => CATS.indexOf(x.cat) < 0;
  // 手が空いたときの仕事の分類。ほかの一覧や残り件数には混ぜない
  const SPARE = '手が空いたら';
  const sample = !inGas && !useApi;

  /** くり返しの言い方（サーバーの repText_ と同じ） */
  function repLabel(r) {
    if (!r || !r.days.length) return '';
    return (r.kind === 'w' ? '毎週 ' + r.days.map(d => WEEK[d]).join('・') : '毎月 ' + r.days.map(d => d === 31 ? '末日' : d + '日').join('・')) +
      (r.once ? '（その日だけ）' : '');
  }

  // 「毎週 月」（その日だけ、ではない）＝月曜の朝4時に出て、その週にだれかが1回やれば翌週まで出ない →「週1回」と見せる
  const isOnceAWeek = r => !!r && r.kind === 'w' && !r.once && r.days.length === 1 && r.days[0] === 1;
  const repName = x => isOnceAWeek(x.rep) ? '週1回' : x.repText;

  /* ---- 見本モード ---- */
  const mock = sample && (() => {
    const base = [
      [0, '受付、店長指示、電話応対、インスト', '最優先'], [1, 'ビギナー接客\n※常連さん、スクール生への接客は〇分まで', '最優先'],
      [2, 'レンタルシューズ片す', '掃除'], [3, '受付（カウンター、カルトン、POS乾拭き）', '掃除'], [4, '物販（乾拭き）', '掃除'],
      [5, '水道掃除', '掃除'], [14, 'テープ直し', '店舗メンテナンス'], [16, '商品在庫補充', '店舗メンテナンス'],
      [24, 'ビス、ボルト仕分け', 'セット準備'], [101, 'インスタ投稿', 'その他', true],
      [1.01, 'アルソック警備解除\n平日12:30／土日祝9:30', '開店準備'], [1.02, 'のぼり、パンフレット出し\n平日12:30／土日祝9:30', '開店準備'],
      [1.19, '入金・両替', '開店後', false, { kind: 'w', days: [5] }], [1.34, '段ボールゴミ出し', 'ゴミ出し', false, { kind: 'w', days: [1], once: true }],
      [1.39, '窓、ガラス掃除', '曜日掃除', false, { kind: 'w', days: [1] }], [15, 'スポットクーラーフィルター掃除', '掃除', false, { kind: 'm', days: [13] }],
      [1.11, 'オープンインスタストーリー投稿', '開店後'], [1.26, 'レジ締め\n平日21:00／土日祝18:00', '閉店作業'],
      [201, '保育園・学校への営業\n1〜2時間／店内(電話)・外出\n店長への確認：発信前', SPARE, true],
      [202, 'チラシ配り・ポスティング\n1〜2時間／外出\n店長への確認：実施前', SPARE, true],
      [203, '更衣室の模様替え\n30分／店内', SPARE, true],
    ];
    const items = {};
    const done = { 'A店|2026-12-12': {} };
    const today = '2026-12-13';
    let seq = 1;
    const list = (who, store, date, canEdit) => {
      if (!items[store]) items[store] = base.map(b => ({ id: 'd' + seq++, prio: b[0], text: b[1], cat: b[2], ask: !!b[3], active: true, rep: b[4] || null }));
      if (store === 'A店' && !Object.keys(done['A店|2026-12-12']).length) {
        done['A店|2026-12-12'][items[store][2].id] = { name: '鈴木', at: '18:40' };
        done['A店|2026-12-12'][items[store][3].id] = { name: '佐藤', at: '19:05' };
        done['A店|2026-12-12'][items[store].find(x => x.cat === SPARE).id] = { name: '森', at: '14:20' };
      }
      items[store].forEach(x => { // 見本では、決まった日付を入れておく
        x.show = x.rep ? !(x.rep.kind === 'w' && x.rep.once) : undefined;
        x.repText = repLabel(x.rep);
        x.since = !x.rep ? '' : x.rep.kind === 'w' ? '2026-12-11' : today;
        x.next = x.rep ? '2026-12-14' : ''; x.last = x.rep ? { d: '2026-12-07', name: '鈴木' } : null;
      });
      return { store, today, date, canEdit, later: items[store].filter(x => x.active && x.show === false), done: Object.assign({}, done[store + '|' + date] || {}),
        items: items[store].filter(x => canEdit || (x.active && x.show !== false)).sort((a, b) => a.prio - b.prio).map(x => Object.assign({}, x)) };
    };
    return (who, p, action, d) => {
      const m = (window.__sampleStaff || []).find(s => s.name === who) || { role: who === '鈴木' ? 'スタッフ' : '店長', store: 'A店', area: [] };
      const store = d.view || 'A店';
      const canEdit = m.role !== 'スタッフ' && !!p;
      const key = store + '|' + today;
      if (action === 'check') {
        done[key] = done[key] || {};
        if (d.done) done[key][d.id] = { name: who, at: '今' }; else delete done[key][d.id];
      } else if (action === 'save') {
        if (!canEdit) return Promise.reject(new Error('合言葉が違うか、管理者として登録されていません。'));
        const it = d.item;
        if (it.id) Object.assign(items[store].find(x => x.id === it.id), it, { prio: Number(it.prio) || 0 });
        else items[store].push(Object.assign({ active: true }, it, { id: 'd' + seq++, prio: Number(it.prio) || 0 }));
      }
      const isMgr = m.role !== 'スタッフ';
      const date = isMgr && d.date ? d.date : today;
      return new Promise(r => setTimeout(() => r(JSON.parse(JSON.stringify(list(who, store, date, canEdit)))), 120));
    };
  })();

  /* ---- このスマホに今日の分を覚えておき、開いたらすぐ出す（そのあと新しくする） ---- */
  // 店ごとに覚える。開いた直後（見ている店舗がまだ決まらないとき）は、前に見た店の分を出す
  const saveKey = store => 'renraku_daily_' + me + '|' + store;
  const lastKey = () => 'renraku_daily_' + me + '|';
  function localToday() {
    const d = new Date(Date.now() - 4 * 3600e3); // 朝4時で日が変わる
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function saveLocal() {
    if (sample || !dData || dData.date !== dData.today || dFor !== me + '|' + viewStore || !dData.store) return;
    try {
      localStorage.setItem(saveKey(dData.store), JSON.stringify(dData));
      localStorage.setItem(lastKey(), dData.store);
    } catch (e) { /* 入らなければ諦める */ }
  }
  function restoreLocal() {
    const key = me + '|' + viewStore;
    if (sample || (dData && dFor === key)) return;
    try {
      const store = viewStore || localStorage.getItem(lastKey()) || '';
      const d = store && JSON.parse(localStorage.getItem(saveKey(store)) || 'null');
      if (d && d.today === localToday() && d.date === d.today) { dData = d; dFor = key; dLoaded = 0; }
    } catch (e) { /* 壊れていたら使わない */ }
  }

  function api(action, data) {
    const d = Object.assign({ view: viewStore }, data || {});
    const p = isAdmin ? pin : '';
    return mock ? mock(me, p, action, d) : call('daily', me, p, action, d);
  }

  /* ---- 読む ---- */
  function load(force) {
    if (!me || storeOff('daily')) return Promise.resolve(); // この店では出さない
    if (dLoading) return dLoading;
    const key = me + '|' + viewStore;
    if (dFor !== key) { dData = null; dEdit = false; dEditId = ''; dDate = ''; dLog = null; }
    restoreLocal();
    if (!force && dData && Date.now() - dLoaded < 60000) return Promise.resolve();
    dLoading = api('list', { date: dDate })
      .then(d => {
        if (key !== me + '|' + viewStore) return;
        dData = d; dFor = key; dLoaded = Date.now();
        saveLocal();
        if (!d.canEdit) { dEdit = false; dEditId = ''; }
        renderNav();
        if (view === 'daily' && !busy) renderDaily();
      })
      .catch(e => { if (view === 'daily') { error = handleAdminError(e); renderDaily(); } })
      .finally(() => { dLoading = null; });
    return dLoading;
  }

  const isToday = () => dData && dData.date === dData.today;
  const checkable = () => dData ? dData.items.filter(x => x.active && x.show !== false && x.cat !== '最優先' && x.cat !== SPARE && !x.ask) : [];
  const leftCount = () => isToday() ? checkable().filter(x => !dData.done[x.id]).length : 0;

  /* ---- 下のメニューに「やること」を足す ---- */
  const origRenderNav = renderNav, origRender = render, origGo = go, origRefresh = refresh, origLogout = logout;

  renderNav = function () {
    origRenderNav();
    if (!me || storeOff('daily')) return;
    const n = leftCount();
    const btn = el('button', { class: view === 'daily' ? 'on' : '', 'data-view': 'daily', onclick: () => go('daily') },
      navIcon('daily'), 'やること', n ? el('span', { class: 'count soft' }, n) : null);
    // 「連絡」のすぐ右に置く（いちばん使うので）
    const first = nav.firstElementChild;
    if (first && first.nextSibling) nav.insertBefore(btn, first.nextSibling); else nav.append(btn);
  };

  render = function () {
    if (view === 'daily') { renderNav(); renderDaily(); return; }
    origRender();
  };

  go = async function (next, keepNotice) {
    if (next !== 'daily') return origGo(next, keepNotice);
    view = 'daily'; error = '';
    if (!keepNotice) notice = '';
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    restoreLocal();
    if (dData && dFor === me + '|' + viewStore) renderDaily(); else loading();
    await load(true);
  };

  refresh = function () {
    load(false);
    return origRefresh();
  };

  logout = function () {
    dData = null; dFor = ''; dEdit = false; dEditId = ''; dDate = ''; dLog = null;
    try { Object.keys(localStorage).filter(k => k.indexOf('renraku_daily_' + me + '|') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    return origLogout();
  };

  /* ---- 部品 ---- */
  function dayText(s) {
    const d = new Date(s + 'T00:00:00');
    return isNaN(d) ? s : (d.getMonth() + 1) + '/' + d.getDate() + '(' + WEEK[d.getDay()] + ')';
  }
  function bar(done, total) {
    const pct = total ? Math.round(done / total * 100) : 0;
    return el('div', { style: 'height:8px;border-radius:4px;background:#e5e7eb;margin:8px 0 2px;overflow:hidden' },
      el('div', { style: 'height:100%;width:' + pct + '%;background:#16a34a' }));
  }
  const catClass = c => ({ '掃除': 'blue', '店舗メンテナンス': 'yellow', 'セット準備': 'green' })[c] || 'gray';

  async function act(action, data, okMsg) {
    if (busy) return false;
    busy = true; renderDaily();
    try {
      dData = await api(action, data);
      dLoaded = Date.now();
      saveLocal();
      error = ''; notice = okMsg || '';
      busy = false; renderNav(); renderDaily();
      return true;
    } catch (e) { error = handleAdminError(e); }
    busy = false; renderDaily();
    return false;
  }

  /** チェックは押した瞬間に画面へ出し、送信は裏で行う（失敗したら元に戻す） */
  async function toggle(it, on) {
    const prev = dData.done[it.id];
    if (on) dData.done[it.id] = { name: me, at: '今' }; else delete dData.done[it.id];
    error = ''; notice = '';
    renderNav(); renderDaily();
    try {
      const fresh = await api('check', { id: it.id, done: on });
      // 送っているあいだに別の項目を押していたら、その分は残す
      dData = fresh; dLoaded = Date.now(); saveLocal();
    } catch (e) {
      if (prev) dData.done[it.id] = prev; else delete dData.done[it.id];
      error = handleAdminError(e);
    }
    renderNav();
    if (view === 'daily' && !busy) renderDaily();
  }

  /* ---- 画面 ---- */
  function renderDaily() {
    if (!dData) {
      show(error && el('div', { class: 'msg' }, error), el('div', { class: 'loading' }, '読み込み中…'));
      return;
    }
    if (dEdit && dData.canEdit) { renderEdit(); return; }
    const today = isToday();
    const shown = dData.items.filter(x => x.active && x.show !== false);
    const items = shown.filter(x => x.cat !== SPARE);
    const top = items.filter(x => x.cat === '最優先');
    const all = items.filter(x => x.cat !== '最優先' && !x.ask);
    const checkList = all.filter(isCheck);
    const hasCheck = checkList.length > 0;
    const spare = canSpare();
    const tab = spare && dTab === 'spare' ? 'spare' : !hasCheck ? 'common' : dTab === 'spare' ? 'check' : dTab;
    const list = tab === 'check' ? checkList : all.filter(x => !isCheck(x));
    const ask = tab === 'check' ? [] : items.filter(x => x.cat !== '最優先' && x.ask);
    const cnt = arr => arr.filter(x => dData.done[x.id]).length + '/' + arr.length;
    const tabBtn = (k, label, arr) => el('button', { class: tab === k ? 'on' : '',
      onclick: () => { dTab = k; localStorage.setItem(TAB_KEY, k); renderDaily(); window.scrollTo(0, 0); } },
      label, arr && el('span', { style: 'margin-left:6px;font-size:12px;opacity:.7' }, cnt(arr)));
    const tabs = (hasCheck || spare) && el('div', { class: 'tabs', style: 'margin-bottom:12px' },
      hasCheck && tabBtn('check', dData.store + 'のチェックリスト', checkList),
      tabBtn('common', hasCheck ? '全店共通のやること' : '毎日のやること', all.filter(x => !isCheck(x))),
      spare && tabBtn('spare', '手が空いたら'));
    const mgr = isAdmin && myInfo && myInfo.role && myInfo.role !== 'スタッフ';
    if (tab === 'spare') { renderSpare(tabs, shown.filter(x => x.cat === SPARE), today, mgr); return; }
    // チェックリストは分類ごとに見出しを付ける（並びは優先度の順のまま）
    const head = t => el('h3', { style: 'margin:18px 4px 6px;font-size:15px' }, t);
    const reps = list.filter(x => x.rep), every = list.filter(x => !x.rep);
    const rows = (reps.length ? [head('毎週・毎月のやること')].concat(reps.map(x => row(x, today))) : [])
      .concat(tab !== 'check' ? (reps.length && every.length ? [head('毎日のやること')] : []).concat(every.map(x => row(x, today)))
        : every.flatMap((x, i) => [i === 0 || every[i - 1].cat !== x.cat ? head(x.cat || 'その他') : null, row(x, today)]).filter(Boolean));
    const later = today ? dData.later || [] : [];
    const doneN = list.filter(x => dData.done[x.id]).length;

    show(
      error && el('div', { class: 'msg' }, error),
      notice && el('div', { class: 'ok-msg' }, notice),
      tabs,
      el('div', { class: 'card' },
        el('div', { class: 'meta' },
          el('span', { class: 'badge ' + (today ? 'blue' : 'gray') }, today ? '今日' : '過去の記録'),
          el('span', {}, dayText(dData.date)),
          el('span', {}, dData.store)),
        el('h2', { style: 'margin:4px 0 0' }, (today ? '' : dayText(dData.date) + ' ') +
          (tab === 'check' ? dData.store + 'のチェックリスト' : hasCheck ? '全店共通のやること' : '毎日のやること')),
        el('div', { style: 'font-size:14px;margin-top:6px' }, el('b', {}, doneN + ' / ' + list.length), ' 済み'),
        bar(doneN, list.length),
        today
          ? el('div', { class: 'hint' }, 'やったら押してください。上から順に（番号が小さいほど先に）。朝4時に全部もどります')
          : el('div', { class: 'hint' }, '見るだけです。チェックは今日の分だけできます'),
        mgr && el('div', { class: 'actions', style: 'flex-wrap:wrap' },
          el('label', { style: 'display:flex;gap:6px;align-items:center;font-size:14px;margin:0' }, '日付',
            dateInput()),
          !today && el('button', { class: 'btn sub', onclick: () => { dDate = ''; reload(); } }, '今日にもどる'),
          today && el('button', { class: 'btn sub', onclick: startEdit }, '項目を書き換える'))),
      top.length > 0 && tab !== 'check' && el('div', { class: 'card', style: 'background:#fff7ed;border:1px solid #fed7aa' },
        el('b', {}, 'いつも、いちばん先に'),
        el('ul', { style: 'margin:6px 0 0;padding-left:20px;line-height:1.6' },
          top.map(x => el('li', { style: 'white-space:pre-wrap' }, x.text)))),
      ...(list.length ? rows : [el('div', { class: 'empty' }, 'まだ項目がありません')]),
      ask.length > 0 && el('h3', { style: 'margin:18px 4px 6px;font-size:15px' }, '店長に聞いてからやること'),
      ...ask.map(x => row(x, today)),
      later.length > 0 && el('details', { style: 'margin-top:18px' },
        el('summary', {}, 'これからの毎週・毎月（' + later.length + '件）'),
        el('div', { class: 'body' }, later.map(x => el('div', { style: 'padding:10px 0;border-top:1px solid rgba(128,128,128,.2)' },
          el('div', { style: 'font-weight:600' }, x.text.split('\n')[0]),
          el('div', { class: 'hint', style: 'margin:2px 0 0' }, '次は ' + dayText(x.next) + '・' + (x.repText === '毎週 月' ? '週1回' : x.repText) + lastText(x)))))));
  }
  const lastText = x => x.last ? '・前回 ' + dayText(x.last.d) + ' ' + x.last.name : '';

  function dateInput() {
    const i = el('input', { type: 'date', max: dData.today, style: 'font-size:14px;padding:4px 6px',
      onchange: e => { dDate = e.target.value && e.target.value !== dData.today ? e.target.value : ''; reload(); } });
    i.value = dData.date;
    return i;
  }
  function reload() { dData = Object.assign({}, dData, { date: dDate || dData.today }); loading(); load(true); }

  function row(x, today) {
    const d = dData.done[x.id];
    const cb = el('input', { type: 'checkbox', disabled: !today, style: 'width:26px;height:26px;flex:none;margin:0',
      onchange: e => toggle(x, e.target.checked) });
    cb.checked = !!d;
    return el('label', { class: 'card', style: 'display:flex;gap:12px;align-items:flex-start;padding:12px 14px;cursor:' + (today ? 'pointer' : 'default') + (d ? ';background:#f6fef8' : '') },
      cb,
      el('div', { style: 'flex:1;min-width:0' },
        el('div', { style: 'font-size:16px;font-weight:600;white-space:pre-wrap;word-break:break-word' + (d ? ';color:#6b7280' : '') }, x.text),
        el('div', { class: 'meta', style: 'margin:6px 0 0' },
          x.rep && el('span', { class: 'badge cat' }, repName(x)),
          x.rep && !isOnceAWeek(x.rep) && !d && x.since < dData.date && el('span', { class: 'badge red' }, dayText(x.since) + 'の分がまだ'),
          el('span', { class: 'badge ' + catClass(x.cat) }, x.cat || 'その他'),
          x.rep && !d && x.last && el('span', {}, '前回 ' + dayText(x.last.d) + ' ' + x.last.name),
          d && el('span', { class: 'badge green' }, '済 ' + d.name + (d.at ? ' ' + d.at : '')))));
  }

  /* ---- 手が空いたら（社員・準社員がチェックし、店長・SVは見る） ---- */
  const firstLine = t => t.split('\n')[0].trim();

  function renderSpare(tabs, list, today, mgr) {
    const canCheck = canCheckSpare();
    const viewer = !canCheck; // 店長・SV
    const log = viewer && dLog && dLog.key === logKey() ? dLog : null;
    // 見出しごとにまとめる（項目は優先度の順。「その他」は最後）
    const groups = new Map();
    list.slice().sort((a, b) => a.prio - b.prio).forEach(x => {
      const g = spareInfo(firstLine(x.text)).group;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(x);
    });
    const names = [...groups.keys()].sort((a, b) => (a === 'その他') - (b === 'その他'));

    show(
      error && el('div', { class: 'msg' }, error),
      notice && el('div', { class: 'ok-msg' }, notice),
      tabs,
      el('div', { class: 'card' },
        el('div', { class: 'meta' },
          el('span', { class: 'badge ' + (today ? 'blue' : 'gray') }, today ? '今日' : '過去の記録'),
          el('span', {}, dayText(dData.date)),
          el('span', {}, dData.store)),
        el('h2', { style: 'margin:4px 0 0' }, (today ? '' : dayText(dData.date) + ' ') + '手が空いたときの仕事'),
        el('div', { style: 'font-size:14px;margin-top:6px' }, el('b', {}, list.filter(x => dData.done[x.id]).length + '件'), ' 済み'),
        el('div', { class: 'hint' }, !today ? '見るだけです。チェックは今日の分だけできます'
          : canCheck ? '手が空いたら、ここから選んで進めて、やったら押してください。朝4時にもどります'
            : 'チェックできるのは社員・準社員だけです。ここでは見るだけです'),
        (mgr || viewer) && el('div', { class: 'actions', style: 'flex-wrap:wrap' },
          mgr && el('label', { style: 'display:flex;gap:6px;align-items:center;font-size:14px;margin:0;flex:1 0 100%' }, '日付',
            dateInput()),
          mgr && !today && el('button', { class: 'btn sub', onclick: () => { dDate = ''; reload(); } }, '今日にもどる'),
          mgr && today && el('button', { class: 'btn sub', onclick: startEdit }, '項目を書き換える'),
          viewer && el('button', { class: 'btn sub', 'aria-expanded': String(!!log), onclick: toggleLog },
            log ? 'この7日間の記録を閉じる' : 'この7日間の記録'))),
      log && logCard(log),
      ...names.flatMap(g => [el('h3', { style: 'margin:18px 4px 6px;font-size:15px' }, g)]
        .concat(groups.get(g).map(x => spareRow(x, today && canCheck)))),
      !list.length && el('div', { class: 'empty' }, 'まだ項目がありません'));
  }

  function spareRow(x, canCheck) {
    const d = dData.done[x.id];
    const name = firstLine(x.text);
    const detail = x.text.split('\n').slice(1).join('\n');
    const url = spareInfo(name).url;
    const cb = el('input', { type: 'checkbox', disabled: !canCheck, style: 'width:26px;height:26px;flex:none;margin:0',
      onchange: e => toggle(x, e.target.checked) });
    cb.checked = !!d;
    // リンクを押してもチェックが付かないように、リンクは label の外に置く
    return el('div', { class: 'card', style: 'padding:12px 14px' + (d ? ';background:#f6fef8' : '') },
      el('label', { style: 'display:flex;gap:12px;align-items:flex-start;cursor:' + (canCheck ? 'pointer' : 'default') },
        cb,
        el('div', { style: 'flex:1;min-width:0;word-break:break-word' },
          el('div', { style: 'font-size:16px;font-weight:600' + (d ? ';color:#6b7280' : '') }, name),
          detail && el('div', { class: 'hint', style: 'white-space:pre-wrap' }, detail),
          d && el('div', { class: 'meta', style: 'margin:6px 0 0' },
            el('span', { class: 'badge green' }, '済 ' + d.name + (d.at ? ' ' + d.at : ''))))),
      url && el('a', { class: 'linkbtn', href: url, target: '_blank', rel: 'noopener', style: 'display:inline-block;margin-left:38px;padding:8px 0 0' }, '手順を見る'));
  }

  const logKey = () => me + '|' + viewStore;

  /** この7日間の記録を開く／閉じる。押したときだけ、今日を含む7日分を読む */
  function toggleLog() {
    if (dLog && dLog.key === logKey()) { dLog = null; renderDaily(); return; }
    const req = dLog = { key: logKey(), loading: true, error: '', days: [] };
    const base = Date.parse(dData.today + 'T00:00:00Z');
    const dates = Array.from({ length: 7 }, (_, i) => new Date(base - i * 864e5).toISOString().slice(0, 10));
    renderDaily();
    Promise.all(dates.map(date => api('list', { date })))
      .then(res => {
        // 頼んだ日と違う日が返ってきた分は使わない
        req.days = res.map((r, i) => ({
          date: dates[i],
          rows: r.date !== dates[i] ? [] : r.items.filter(x => x.cat === SPARE && r.done[x.id])
            .sort((a, b) => a.prio - b.prio).map(x => ({ name: firstLine(x.text), done: r.done[x.id] })),
        })).filter(day => day.rows.length);
      })
      .catch(e => { req.error = handleAdminError(e); })
      .then(() => {
        req.loading = false;
        // 閉じた・店や利用者を切り替えたあとの結果は出さない
        if (dLog === req && req.key === logKey() && view === 'daily' && !busy && !dEdit && dData) renderDaily();
      });
  }

  function logCard(log) {
    return el('div', { class: 'card' },
      el('b', {}, 'この7日間の記録'),
      log.loading ? el('div', { class: 'loading' }, '読み込み中…')
        : log.error ? el('div', { class: 'msg', style: 'margin:8px 0 0' }, log.error)
          : !log.days.length ? el('div', { class: 'hint' }, 'この7日間の記録はありません')
            : log.days.map(day => el('div', { style: 'margin-top:12px' },
              el('div', { style: 'font-weight:700;font-size:14px' }, dayText(day.date)),
              day.rows.map(r => el('div', { style: 'padding:6px 0;border-top:1px solid rgba(128,128,128,.2)' },
                el('div', {}, r.name),
                el('div', { class: 'hint', style: 'margin:0' }, '済 ' + r.done.name + (r.done.at ? ' ' + r.done.at : '')))))));
  }

  /* ---- 書き換え（店長・社員・準社員・SV・本部） ---- */
  function startEdit() {
    if (!pin) { renderPinForm(); return; }
    // 合言葉を入れてから来たときは、書き換えられるか読み直して確かめる
    if (!dData.canEdit) { dEdit = true; loading(); load(true).then(() => { if (!dData || !dData.canEdit) { dEdit = false; error = error || 'この店舗の項目は書き換えられません。'; renderDaily(); } }); return; }
    dEdit = true; dEditId = ''; error = ''; notice = '';
    renderDaily();
  }

  function renderEdit() {
    const all = dData.items.slice().sort((a, b) => a.prio - b.prio);
    const on = all.filter(x => x.active), off = all.filter(x => !x.active);
    const next = (all.reduce((m, x) => x.prio < 100 ? Math.max(m, x.prio) : m, 0) || 0) + 1;
    const nextInt = Math.floor(next);
    show(
      error && el('div', { class: 'msg' }, error),
      notice && el('div', { class: 'ok-msg' }, notice),
      el('div', { class: 'card' },
        el('h2', { style: 'margin:0' }, dData.store + ' の項目を書き換える'),
        el('div', { class: 'hint' }, '優先度は小さい数字ほど上に出ます。外した項目はスタッフに出ません（いつでも戻せます）。この店だけが変わります'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn main', onclick: () => { dEdit = false; dEditId = ''; error = ''; renderDaily(); } }, '書き換えを終わる'))),
      dEditId === 'new'
        ? form({ prio: nextInt, text: '', cat: '掃除', ask: false, active: true })
        : el('button', { class: 'btn sub', style: 'width:100%;margin-bottom:10px', onclick: () => { dEditId = 'new'; error = ''; renderDaily(); } }, '＋ 項目を足す'),
      ...on.map(x => dEditId === x.id ? form(x) : editRow(x)),
      off.length > 0 && el('h3', { style: 'margin:18px 4px 6px;font-size:15px' }, '外している項目'),
      ...off.map(x => dEditId === x.id ? form(x) : editRow(x)));
  }

  function editRow(x) {
    return el('div', { class: 'card', style: 'display:flex;gap:12px;align-items:center;padding:12px 14px;cursor:pointer' + (x.active ? '' : ';opacity:.6'),
      onclick: () => { dEditId = x.id; error = ''; renderDaily(); } },
      el('span', { class: 'badge gray', style: 'min-width:34px;text-align:center' }, String(x.prio)),
      el('div', { style: 'flex:1;min-width:0' },
        el('div', { style: 'font-weight:600;white-space:pre-wrap;word-break:break-word' }, x.text),
        el('div', { class: 'meta', style: 'margin:4px 0 0' },
          el('span', { class: 'badge ' + catClass(x.cat) }, x.cat || 'その他'),
          x.rep && el('span', { class: 'badge cat' }, repName(x)),
          x.ask && x.cat !== SPARE && el('span', { class: 'badge yellow' }, '店長に聞いてから'),
          !x.active && el('span', { class: 'badge red' }, '外している'))),
      el('span', { class: 'linkbtn' }, '編集'));
  }

  function form(x) {
    // 「手が空いたら」の ask は達成率から除くための印なので、分類を変えたときに引き継がない
    const f = { id: x.id || '', prio: x.prio, text: x.text, cat: x.cat || 'その他', ask: x.cat !== SPARE && !!x.ask, active: x.active !== false,
      rep: x.rep ? { kind: x.rep.kind, days: x.rep.days.slice(), once: !!x.rep.once } : null };
    const prio = el('input', { type: 'number', step: 'any', min: '0', max: '999', inputmode: 'numeric', style: 'width:100px', oninput: e => { f.prio = e.target.value; } });
    prio.value = f.prio;
    const text = el('textarea', { rows: '3', maxlength: '300', oninput: e => { f.text = e.target.value; } });
    text.value = f.text;
    const cats = CATS.concat(SPARE, dData.items.map(i => i.cat).filter(c => c && CATS.indexOf(c) < 0)).filter((c, i, a) => a.indexOf(c) === i);
    const cat = el('select', { onchange: e => { f.cat = e.target.value; showByCat(); } }, cats.map(c => el('option', { value: c, selected: c === f.cat }, c)));
    const ask = el('input', { type: 'checkbox', style: 'width:22px;height:22px', onchange: e => { f.ask = e.target.checked; } });
    ask.checked = f.ask;
    // くり返し：毎日／毎週（曜日を選ぶ・いくつでも）／毎月（日を選ぶ）
    const repBox = el('div', {});
    let mode = !f.rep ? '' : isOnceAWeek(f.rep) ? '1' : f.rep.kind;   // 選んでいるボタン（1＝週1回）
    const drawRep = () => {
      const r = f.rep;
      const kindBtn = (k, label) => el('button', { type: 'button', class: mode === k ? 'on' : '',
        onclick: () => { mode = k; f.rep = !k ? null : k === '1' ? { kind: 'w', days: [1], once: false } : { kind: k, days: k === 'm' ? [1] : [], once: !!(r && r.once) }; drawRep(); } }, label);
      const daySel = r && r.kind === 'm' && el('select', { onchange: e => { r.days = [Number(e.target.value)]; drawRep(); } },
        r.days.length > 1 && el('option', { value: '', selected: true, disabled: true }, repLabel(r).replace('（その日だけ）', '')),
        Array.from({ length: 31 }, (_, i) => el('option', { value: i + 1, selected: r.days.length === 1 && r.days[0] === i + 1 }, i === 30 ? '月の最後の日' : (i + 1) + '日')));
      const once = r && mode !== '1' && el('input', { type: 'checkbox', style: 'width:22px;height:22px;flex:none', onchange: e => { r.once = e.target.checked; } });
      if (once) once.checked = r.once;
      repBox.replaceChildren(...[
        el('div', { class: 'tabs', style: 'margin:0' }, kindBtn('', '毎日'), kindBtn('1', '週1回'), kindBtn('w', '曜日'), kindBtn('m', '毎月')),
        mode === 'w' && el('div', { class: 'chips', style: 'display:flex;gap:6px;margin-top:8px' }, [1, 2, 3, 4, 5, 6, 0].map(d =>
          el('button', { type: 'button', class: r.days.indexOf(d) >= 0 ? 'on' : '', style: 'flex:1;padding:10px 0;text-align:center', 'aria-pressed': String(r.days.indexOf(d) >= 0),
            onclick: () => { const i = r.days.indexOf(d); if (i >= 0) r.days.splice(i, 1); else r.days.push(d); r.days.sort((a, b) => a - b); drawRep(); } }, WEEK[d]))),
        daySel && el('div', { style: 'margin-top:8px' }, daySel),
        mode === '1' && el('div', { class: 'hint' }, '曜日は決めません。月曜の朝4時に出て、だれかが1回やったら、次の月曜まで出ません'),
        once && el('label', { style: 'display:flex;gap:8px;align-items:center' }, once, 'その日を過ぎたら消す（ゴミ出しなど）'),
        once && el('div', { class: 'hint' }, 'チェックを入れなければ、その日から、やるまで出続けます'),
      ].filter(Boolean));
    };
    drawRep();
    setTimeout(() => text.focus(), 0);
    const save = async active => {
      if (!String(f.text).trim()) { error = '内容を書いてください。'; renderDaily(); return; }
      const spare = f.cat === SPARE; // くり返しなし・ask は true で保存する
      if (!spare && f.rep && !f.rep.days.length) { alert('毎週の曜日を選んでください。'); return; }
      if (await act('save', { item: Object.assign({}, f, { active }, spare ? { ask: true, rep: null } : null) },
        !f.id ? '足しました。' : active === false ? '外しました。' : active && !x.active ? '戻しました。' : '保存しました。')) dEditId = '';
      renderDaily();
    };
    // 「手が空いたら」では、くり返しと「店長に聞いてから」は使わないので隠す
    const repLabelEl = el('label', {}, 'くり返し');
    const askRow = el('label', { style: 'display:flex;gap:8px;align-items:center' }, ask, '店長に聞いてからやる（下に分けて出す）');
    const showByCat = () => {
      const hide = f.cat === SPARE;
      repLabelEl.style.display = repBox.style.display = hide ? 'none' : '';
      askRow.style.display = hide ? 'none' : 'flex';
    };
    showByCat();
    return el('div', { class: 'card form' },
      el('label', { style: 'margin-top:0' }, '優先度（小さいほど上）'), prio,
      el('label', {}, '内容'), text,
      repLabelEl, repBox,
      el('label', {}, '分類'), cat,
      el('div', { class: 'hint' }, '「最優先」にすると、チェックではなく上の「いつも、いちばん先に」に出ます。掃除・店舗メンテナンス・セット準備・その他以外の分類（開店準備など）は「' + dData.store + 'のチェックリスト」に入ります。「手が空いたら」は別の切り替えに出て、社員・準社員がチェックします（1行目が業務名）'),
      askRow,
      el('div', { class: 'actions', style: 'flex-wrap:wrap' },
        f.id && (f.active
          ? el('button', { class: 'btn del', disabled: busy, onclick: () => { if (confirm('「' + f.text.split('\n')[0] + '」を外しますか？\nスタッフの画面に出なくなります（あとで戻せます）。')) save(false); } }, '外す')
          : el('button', { class: 'btn sub', disabled: busy, onclick: () => save(true) }, '戻す')),
        el('button', { class: 'btn sub', disabled: busy, onclick: () => { dEditId = ''; error = ''; renderDaily(); } }, 'もどる'),
        el('button', { class: 'btn main', disabled: busy, onclick: () => save(f.active) }, busy ? '保存中…' : (f.id ? '保存' : '足す'))));
  }
})();
