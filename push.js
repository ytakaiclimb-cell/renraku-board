/*
 * 連絡ボード スマホ通知（画面側）
 *
 * push-config.js に Firebase の値が入っているときだけ動く（空なら何も出さない）。
 * サーバー側はコード.gs の registerPush / unregisterPush / remindNotice を使う。
 *
 * iPhone：iOS 16.4 以降で、Safari の「ホーム画面に追加」から開いたときだけ通知が届く。
 * Android：Chrome ならそのまま届く。
 */
(function () {
  const C = window.PUSH_CONFIG || {};
  const PUSH_TOKEN_KEY = 'renraku_board_push';      // この端末の通知の宛先（Firebaseのトークン）
  const PUSH_CHECK_KEY = 'renraku_board_push_check'; // 最後に宛先を確かめた日
  const PUSH_HIDE_KEY = 'renraku_board_push_hide';   // 「あとで」を押した時刻
  const PUSH_WELCOME_KEY = 'renraku_board_push_welcome'; // はじめての案内（画面いっぱい）を出した
  const sample = !inGas && !useApi;

  const supported = 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const configured = !!(C.firebase && C.vapidKey) || sample;

  // 再通知ボタン（index.html）を出すかどうか
  window.pushReady = configured;
  if (!configured) return;

  let pushBusy = false;
  let pushMsg = '';
  let messaging = null;

  const isOn = () => !!localStorage.getItem(PUSH_TOKEN_KEY) && (sample || (supported && Notification.permission === 'granted'));
  const deviceName = () => ios ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'パソコン';

  /* ---- Firebase を読み込む（初めて使うときだけ） ---- */
  function loadScript(src) {
    return new Promise((ok, ng) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ng(new Error('読み込めませんでした'));
      document.head.append(s);
    });
  }
  async function getMessaging() {
    if (messaging) return messaging;
    const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    if (!window.firebase) {
      await loadScript(base + 'firebase-app-compat.js');
      await loadScript(base + 'firebase-messaging-compat.js');
    }
    if (!firebase.apps.length) firebase.initializeApp(C.firebase);
    messaging = firebase.messaging();
    // 画面を開いている間に届いたときも、通知欄に出して、中身を読み直す
    messaging.onMessage(async payload => {
      try {
        const n = (payload && payload.notification) || {};
        const reg = await navigator.serviceWorker.getRegistration('firebase-messaging-sw.js') || await navigator.serviceWorker.ready;
        if (reg && n.title) reg.showNotification(n.title, { body: n.body || '', icon: n.icon || 'icons/icon-192.png', tag: n.tag || 'renraku' });
      } catch (e) { /* 出せなくても読み直しはする */ }
      refresh().then(() => softRender()).catch(() => {});
    });
    return messaging;
  }
  async function getToken() {
    const reg = await navigator.serviceWorker.register('firebase-messaging-sw.js');
    const m = await getMessaging();
    return m.getToken({ vapidKey: C.vapidKey, serviceWorkerRegistration: reg });
  }

  /* ---- オン・オフ ---- */
  async function turnOn() {
    if (pushBusy) return;
    pushBusy = true; pushMsg = ''; error = ''; render();
    try {
      if (sample) {
        localStorage.setItem(PUSH_TOKEN_KEY, 'sample');
      } else {
        const p = await Notification.requestPermission();
        if (p !== 'granted') throw new Error(p === 'denied' ? 'denied' : '通知が許可されませんでした。');
        const tok = await getToken();
        if (!tok) throw new Error('通知の準備ができませんでした。');
        await call('registerPush', me, tok, deviceName());
        localStorage.setItem(PUSH_TOKEN_KEY, tok);
        localStorage.setItem(PUSH_CHECK_KEY, new Date().toDateString());
      }
      pushMsg = 'この端末で通知を受け取れるようになりました。';
    } catch (e) {
      const m = String(e && e.message || e);
      error = m === 'denied' ? '' : (/[ぁ-んァ-ヶ一-龠]/.test(m) ? m.replace(/^.*Error:\s*/, '') : '通知をオンにできませんでした。もう一度お試しください。');
    }
    pushBusy = false; render();
  }

  async function turnOff(silent) {
    const tok = localStorage.getItem(PUSH_TOKEN_KEY);
    localStorage.removeItem(PUSH_TOKEN_KEY);
    localStorage.removeItem(PUSH_CHECK_KEY);
    if (!tok || sample) return;
    try { await call('unregisterPush', me, tok); } catch (e) { /* 次に送ったとき、届かなければ自動で消える */ }
    try { if (messaging) await messaging.deleteToken(); } catch (e) { /* 何もしない */ }
    if (!silent) { pushMsg = 'この端末の通知を止めました。'; render(); }
  }

  /**
   * 端末では通知を許可済みなのに、ボード側の登録だけ消えているとき（名前の変更・入り直しのあと）、
   * 確認を出さずにそのまま登録し直す
   */
  let restoring = false;
  const canRestore = () => !sample && me && supported && Notification.permission === 'granted' && !localStorage.getItem(PUSH_TOKEN_KEY);
  async function restore() {
    if (restoring || !canRestore()) return;
    restoring = true;
    try {
      const tok = await getToken();
      if (tok && me) {
        await call('registerPush', me, tok, deviceName());
        localStorage.setItem(PUSH_TOKEN_KEY, tok);
        localStorage.setItem(PUSH_CHECK_KEY, new Date().toDateString());
        if (view === 'notice' || view === 'push') render();
      }
    } catch (e) { /* 失敗したときは、これまでどおり「設定する」から手で入れられる */ }
    restoring = false;
  }

  /** 1日1回、宛先が変わっていないか確かめて登録し直す */
  async function recheck() {
    if (canRestore()) { await restore(); return; }
    if (sample || !me || !isOn()) return;
    // 開くたびに受け取りの準備をする（画面を開いている間の通知は、ここで受け取って通知欄に出す）
    try { await navigator.serviceWorker.register('firebase-messaging-sw.js'); await getMessaging(); } catch (e) { /* 何もしない */ }
    const today = new Date().toDateString();
    if (localStorage.getItem(PUSH_CHECK_KEY) === today) return;
    try {
      const tok = await getToken();
      if (tok) {
        await call('registerPush', me, tok, deviceName());
        localStorage.setItem(PUSH_TOKEN_KEY, tok);
        localStorage.setItem(PUSH_CHECK_KEY, today);
      }
    } catch (e) { /* 次に開いたときにまた試す */ }
  }

  /* ---- 画面 ---- */
  function banner() {
    if (isOn()) return null;
    if (canRestore()) { restore(); return null; }   // 許可済みなら聞かずに登録し直す
    const hid = Number(localStorage.getItem(PUSH_HIDE_KEY) || 0);
    if (Date.now() - hid < 7 * 864e5) return null;   // 「あとで」から1週間は出さない
    return el('div', { class: 'pushbar' },
      el('div', { class: 'pushbar-t' }, '🔔 連絡が来たらスマホに知らせる'),
      el('div', { class: 'pushbar-b' },
        el('button', { class: 'btn main', onclick: () => go('push') }, '設定する'),
        el('button', { class: 'btn', onclick: () => { localStorage.setItem(PUSH_HIDE_KEY, String(Date.now())); render(); } }, 'あとで')));
  }

  /* ---- はじめて入ったときに1回だけ、画面いっぱいで通知をすすめる ---- */
  let welcomeBox = null;
  function fillWelcome() {
    if (!welcomeBox) return;
    const done = isOn();
    welcomeBox.firstChild.replaceChildren(
      el('div', { style: 'font-size:40px;text-align:center' }, '🔔'),
      el('h2', { style: 'margin:4px 0 8px;text-align:center;font-size:20px' }, done ? '通知がオンになりました' : 'スマホの通知をオンにしてください'),
      !done && el('p', { style: 'margin:0 0 8px' }, '新しい連絡やシフト募集が来たら、すぐにスマホに知らせが届きます。見逃しがなくなります。'),
      error && el('div', { class: 'msg' }, error),
      ...pushParts(),
      el('button', { class: 'btn' + (done ? ' main' : ''), style: 'width:100%;margin-top:10px', onclick: closeWelcome }, done ? '閉じる' : 'あとで（歯車マークの設定からもできます）'));
  }
  function closeWelcome() { if (welcomeBox) welcomeBox.remove(); welcomeBox = null; pushMsg = ''; render(); }
  function maybeWelcome() {
    if ((sample && !/[?&]welcome/.test(location.search)) || welcomeBox || !me || view !== 'notice' || isOn() || canRestore()) return;
    if (localStorage.getItem(PUSH_WELCOME_KEY)) return;
    if (document.querySelector('div[style*="z-index:1000"]')) return; // アップデートのお知らせが出ているときは、次に開いたとき
    localStorage.setItem(PUSH_WELCOME_KEY, String(Date.now()));
    welcomeBox = el('div', { style: 'position:fixed;inset:0;z-index:1001;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px' },
      el('div', { class: 'card', style: 'max-width:420px;width:100%;max-height:90vh;overflow:auto;margin:0' }));
    document.body.append(welcomeBox);
    fillWelcome();
  }

  function step(n, text) {
    return el('li', {}, el('span', { class: 'num' }, n), el('span', {}, text));
  }

  /** 通知の状態と、オン・オフのボタン（通知の画面と「設定」の両方で使う） */
  function pushParts() {
    const box = [];
    if (pushMsg) box.push(el('div', { class: 'ok-msg' }, pushMsg));
    if (ios && !standalone && !sample) {
      box.push(
        el('p', {}, 'iPhoneでは、ボードを「ホーム画面に追加」して、そこから開くと通知が届きます（iOS 16.4以降）。'),
        el('ol', { class: 'pushsteps' },
          step(1, 'Safariで、このページを開く'),
          step(2, '下の共有ボタン（□に↑）を押す'),
          step(3, '「ホーム画面に追加」を押す'),
          step(4, 'ホーム画面の「連絡ボード」から開き、もう一度ここへ')));
    } else if (!supported && !sample) {
      box.push(
        el('p', {}, 'この端末・ブラウザでは通知を受け取れません。'),
        el('p', { class: 'pushnote' }, 'iPhoneは iOS 16.4 以降、AndroidはChromeでお試しください。'));
    } else if (!sample && Notification.permission === 'denied') {
      box.push(
        el('p', {}, '通知が「許可しない」になっています。'),
        el('p', { class: 'pushnote' }, ios
          ? 'iPhoneの「設定」→「通知」→「連絡ボード」で、通知を許可してください。'
          : 'ブラウザのアドレス欄の左（鍵のマーク）→「通知」を「許可」にしてください。'));
    } else if (isOn()) {
      box.push(
        el('p', {}, '✅ この端末は通知がオンです。'),
        el('p', { class: 'pushnote' }, '自分あての連絡・タスクが来たときと、まだ確認していない連絡の再通知が届きます。'),
        el('button', { class: 'btn sub', style: 'width:100%;margin-top:10px', onclick: () => turnOff(false) }, 'この端末の通知を止める'));
    } else {
      box.push(
        el('p', {}, '自分あての連絡・タスクが来たら、この端末に通知が届きます。'),
        el('p', { class: 'pushnote' }, '次に出てくる確認で「許可」を押してください。'),
        el('button', { class: 'btn main', style: 'width:100%;margin-top:10px', disabled: pushBusy, onclick: turnOn },
          pushBusy ? '準備中…' : '通知をオンにする'));
    }
    return box;
  }
  window.pushParts = pushParts;

  function renderPush() {
    show(
      el('h2', { class: 'pushtitle' }, 'スマホに通知'),
      error && el('div', { class: 'msg' }, error),
      el('div', { class: 'card' }, pushParts()),
      el('button', { class: 'btn', style: 'width:100%;margin-top:14px', onclick: () => go('notice') }, '連絡に戻る'));
  }

  /* ---- 今の画面の仕組みに足す ---- */
  const origRender = render, origGo = go, origLogout = logout;

  render = function () {
    if (welcomeBox) fillWelcome();
    if (view === 'push') { renderNav(); renderPush(); return; }
    origRender();
    if (view === 'notice' && !welcomeBox) setTimeout(maybeWelcome, 1500);
    if (view === 'notice') {
      const b = banner();
      if (b) app.prepend(b);
      else if (isOn()) app.append(el('div', { class: 'pushfoot' }, '🔔 通知オン ・ ',
        el('a', { href: '#', onclick: e => { e.preventDefault(); go('settings'); } }, '設定')));
    }
  };

  go = async function (next, keepNotice) {
    if (next !== 'push') { pushMsg = ''; return origGo(next, keepNotice); }
    view = 'push'; error = '';
    if (!keepNotice) notice = '';
    renderWho(); renderNav();
    window.scrollTo(0, 0);
    renderPush();
  };

  logout = function () {
    localStorage.removeItem(PUSH_WELCOME_KEY);
    // 別の人がこの端末で入ったときに、前の人の通知が届かないようにする
    turnOff(true);
    return origLogout();
  };

  recheck();
})();
