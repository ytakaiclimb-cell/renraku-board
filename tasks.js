/*
 * 連絡ボード タスク機能（画面側）
 *
 * index.html の最後の </script> のすぐ下に、次の1行を足すだけで動く：
 *   <script src="tasks.js"></script>
 * サーバー側は「タスク.gs」（taskApi）を使う。
 *
 * 今の index.html の中身（名前・合言葉・画面の切り替え）をそのまま使い、
 * 下のメニューに「タスク」を足す。
 */
(function () {
  const TASK_STATE_CLASS = { '未着手': 'gray', '対応中': 'yellow', '完了': 'green' };
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  let tData = null;            // サーバーから読んだタスク
  let tTab = '';               // mine / sent
  let tLoaded = 0;             // 最後に読んだ時刻
  let tLoading = null;
  let tFor = '';               // 誰のタスクを読んだか（名前を変えたら読み直す）
  let tCompose = null;         // 振るフォームの中身（開いていないときは null）
  let tDoneOpen = '';          // 完了報告の入力欄を開いているタスクID
  let tReport = '';
  let tPinMode = false;        // 合言葉の入力画面を出しているか
  let tTodos = null;           // 自分のToDo [{ id, text, due, done, doneAt }]
  let tTodoAdd = false;        // 足す欄を開いているか
  let tTodoText = '', tTodoDue = '';   // ToDoを足す欄
  let tTodoEdit = '';          // 書き換え中のToDoのID
  let tTodoShowDone = false;   // 終わったToDoを出すか
  let tShowDone = false;       // 完了したタスク（振られた・振った）を出すか
  const sample = !inGas && !useApi;

  /* ---- 見本モード（パソコンでファイルを直接開いたとき） ---- */
  const mock = sample && (() => {
    const people = [
      { name: '山田', store: 'A店', role: 'SV', admin: true },
      { name: '佐藤', store: 'B店', role: '店長', admin: true },
      { name: '鈴木', store: 'A店', role: 'スタッフ', admin: false },
      { name: '関', store: 'A店', role: '準社員', admin: true },
      { name: '森', store: 'A店', role: '社員', admin: true },
      { name: '木村', store: 'C店', role: 'スタッフ', admin: false },
      { name: '田中', store: '本部', role: '本部', admin: true },
    ];
    const lv = { '本部': 4, 'SV': 3, '店長': 2, '社員': 1.7, '準社員': 1.5, 'スタッフ': 1 };
    const rows = [
      { id: '1', group: '1', parent: '', from: '本部 田中', to: '山田', title: '年末の棚卸し準備', body: '各店の棚卸し日を決めて報告してください。', due: '2026-12-20', state: '対応中', report: '', created: '2026-12-08 10:00', updated: '12/8 10:00', canceled: false },
    ];
    let seq = 2;
    const can = (a, b) => a.name !== b.name && a.admin && lv[a.role] >= 2 && lv[a.role] > lv[b.role] && (lv[a.role] > 2 || a.store === b.store);
    const prog = id => { const c = rows.filter(t => t.parent === id && !t.canceled); return c.length ? { done: c.filter(t => t.state === '完了').length, total: c.length } : null; };
    const list = me => {
      const m = people.find(p => p.name === me);
      const live = rows.filter(t => !t.canceled);
      const groups = {};
      live.filter(t => t.from === me).forEach(t => (groups[t.group] = groups[t.group] || []).push(t));
      return {
        me: { name: m.name, store: m.store, role: m.role }, canAssign: m.admin && lv[m.role] >= 2, needPin: false, pinError: '',
        people: people.filter(p => can(m, p)),
        mine: live.filter(t => t.to === me).map(t => Object.assign({}, t, { sub: prog(t.id), subs: live.filter(c => c.parent === t.id) })),
        sent: Object.values(groups).map(g => ({ group: g[0].group, title: g[0].title, body: g[0].body, due: g[0].due, created: g[0].created,
          parent: g[0].parent, done: g.filter(t => t.state === '完了').length, total: g.length,
          members: g.map(t => Object.assign({}, t, { sub: prog(t.id) })) })),
      };
    };
    return (me, p, action, d) => {
      if (action === 'assign') {
        const g = String(seq);
        d.to.forEach(n => rows.push({ id: String(seq++), group: g, parent: d.parent || '', from: me, to: n, title: d.title, body: d.body,
          due: d.due, state: '未着手', report: '', created: '2026-12-10 12:00', updated: '今', canceled: false }));
      } else if (action === 'status') {
        const t = rows.find(x => x.id === d.id); t.state = d.status; t.updated = '今';
        if (d.status === '完了' || d.report) t.report = d.report || '';
      } else if (action === 'cancel') {
        rows.filter(t => t.group === d.group).forEach(t => { t.canceled = true; });
      }
      return new Promise(r => setTimeout(() => r(JSON.parse(JSON.stringify(list(me)))), 150));
    };
  })();

  /* 見本モードのToDo */
  const todoMock = sample && (() => {
    let list = [{ id: 't1', text: '発注書をFAXする', due: '2026-12-12', done: false, doneAt: '' },
      { id: 't2', text: 'POPを貼りかえる', due: '', done: true, doneAt: '12/9' }];
    let seq = 3;
    return (action, d) => {
      if (action === 'add') list.push({ id: 't' + seq++, text: d.text, due: d.due || '', done: false, doneAt: '' });
      if (action === 'done') list.forEach(t => { if (t.id === d.id) { t.done = !!d.done; t.doneAt = d.done ? '今日' : ''; } });
      if (action === 'edit') list.forEach(t => { if (t.id === d.id) { t.text = d.text; t.due = d.due || ''; } });
      if (action === 'del') list = list.filter(t => t.id !== d.id);
      return new Promise(r => setTimeout(() => r(JSON.parse(JSON.stringify(list))), 120));
    };
  })();
  function todoApi(action, data) {
    return todoMock ? todoMock(action, data || {}) : call('todo', me, action, data || {});
  }

  function api(action, data) {
    const p = isAdmin ? pin : '';
    return mock ? mock(me, p, action, data || {}) : call('taskApi', me, p, action, data || {});
  }

  /* ---- このスマホに覚えておき、開いたらすぐ出す（そのあと新しくする） ---- */
  const saveKey = () => 'renraku_tasks_' + me;
  function saveLocal() {
    if (mock || tFor !== me) return;
    try { localStorage.setItem(saveKey(), JSON.stringify({ d: tData, todos: tTodos })); } catch (e) { /* 入らなければ諦める */ }
  }
  function restoreLocal() {
    if (mock || !me || tFor === me) return;
    try {
      const v = JSON.parse(localStorage.getItem(saveKey()) || 'null');
      if (v && (v.d || v.todos)) { tData = v.d || null; tTodos = v.todos || null; tFor = me; tLoaded = 0; }
    } catch (e) { /* 壊れていたら使わない */ }
  }

  /* ---- 読む ---- */
  function loadTasks(force) {
    if (!me) return Promise.resolve();
    if (tLoading) return tLoading;
    if (tFor !== me) { tData = null; tTodos = null; tCompose = null; tTab = ''; restoreLocal(); }
    if (!force && (tData || tTodos) && Date.now() - tLoaded < 60000) return Promise.resolve();
    const who = me;
    // ToDo（コード.gs）と振られたタスク（タスク.gs）を一緒に読む。片方が失敗しても、もう片方は出す
    const todo = todoApi('list').then(l => { if (who === me) tTodos = l; }, () => {});
    const task = api('list')
      .then(d => { if (who === me) { tFor = who; tData = d; if (d && d.pinError && isAdmin) { pin = ''; localStorage.removeItem(PIN_KEY); } } })
      .catch(e => { if (view === 'tasks' && !tTodos) error = handleAdminError(e); });
    tLoading = Promise.all([todo, task])
      .then(() => { if (who === me) { tFor = who; tLoaded = Date.now(); saveLocal(); renderNav(); if (view === 'tasks' && !busy) renderTasks(); } })
      .finally(() => { tLoading = null; });
    return tLoading;
  }

  function setData(d) {
    tData = d; tLoaded = Date.now(); saveLocal();
    if (d && d.pinError && isAdmin) { pin = ''; localStorage.removeItem(PIN_KEY); }
    renderNav();
    if (view === 'tasks' && !busy) renderTasks();
  }

  const openCount = () => tData ? tData.mine.filter(t => t.state !== '完了').length : 0;
  const openTodos = () => tTodos ? tTodos.filter(t => !t.done).length : 0;
  // ToDoはだれでも使えるので、読めたらいつも出す
  // ToDoは「設定」で隠せる（振られたタスク・振ったタスクは隠せない）
  const todoOn = () => !!tTodos && !storeOff('tasks') && !(typeof hiddenItem === 'function' && hiddenItem('todo'));
  // 店で「タスク」を出さない設定でも、振られて終わっていないものがあるあいだは出す（見落とさないように）
  const showTab = () => tFor === me && (!storeOff('tasks') || openCount() > 0) && ((tData && (tData.mine.length || tData.canAssign)) || todoOn());

  /* ---- 今の画面の仕組みに「タスク」を足す ---- */
  const origRenderNav = renderNav, origRender = render, origGo = go, origRefresh = refresh, origLogout = logout;

  renderNav = function () {
    origRenderNav();
    if (!showTab()) return;
    const n = openCount() + (todoOn() ? openTodos() : 0);
    nav.append(el('button', { class: view === 'tasks' ? 'on' : '', onclick: () => go('tasks') },
      navIcon('tasks'), 'タスク', n ? el('span', { class: 'count' }, n) : null));
  };

  render = function () {
    if (view === 'tasks') { renderNav(); renderTasks(); return; }
    origRender();
  };

  go = async function (next, keepNotice) {
    if (next !== 'tasks') { tPinMode = false; return origGo(next, keepNotice); }
    view = 'tasks'; error = ''; tPinMode = false;
    if (!keepNotice) notice = '';
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    restoreLocal();
    if (tData) renderTasks(); else loading();
    await loadTasks(true);
  };

  refresh = function () {
    loadTasks(false);
    return origRefresh();
  };

  logout = function () {
    try { localStorage.removeItem(saveKey()); } catch (e) {}
    tData = null; tTodos = null; tCompose = null; tTab = '';
    return origLogout();
  };

  /* ---- 部品 ---- */
  function dueText(due) {
    if (!due) return '';
    const d = new Date(due + 'T00:00:00');
    if (isNaN(d)) return due;
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WEEK[d.getDay()] + ')';
  }
  function overdue(t) {
    if (!t.due || t.state === '完了') return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return new Date(t.due + 'T00:00:00') < today;
  }
  function stateBadge(s) { return el('span', { class: 'badge ' + (TASK_STATE_CLASS[s] || 'gray') }, s); }
  function bar(done, total) {
    const pct = total ? Math.round(done / total * 100) : 0;
    return el('div', { style: 'height:8px;border-radius:4px;background:#e5e7eb;margin:6px 0;overflow:hidden' },
      el('div', { style: 'height:100%;width:' + pct + '%;background:#16a34a' }));
  }

  async function act(action, data, okMsg) {
    if (busy) return;
    busy = true; renderTasks();
    try {
      const d = await api(action, data);
      error = ''; notice = okMsg || '';
      tDoneOpen = ''; tReport = '';
      busy = false;
      setData(d);
      return true;
    } catch (e) {
      error = handleAdminError(e);
      if (String(e && e.message || e).includes('合言葉')) { tPinMode = false; tCompose = null; if (tData) tData.needPin = true; }
    }
    busy = false; renderTasks();
    return false;
  }

  /* ---- 画面 ---- */
  function renderTasks() {
    if (tPinMode) { renderPinForm(); return; }
    if (!tData && !tTodos) {
      show(error && el('div', { class: 'msg' }, error), el('div', { class: 'loading' }, '読み込み中…'));
      return;
    }
    if (tCompose && tData) { renderTaskCompose(); return; }
    const canAssign = !!(tData && tData.canAssign);
    if (!tTab) tTab = tData && tData.mine.length ? 'mine' : 'todo';
    if (tTab === 'sent' && !canAssign) tTab = 'mine';
    if (tTab === 'mine' && !tData) tTab = 'todo';
    if (tTab === 'todo' && !todoOn()) tTab = 'mine';

    const tab = (key, label, n) => el('button', { class: tTab === key ? 'on' : '', onclick: () => { tTab = key; tTodoEdit = ''; tShowDone = false; renderTasks(); } },
      label, n ? el('span', { class: 'count' }, n) : null);
    const tabs = el('div', { class: 'tabs' },
      tData && tab('mine', '振られた', openCount()),
      todoOn() && tab('todo', 'ToDo', openTodos()),
      canAssign && tab('sent', '振った'));

    show(
      error && el('div', { class: 'msg' }, error),
      notice && el('div', { class: 'ok-msg' }, notice),
      tabs,
      tTab === 'sent' ? sentList() : tTab === 'todo' ? todoList() : mineList());
  }

  /** 完了したものは一覧から外し、押したときだけ下に出す */
  function withDone(open, done, card, none) {
    return [
      ...(open.length ? open.map(card) : [el('div', { class: 'empty' }, done.length ? 'ぜんぶ完了しました' : none)]),
      done.length > 0 && el('button', { class: 'linkbtn', style: 'margin:6px 0 10px;min-height:44px', onclick: () => { tShowDone = !tShowDone; renderTasks(); } },
        tShowDone ? '完了したものを隠す' : '完了したもの（' + done.length + '件）を見る'),
      ...(tShowDone ? done.map(card) : []),
    ];
  }

  function mineList() {
    if (!tData) return [el('div', { class: 'empty' }, '表示できるタスクはありません')];
    const list = tData.mine;
    const role = tData.me.role;
    return [
      el('div', { class: 'note' }, 'あなたに振られたタスクです（' + tData.me.name + ' さん・' + role + '）。終わったら「完了にする」を押してください'),
      ...withDone(list.filter(t => t.state !== '完了'), list.filter(t => t.state === '完了'), mineCard, 'いま振られているタスクはありません'),
    ];
  }

  function mineCard(t) {
    const c = el('div', { class: 'card' + (overdue(t) ? ' important' : '') },
      el('div', { class: 'meta' },
        stateBadge(t.state),
        overdue(t) && el('span', { class: 'badge red' }, '期限切れ'),
        el('span', {}, t.from + ' さんから'),
        t.due && el('span', {}, '期限 ' + dueText(t.due))),
      el('h2', {}, t.title),
      t.body && textBody(t.body));

    if (t.sub) {
      c.append(el('div', { class: 'reads' },
        el('div', { style: 'font-weight:700' }, '部下に振った分：' + t.sub.done + ' / ' + t.sub.total + ' 完了'),
        bar(t.sub.done, t.sub.total),
        (t.subs || []).map(s => el('div', { class: 'row' }, el('span', { class: 'n' }, s.to), stateBadge(s.state),
          s.report && el('div', { class: 'qline' }, '報告：' + s.report)))));
    }
    if (t.state === '完了' && t.report) c.append(el('div', { class: 'myreply' }, el('b', {}, '報告：'), t.report));

    if (tDoneOpen === t.id) {
      const ta = el('textarea', { placeholder: '報告（なくてもOK）\n（例）12/18に実施済み。数量は共有フォルダに入れました', maxlength: '1000',
        oninput: e => { tReport = e.target.value; } });
      ta.value = tReport;
      c.append(ta, el('div', { class: 'actions' },
        el('button', { class: 'btn sub', disabled: busy, onclick: () => { tDoneOpen = ''; tReport = ''; renderTasks(); } }, 'やめる'),
        el('button', { class: 'btn ok', disabled: busy, onclick: () => act('status', { id: t.id, status: '完了', report: tReport }, '完了にしました。まちがえたときは、下の「完了したもの」から戻せます。') },
          busy ? '送信中…' : '完了を報告')));
      setTimeout(() => ta.focus(), 0);
      return c;
    }

    const btns = [];
    if (t.state === '未着手') btns.push(el('button', { class: 'btn sub', disabled: busy, onclick: () => act('status', { id: t.id, status: '対応中' }) }, '対応中にする'));
    if (t.state !== '完了') btns.push(el('button', { class: 'btn ok', disabled: busy, onclick: () => { tDoneOpen = t.id; tReport = ''; renderTasks(); } }, '完了にする'));
    else btns.push(el('button', { class: 'btn no', disabled: busy, onclick: () => act('status', { id: t.id, status: '対応中' }, '未完了に戻しました。') }, '未完了に戻す'));
    c.append(el('div', { class: 'actions' }, btns));
    if (t.state !== '完了') c.append(el('div', { style: 'margin-top:10px' }, shareBtn({ title: t.title, body: t.body || '', due: t.due })));
    if (tData.canAssign && tData.people.length && t.state !== '完了') {
      c.append(el('button', { class: 'linkbtn tap', onclick: () => openCompose(t) }, '→ このタスクを部下に振る'));
    }
    return c;
  }

  function sentList() {
    if (tData.needPin) {
      return [
        tData.pinError && el('div', { class: 'msg' }, tData.pinError),
        el('div', { class: 'card' },
          el('div', {}, '振ったタスクを見る・新しく振るには、管理者の合言葉が必要です。'),
          el('div', { class: 'actions' },
            el('button', { class: 'btn main', onclick: () => { error = ''; tPinMode = true; renderTasks(); } }, '合言葉を入れる'))),
      ];
    }
    const groups = tData.sent || [];
    return [
      el('button', { class: 'newbtn', onclick: () => openCompose(null) }, '＋ タスクを振る'),
      el('div', { class: 'note' }, 'あなたが振ったタスクです。振った人と振られた人にだけ表示されます'),
      ...withDone(groups.filter(g => g.done < g.total), groups.filter(g => g.done === g.total), groupCard, 'まだ振ったタスクはありません'),
    ];
  }

  function groupCard(g) {
    const late = g.due && g.done < g.total && overdue({ due: g.due, state: '' });
    return el('div', { class: 'card' + (late ? ' important' : '') },
      el('div', { class: 'meta' },
        el('span', { class: 'badge ' + (g.done === g.total ? 'green' : 'blue') }, g.done + ' / ' + g.total + ' 完了'),
        late && el('span', { class: 'badge red' }, '期限切れ'),
        g.due && el('span', {}, '期限 ' + dueText(g.due)),
        el('span', {}, (g.created || '').slice(5, 10).replace('-', '/') + ' に振った')),
      el('h2', {}, g.title),
      g.body && el('div', { class: 'snippet' }, g.body),
      bar(g.done, g.total),
      el('div', { class: 'reads' }, g.members.map(m => el('div', { class: 'row' },
        el('span', { class: 'n' }, m.to), stateBadge(m.state),
        el('span', { style: 'color:#6b7280;font-size:12px;margin-left:6px' }, m.updated || ''),
        m.sub && el('div', { class: 'qline' }, '部下に振った分：' + m.sub.done + ' / ' + m.sub.total + ' 完了'),
        m.report && el('div', { class: 'qitem done' }, '報告：' + m.report)))),
      el('div', { class: 'actions' },
        el('button', { class: 'btn del', disabled: busy, onclick: () => {
          if (confirm('「' + g.title + '」を取り消しますか？\n振った相手の画面からも消えます。')) act('cancel', { group: g.group }, '取り消しました。');
        } }, '取り消す')));
  }

  /* ---- 自分のToDo ---- */
  async function todoAct(action, data, okMsg) {
    if (busy) return false;
    busy = true; renderTasks();
    try {
      tTodos = await todoApi(action, data); saveLocal();
      error = ''; notice = okMsg || '';
      busy = false; renderNav(); renderTasks();
      return true;
    } catch (e) { error = handleAdminError(e); }
    busy = false; renderTasks();
    return false;
  }

  function todoList() {
    const text = el('input', { type: 'text', maxlength: '300', placeholder: '（例）発注書をFAXする', oninput: e => { tTodoText = e.target.value; },
      onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) add(); } });
    text.value = tTodoText;
    const due = el('input', { type: 'date', oninput: e => { tTodoDue = e.target.value; } });
    due.value = tTodoDue;
    async function add() {
      if (!tTodoText.trim()) { error = 'やることを入力してください'; renderTasks(); return; }
      if (await todoAct('add', { text: tTodoText, due: tTodoDue })) { tTodoText = ''; tTodoDue = ''; tTodoAdd = false; renderTasks(); }
    }
    const byDue = (a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0;
    const open = tTodos.filter(t => !t.done).sort(byDue);
    const done = tTodos.filter(t => t.done);
    return [
      !tTodoAdd ? el('button', { class: 'newbtn', onclick: () => { tTodoAdd = true; renderTasks(); const i = document.querySelector('.card.form input'); if (i) i.focus(); } }, '＋ ToDoを足す')
      : el('div', { class: 'card form' },
        el('label', { style: 'margin-top:0' }, 'やることを足す'), text,
        el('label', {}, '期限（なくてもOK）'), due,
        el('div', { class: 'actions' }, el('button', { class: 'btn sub', disabled: busy, onclick: () => { tTodoAdd = false; error = ''; renderTasks(); } }, 'やめる'), el('button', { class: 'btn main', disabled: busy, onclick: add }, busy ? '保存中…' : '足す'))),
      el('div', { class: 'note' }, '自分だけのメモです。ほかの人には見えません'),
      ...(open.length ? open.map(todoCard) : [el('div', { class: 'empty' }, done.length ? 'ぜんぶ終わりました' : 'まだToDoはありません')]),
      done.length && el('button', { class: 'linkbtn tap', onclick: () => { tTodoShowDone = !tTodoShowDone; renderTasks(); } },
        tTodoShowDone ? '終わったものを隠す' : '終わったもの（' + done.length + '件）を見る'),
      ...(tTodoShowDone ? done.map(todoCard) : []),
    ];
  }

  function todoCard(t) {
    const late = overdue({ due: t.due, state: t.done ? '完了' : '' });
    if (tTodoEdit === t.id) {
      const f = { text: t.text, due: t.due };
      const text = el('input', { type: 'text', maxlength: '300', oninput: e => { f.text = e.target.value; } });
      text.value = f.text;
      const due = el('input', { type: 'date', oninput: e => { f.due = e.target.value; } });
      due.value = f.due || '';
      setTimeout(() => text.focus(), 0);
      return el('div', { class: 'card form' },
        el('label', { style: 'margin-top:0' }, 'やること'), text,
        el('label', {}, '期限（なくてもOK）'), due,
        el('div', { class: 'actions' },
          el('button', { class: 'btn del', disabled: busy, onclick: () => {
            if (confirm('「' + t.text + '」を消しますか？')) { tTodoEdit = ''; todoAct('del', { id: t.id }, '消しました。'); }
          } }, '消す'),
          el('button', { class: 'btn sub', disabled: busy, onclick: () => { tTodoEdit = ''; renderTasks(); } }, 'もどる'),
          el('button', { class: 'btn main', disabled: busy, onclick: async () => {
            if (!f.text.trim()) { error = 'やることを入力してください'; renderTasks(); return; }
            if (await todoAct('edit', { id: t.id, text: f.text, due: f.due })) { tTodoEdit = ''; renderTasks(); }
          } }, '保存')));
    }
    const cb = el('input', { type: 'checkbox', disabled: busy, style: 'width:24px;height:24px;flex:none;margin:2px 0 0',
      onchange: e => todoAct('done', { id: t.id, done: e.target.checked }, e.target.checked ? '終わりにしました。' : '未完了に戻しました。') });
    cb.checked = t.done;
    return el('div', { class: 'card' + (late ? ' important' : ''), style: 'padding:14px 16px' },
      el('div', { style: 'display:flex;gap:12px;align-items:flex-start' },
      cb,
      el('div', { style: 'flex:1;min-width:0;cursor:pointer', onclick: () => { tTodoEdit = t.id; error = ''; renderTasks(); } },
        el('div', { style: 'font-size:16px;font-weight:600;word-break:break-word' + (t.done ? ';color:#9ca3af;text-decoration:line-through' : '') }, t.text),
        (t.due || t.doneAt) && el('div', { class: 'meta', style: 'margin:6px 0 0' },
          late && el('span', { class: 'badge red' }, '期限切れ'),
          t.due && el('span', {}, '期限 ' + dueText(t.due)),
          t.done && t.doneAt && el('span', {}, t.doneAt + ' に完了'))),
      el('div', { style: 'flex:none;display:flex;flex-direction:column;align-items:flex-end;margin:-8px 0' },
        el('button', { class: 'linkbtn tap', onclick: () => { tTodoEdit = t.id; error = ''; renderTasks(); } }, '編集'),
        !t.done && shareBtn({ title: t.text, body: '', due: t.due }))));
  }

  /* ---- ほかのアプリに送る（スマホの「共有」を開く。Googleタスク・メモ・LINEなど） ---- */
  function shareBtn(x) {
    return el('button', { class: 'linkbtn tap', onclick: () => shareOther(x) }, 'ほかのアプリに送る');
  }
  function shareText(x) {
    return [x.title, x.body, x.due ? '期限：' + dueText(x.due) : '', '（連絡ボードより）'].filter(Boolean).join('\n');
  }
  async function shareOther(x) {
    const text = shareText(x);
    if (navigator.share) {
      try { await navigator.share({ title: x.title, text: text }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); notice = 'コピーしました。貼り付けて使ってください。'; }
    catch (e) { error = 'この端末では送れませんでした。'; }
    renderTasks();
  }
  /* ---- 振るフォーム ---- */
  function openCompose(parent) {
    tCompose = { title: parent ? parent.title : '', body: parent ? parent.body : '', due: parent ? parent.due : '', to: [],
      parent: parent ? parent.id : '', parentTitle: parent ? parent.title : '' };
    if (tData.needPin) { tCompose = null; tTab = 'sent'; }
    error = ''; notice = '';
    renderTasks(); window.scrollTo(0, 0);
  }

  function renderTaskCompose() {
    const f = tCompose;
    const people = tData.people || [];
    const stores = [...new Set(people.map(p => p.store))];
    // 担当店舗（本部は全店）の人はいつも出す。それ以外の店舗は「ほかの店舗も選ぶ」で開く
    const role = myInfo && myInfo.role;
    const myArea = role === '本部' ? stores : [...new Set([].concat(myInfo && myInfo.area || [], myInfo && myInfo.store ? [myInfo.store] : []))];
    const inArea = stores.filter(st => myArea.includes(st)).sort((x, y) => myArea.indexOf(x) - myArea.indexOf(y));
    const outArea = stores.filter(st => !myArea.includes(st));
    if (people.some(p => f.to.includes(p.name) && outArea.includes(p.store))) f.other = true;
    const storeBlock = st => el('div', {},
      el('div', { class: 'cat', style: 'margin:10px 0 0' }, st || '店舗未設定'),
      people.filter(p => p.store === st).map(box));
    const title = el('input', { type: 'text', maxlength: '100', placeholder: '（例）年末の棚卸し日を決めて報告', oninput: e => { f.title = e.target.value; } });
    title.value = f.title;
    const body = el('textarea', { maxlength: '2000', placeholder: 'やってほしいこと・やり方・報告してほしいこと', oninput: e => { f.body = e.target.value; } });
    body.value = f.body;
    const due = el('input', { type: 'date', oninput: e => { f.due = e.target.value; } });
    due.value = f.due || '';
    const box = (p) => {
      const cb = el('input', { type: 'checkbox', onchange: e => {
        f.to = e.target.checked ? [...f.to, p.name] : f.to.filter(n => n !== p.name);
      } });
      cb.checked = f.to.includes(p.name);
      return el('label', { class: 'check', style: 'margin-top:8px;font-weight:600' }, cb, p.name,
        el('span', { class: 'badge gray' }, p.role));
    };
    const submit = async () => {
      if (!f.title.trim()) { error = 'タイトルを入力してください'; renderTasks(); return; }
      if (!f.to.length) { error = '振る相手を選んでください'; renderTasks(); return; }
      const ok = await act('assign', { title: f.title, body: f.body, due: f.due, to: f.to, parent: f.parent },
        f.to.join('、') + ' さんにタスクを振りました。');
      if (ok) { tCompose = null; tTab = 'sent'; renderTasks(); }
    };
    show(
      error && el('div', { class: 'msg' }, error),
      el('div', { class: 'card form' },
        el('h2', { class: 'form-title' }, f.parent ? '部下に振る' : 'タスクを振る'),
        f.parent && el('div', { class: 'note' }, '元のタスク：' + f.parentTitle + '（振った人には、あなたの部下の進み具合も表示されます）'),
        el('label', {}, 'タイトル'), title,
        el('label', {}, '内容'), body,
        el('label', {}, '期限（なくてもOK）'), due,
        el('label', {}, '振る相手'),
        people.length ? [
          ...inArea.map(storeBlock),
          outArea.length > 0 && el('button', { class: 'linkbtn', style: 'margin:12px 0 0', disabled: busy,
            onclick: () => { f.other = !f.other; renderTasks(); } },
            f.other ? '▲ ほかの店舗をたたむ' : '▼ ほかの店舗も選ぶ（' + outArea.length + '店舗）'),
          ...(f.other ? outArea.map(storeBlock) : []),
        ] : el('div', { class: 'hint' }, '振れる相手がいません（従業員シートの「役割」を確認してください）'),
        el('div', { class: 'hint' }, '選んだ人と、あなたにだけ表示されます'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn sub', disabled: busy, onclick: () => { tCompose = null; error = ''; renderTasks(); } }, 'もどる'),
          el('button', { class: 'btn main', disabled: busy, onclick: submit }, busy ? '送信中…' : '振る'))));
  }

  /* ---- はじめに1回読む（バッジを出すため） ---- */
  if (me) loadTasks(true);
})();
