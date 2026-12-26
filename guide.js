/*
 * 連絡ボード はじめの設定（画面側だけで動く）
 *
 * まだ済んでいない人がボードを開いたときに、「ホーム画面に置く」「暗証番号」「通知」と使い方を順番に案内する。
 * 「あとで」で閉じたら、連絡の上に帯を出し、次の日からあと2回まで案内を出し直す。
 *
 * iPhoneは、Safari とホーム画面のボードで記録が別になる。先にホーム画面に置いてもらい、
 * 続き（暗証番号・通知）はホーム画面のボードで進めてもらう。
 */
(function () {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inLine = / Line\//.test(ua);   // LINEの中で開いている（ホーム画面に置けず、通知も届かない）
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const quiet = !inGas && !useApi && !/[?&]guide/.test(location.search);   // 見本の画面では自動で出さない

  const SHARED = 'guideShared', HOME = 'guideHome';
  const k = name => name + ':' + me;
  const get = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };
  const put = (key, v) => { try { localStorage.setItem(key, v); } catch (e) {} };

  // Android：ボタン1つでホーム画面に置けるとき、ブラウザが知らせてくる
  let installer = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; if (box) draw(); });
  window.addEventListener('appinstalled', () => { put(HOME, '1'); installer = null; if (box) draw(); });

  const LABEL = { home: 'ホーム画面に置く', pin: '暗証番号を自分の番号にする', push: '通知をオンにする' };
  function steps() {
    const s = [];
    if (ios || android) s.push('home');
    s.push('pin');
    // iPhoneの通知は、ホーム画面から開いたときだけ設定できる
    if (window.pushReady && window.pushSupported && !inLine && !(ios && !standalone)) s.push('push');
    return s;
  }
  const isDone = s => s === 'home' ? standalone || (!ios && get(HOME) === '1')
    : s === 'pin' ? !!(myInfo && myInfo.pinAuth) && get(k('pinMine')) === '1'
    : !!(window.pushIsOn && pushIsOn());
  const left = () => steps().filter(s => !isDone(s));

  let box = null, at = 'top', skipped = [], movieOnly = false;

  const big = (label, fn, cls) => el('button', { class: 'btn ' + (cls || 'main'), style: 'width:100%;margin-top:12px', onclick: fn }, label);
  const small = (label, fn) => el('button', { class: 'linkbtn', style: 'width:100%;min-height:44px;margin-top:6px', onclick: fn }, label);
  const list = items => el('ol', { class: 'pushsteps' }, items.map((t, i) => el('li', {}, el('span', { class: 'num' }, i + 1), el('span', {}, t))));

  function move(to) { at = to; error = ''; draw(); if (box) box.firstChild.scrollTop = 0; }
  /** まだの設定へ。なければ使い方へ */
  function next() { move(left().find(s => !skipped.includes(s)) || 'use'); }
  function skip() { skipped.push(at); next(); }

  function topPage() {
    return [
      el('h2', {}, 'はじめに、設定をお願いします'),
      el('p', {}, '1〜2分で終わります。上から順番に案内します。'),
      el('div', {}, steps().map(s => el('div', { style: 'display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line)' },
        el('b', { style: 'flex:1' }, LABEL[s]),
        el('span', { class: 'badge ' + (isDone(s) ? 'green' : 'yellow') }, isDone(s) ? '済' : 'まだ')))),
      big(left().length ? '設定をはじめる' : '使い方を見る', next),
      small('あとで', close),
      el('div', { style: 'border-top:1px solid var(--line);margin-top:6px' },
        small('お店の共用の端末なので、設定しない', () => {
          if (!confirm('この端末では「はじめの設定」を出さないようにしますか？\n自分のスマホでは「キャンセル」を押してください。')) return;
          put(SHARED, '1'); close();
        }))];
  }

  function homePage() {
    const head = [el('h2', {}, 'ホーム画面に置く'), el('p', {}, 'アプリのように、ホーム画面から1回で開けるようになります。')];
    if (inLine) {
      const q = new URLSearchParams(location.search);
      q.set('openExternalBrowser', '1');
      return [...head,
        el('p', {}, '今はLINEの中で開いています。ここからは置けないので、' + (ios ? 'Safari' : 'Chrome') + 'で開き直してください。'),
        el('a', { class: 'btn main', style: 'display:block;text-align:center;text-decoration:none;margin-top:12px', href: location.pathname + '?' + q }, (ios ? 'Safari' : 'Chrome') + 'で開き直す'),
        el('p', { class: 'pushnote' }, '開かないときは、画面のメニューから「ほかのブラウザで開く」を選んでください。名前と暗証番号を入れると、続きが出ます。'),
        small('あとで', skip)];
    }
    if (ios) return [...head,
      list(['Safariの共有ボタン（□に↑）を押す。見当たらないときは「…」の中にあります', '「ホーム画面に追加」を押す', '右上の「追加」を押す',
        'このページを閉じて、ホーム画面の「連絡ボード」を開く']),
      el('p', { class: 'pushnote' }, '開いたら、もう一度、名前と暗証番号を入れてください。続きの設定が出ます。'),
      small('あとで', skip)];
    if (installer) return [...head,
      big('ホーム画面に置く', async () => {
        const p = installer; installer = null;
        try { p.prompt(); const r = await p.userChoice; if (r && r.outcome === 'accepted') { put(HOME, '1'); next(); return; } } catch (e) { /* 手順を出す */ }
        draw();
      }),
      small('もう置いてある', () => { put(HOME, '1'); next(); }),
      small('あとで', skip)];
    return [...head,
      list(['Chromeの右上の「︙」を押す', '「ホーム画面に追加」を押す', '「インストール」か「追加」を押す']),
      big('置きました', () => { put(HOME, '1'); next(); }),
      small('あとで', skip)];
  }

  function pinPage() {
    return [
      el('h2', {}, '暗証番号を自分の番号にする'),
      pinParts(draw, next),
      myInfo && myInfo.pinAuth && small('もう自分の番号に変えてある', () => { put(k('pinMine'), '1'); next(); }),
      small('あとで', skip)];
  }

  function pushPage() {
    const on = isDone('push');
    return [
      el('h2', {}, on ? '通知がオンになりました' : '通知をオンにする'),
      !on && el('p', {}, '新しい連絡やシフト募集が来たら、スマホに知らせが届きます。'),
      error && el('div', { class: 'msg' }, error),
      on ? null : pushParts(),
      on ? big('次へ', next) : small('あとで', skip)];
  }

  function usePage() {
    const rest = left();
    return [
      el('h2', {}, '使い方'),
      list(['出勤して打刻をするときに、1回ボードを開く', '「未確認」の連絡を読む', '読んだら「理解しました」を押す。分からないときは「質問あり」',
        'シフト募集は、「出れる」「時間指定あり」「出れない」のどれかを押す']),
      rest.length > 0 && el('p', { class: 'pushnote' }, 'まだの設定：' + rest.map(s => LABEL[s]).join('・') + '。連絡の画面の上から、続きができます。'),
      el('p', { class: 'pushnote' }, 'この案内は、右上の歯車マーク（設定）からいつでも見られます。'),
      big('動画で見る', () => move('movies'), 'sub'),
      big('ボードを見る', close)];
  }

  /* ---- 使い方の動画（video/ の中。押したときに初めて読み込む） ---- */
  const hid = key => typeof hiddenItem === 'function' && hiddenItem(key);
  const boss = () => !!(isAdmin && myInfo && ['店長', 'SV', '本部'].includes(myInfo.role));
  /** [ファイル名, 題名, 秒, この人に出すか]。店で使わない項目の動画は出さない */
  const MOVIES = [
    ['renraku', '連絡の読み方・シフト募集の返事', 42, () => true],
    ['daily', 'やること', 32, () => !hid('daily')],
    ['task', 'タスク・ToDo', 47, () => !storeOff('tasks')],
    ['handover', '申し送り', 24, () => !hid('handover')],
    ['manual', 'マニュアル', 24, () => !hid('manual')],
  ];
  const BOSS_MOVIES = [
    ['compose', '連絡を出す', 49, boss],
    ['reads', 'だれが読んだかを確かめる・質問に答える', 30, boss],
    ['decide', 'シフト募集の人を決める', 23, boss],
    ['assign', 'タスクを振る', 40, () => boss() && !storeOff('tasks')],
    ['staff', 'スタッフを追加する', 34, boss],
  ];
  let movie = null;

  function moviesPage() {
    const row = m => el('button', { class: 'btn sub', style: 'width:100%;margin-top:8px;display:flex;align-items:center;gap:10px;text-align:left;min-height:48px',
      onclick: () => { movie = m; move('movie'); } },
      el('span', { style: 'color:var(--blue, #007aff)', 'aria-hidden': 'true' }, '▶'), el('span', { style: 'flex:1' }, m[1]),
      el('span', { class: 'meta', style: 'margin:0;white-space:nowrap' }, m[2] + '秒'));
    const all = MOVIES.filter(m => m[3]()), mine = BOSS_MOVIES.filter(m => m[3]());
    return [
      el('h2', {}, '使い方の動画'),
      el('p', { class: 'pushnote' }, '見たいものを押してください。音は出ません。'),
      mine.length > 0 && el('h3', { style: 'margin:14px 0 0;font-size:15px' }, 'みんな'),
      ...all.map(row),
      mine.length > 0 && el('h3', { style: 'margin:20px 0 0;font-size:15px' }, '店長・SV・本部'),
      ...mine.map(row),
      movieOnly ? big('閉じる', close) : big('もどる', () => move('use'))];
  }

  function moviePage() {
    const v = el('video', { src: 'video/' + movie[0] + '.mp4?v=2', controls: true, playsinline: true, autoplay: true, 'aria-label': movie[1] + 'の動画',
      style: 'display:block;width:100%;aspect-ratio:9/16;max-height:62vh;background:#eaf1fb;border-radius:14px;margin-top:8px',
      onerror: () => { v.replaceWith(el('div', { class: 'msg' }, '動画を読み込めませんでした。電波のよい所で、もう一度開いてください。')); } });
    v.muted = true;
    return [
      el('h2', {}, movie[1]),
      v,
      big('動画の一覧にもどる', () => move('movies'))];
  }

  function draw() {
    if (!box) return;
    const all = steps(), i = all.indexOf(at);
    const page = { top: topPage, home: homePage, pin: pinPage, push: pushPage, use: usePage, movies: moviesPage, movie: moviePage }[at];
    box.firstChild.replaceChildren(...[
      i >= 0 && el('div', { class: 'meta', style: 'margin:0' }, 'はじめの設定　' + (i + 1) + ' / ' + all.length),
      ...page().flat()].filter(Boolean));
  }

  function open(page) {
    if (box) box.remove();
    movieOnly = page === 'movies';
    at = movieOnly ? 'movies' : 'top'; skipped = []; error = '';
    box = el('div', { style: 'position:fixed;inset:0;z-index:1001;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px' },
      el('div', { class: 'card guide', role: 'dialog', 'aria-label': 'はじめの設定', style: 'max-width:420px;width:100%;max-height:90vh;overflow:auto;margin:0' }));
    document.body.append(box);
    draw();
  }
  function close() {
    if (at === 'use' && !left().length) put(k('guideDone'), '1');
    if (box) box.remove();
    box = null; error = '';
    render();
  }
  window.openGuide = () => open();
  window.openMovie = () => open('movies');

  const wanted = () => me && myInfo && !quiet && get(SHARED) !== '1' && get(k('guideDone')) !== '1';

  /** 自動で出す（1日1回、3回まで） */
  let timer = 0;
  function auto() {
    timer = 0;
    if (box || view !== 'notice' || !wanted()) return;
    // アップデートのお知らせが出ている間は待つ
    if (document.querySelector('div[style*="z-index:1000"]')) { timer = setTimeout(auto, 1000); return; }
    const today = new Date().toDateString(), c = (get(k('guideShown')) || '').split('|');
    const n = Number(c[1] || 0);
    if (c[0] === today || n >= 3) return;
    put(k('guideShown'), today + '|' + (n + 1));
    open();
  }

  /** 途中でやめた人に、連絡の上に出す帯（push.js から呼ぶ） */
  window.guideBar = function () {
    if (!wanted() || !get(k('guideShown'))) return null;
    const n = left().length;
    if (!n || Date.now() - Number(get(k('guideHide')) || 0) < 7 * 864e5) return null;
    return el('div', { class: 'pushbar' },
      el('div', { class: 'pushbar-t' }, 'はじめの設定が、あと' + n + 'つあります'),
      el('div', { class: 'pushbar-b' },
        el('button', { class: 'btn main', onclick: () => open() }, '続きをする'),
        el('button', { class: 'btn', onclick: () => { put(k('guideHide'), String(Date.now())); render(); } }, 'あとで')));
  };

  /* ---- 今の画面の仕組みに足す ---- */
  const origRender = render, origLogout = logout;
  render = function () {
    origRender();
    if (box && at === 'push') draw();   // 通知の準備中・オンになった、を映す
    if (view === 'notice' && !box && !timer && wanted()) timer = setTimeout(auto, 800);
  };
  logout = function () {
    if (box) { box.remove(); box = null; }
    return origLogout();
  };
})();
