/*
 * 連絡ボード アップデートのお知らせ（画面側）
 *
 * 新しいお知らせ（UPDATES の先頭）を、まだ見ていない人に1回だけ出す。
 * 「設定」からいつでも見直せる。管理者はLINEのグループに流せる。
 * 次にアップデートしたときは、UPDATES の先頭に1つ足すだけ（id は日付など、前と違うものにする）。
 */
(function () {
  const UPDATES = [
    {
      id: '2026-12-21-2',
      title: '12/21 のアップデート（やることを2つに分けました）',
      all: [
        '「やること」の上で、「店のチェックリスト」（開店準備・閉店作業など、その店だけの項目）と「全店共通のやること」を切り替えられるようになりました。それぞれ、いくつ済んだかも出ます',
      ],
      admin: [],
    },
    {
      id: '2026-12-21',
      title: '12/21 のアップデート（返答・質問がトップに出る）',
      all: [
        '読み込みを少し速くしました',
      ],
      admin: [
        '「連絡」の画面のいちばん上に「返答・質問」が出るようになりました。シフト募集への返事（3日分）と、まだ回答していない質問が新しい順に並びます。タップすると、その連絡に移って回答できます',
        'シフト募集に返事が来たときや、質問が来たときに、連絡を出した人と、その人の店の店長のスマホに通知が届きます（通知をオンにしている人だけ）',
      ],
    },
    {
      id: '2026-12-14-4',
      title: '12/14 のアップデート（SVにも届く）',
      all: [],
      admin: [
        'スタッフ全員あての連絡は、その店を担当しているSVにも届くようになりました（通知・「まだの人」・「届く人」の人数にも入ります）。店長には、これまでどおり届きます',
        '期限のある連絡は、期限の前の日と当日の17時ごろに、まだ確認していない人へ自動で通知が届きます',
      ],
    },
    {
      id: '2026-12-14-3',
      title: '12/14 のアップデート（速さ）',
      all: [
        '「やること」と「タスク」は、前に開いたときの内容をすぐ出してから、新しい内容に入れ替えるようにしました（開くのが速くなります）',
      ],
      admin: [],
    },
    {
      id: '2026-12-14-2',
      title: '12/14 のアップデート（通知・ダークモード）',
      all: [
        '歯車マーク（設定）の中で、通知のオン・オフができるようになりました',
        '設定の「画面の明るさ」で、暗い画面（ダークモード）にできます。「スマホに合わせる」も選べます',
        '右上の「変更」は、まちがえて押すと名前を選ぶ画面に戻ってしまうため、設定の中の「別の人に切り替える」に移しました',
      ],
      admin: [],
    },
    {
      id: '2026-12-14',
      title: '12/14 のアップデート（設定ボタン）',
      all: [
        '画面右上の「設定」が歯車マーク（⚙）になりました。通知や表示する項目はここから変えられます',
      ],
      admin: [
        '本部の人どうしでも、タスクを振れるようになりました',
      ],
    },
    {
      id: '2026-12-13-2',
      title: '12/13 のアップデート（LINEで知らせる）',
      all: [],
      admin: [
        '連絡を出したあとの「LINEで知らせる」に、その連絡のタイトルが入るようになりました（重要・シフト募集・期限も入ります）',
      ],
    },
    {
      id: '2026-12-13',
      title: '12/13 のアップデート（毎日のやること）',
      all: [
        '下のメニューに「やること」を足しました。お店で毎日やることのチェック表です',
        'やったら押すと「済 名前 時刻」が付きます。上から順に（番号が小さいほど先に）やってください',
        '朝4時に全部が未チェックに戻ります',
        '「理解しました」を押しても戻ってしまう不具合と、ログイン画面に何度も戻される不具合を直しました',
      ],
      admin: [
        '「やること」の「項目を書き換える」で、自分の店の項目の内容・優先度を変えたり、足したり外したりできます（店長・社員・準社員・SV・本部）',
        '日付を選ぶと、前の日に誰が何をやったかを見られます（31日前まで）',
      ],
    },
    {
      id: '2026-12-11-5',
      title: '12/11 のアップデート（役割・タスク）',
      all: [],
      admin: [
        '役割に「社員」と「準社員」を足しました',
        '社員：スタッフ全員あての連絡を、自分の店とほかの店舗に出せます',
        '準社員：自分の店のスタッフ全員にだけ連絡を出せます',
        'どちらも、店長あての連絡とスタッフ管理はできません。「スタッフ」画面の「役割」で選べます',
        'タスクを振るとき、担当店舗の人だけが最初に出ます。ほかの店舗の人は「▼ ほかの店舗も選ぶ」から選べます',
      ],
    },
    {
      id: '2026-12-11-2',
      title: '12/11 のアップデート（追加）',
      all: [],
      admin: [
        '「スタッフ」画面で、名前を変えられるようになりました。今までの連絡・タスクなどの記録も新しい名前になります。本人は新しい名前を選んで入り直します（暗証番号はそのまま）',
        '仮の暗証番号を発行したら、「LINEで本人に送る」で、番号と入り方をそのまま本人に送れます',
      ],
    },
    {
      id: '2026-12-11',
      title: '12/11 のアップデート',
      all: [
        '見た目を新しくしました',
        '一人ずつの暗証番号で入るようになりました。番号は右上の「設定」から自分の番号に変えられます',
        'スマホに通知が届くようになりました（連絡の画面の「通知をオンにする」から）',
        '連絡の並び順を「期限が近い順・重要度順・投稿順」で切り替えられます',
        '期限が過ぎた連絡は「過去の連絡」にまとまります',
        '「質問あり」で聞いたことへの回答が、ボードで見られます',
        'マニュアルのカテゴリを折りたためるようになりました',
        'タスクに自分だけの「ToDo」を足しました。「ほかのアプリに送る」で、Googleタスク・メモ・LINEなどに送れます',
        '使わない項目（申し送り・マニュアル・ToDo）は、「設定」で隠せます',
      ],
      admin: [
        '「スタッフ」画面：人の追加・変更、仮の暗証番号の発行、だれがボードに入ったか・通知がオンかが分かります',
        '連絡を出すときの「よく使う宛先」：店長全体・全店スタッフ・関東や千葉などの地域ごと',
        '担当外の店舗にも連絡を出せます（店舗にまたがる施策など）',
        '通知なしで出す（ミュート）、まだ読んでいない人にもう一度通知、質問にボードから回答',
        '出した人の名前は管理者にだけ表示され、スタッフには役割だけが出ます',
      ],
    },
  ];
  // その人に関係のある一番新しいお知らせ（スタッフには管理者向けだけのお知らせは出さない）
  // 管理者向けの分を見せる人（準社員は除く）
  const isMgr = () => isAdmin && !(myInfo && ['社員', '準社員', 'スタッフ'].includes(myInfo.role));
  const forMe = u => u.all.length > 0 || (isMgr() && u.admin && u.admin.length > 0);
  const latestFor = () => UPDATES.find(forMe) || UPDATES[0];
  const seenKey = () => 'seenUpdate:' + (me || '');
  let shownNow = false;     // この画面を開いている間に、もう出したか
  let box = null;

  function close() {
    if (me) localStorage.setItem(seenKey(), latestFor().id);
    if (box) box.remove();
    box = null;
  }

  // LINEのグループに流す文（スタッフにも分かる「みんな」の分だけ）
  function lineText(u) {
    return ['【連絡ボード ' + u.title + '】', ...u.all.map(t => '・' + t), '', location.href.split('#')[0].split('?')[0]].join('\n');
  }

  function open(u) {
    u = u || latestFor();
    if (box) box.remove();
    const list = items => el('ul', { style: 'margin:8px 0 0;padding-left:20px;line-height:1.6' }, items.map(t => el('li', { style: 'margin:4px 0' }, t)));
    box = el('div', { style: 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px',
      onclick: e => { if (e.target === box) close(); } },
      el('div', { role: 'dialog', 'aria-label': 'アップデートのお知らせ',
        style: 'background:#fff;border-radius:16px;max-width:480px;width:100%;max-height:85vh;overflow:auto;padding:20px' },
        el('div', { class: 'meta', style: 'margin:0' }, 'アップデートのお知らせ'),
        el('h2', { style: 'margin:4px 0 8px;font-size:20px' }, u.title),
        u.all.length > 0 && [el('b', {}, 'みんな'), list(u.all)],
        isMgr() && u.admin && u.admin.length && [el('b', { style: 'display:block;margin-top:14px' }, '管理者（本部・SV・店長）'), list(u.admin)],
        isMgr() && u.all.length > 0 && el('a', { class: 'btn line', target: '_blank', rel: 'noopener', style: 'display:block;text-align:center;margin-top:16px',
          href: 'https://line.me/R/share?text=' + encodeURIComponent(lineText(u)) }, 'LINEのグループに流す'),
        isMgr() && u.all.length > 0 && el('div', { class: 'hint' }, 'LINEには「みんな」の分だけが入ります'),
        el('button', { class: 'btn main', style: 'width:100%;margin-top:12px', onclick: close }, '閉じる')));
    document.body.append(box);
  }

  /** 「設定」から見直す */
  window.openUpdates = () => open(latestFor());

  // 入ったあと、まだ見ていなければ1回だけ出す
  const origNav = renderNav;
  renderNav = function () {
    origNav();
    if (me && !shownNow && localStorage.getItem(seenKey()) !== latestFor().id) {
      shownNow = true;
      setTimeout(() => { if (me && localStorage.getItem(seenKey()) !== latestFor().id) open(); }, 300);
    }
  };
  const origLogout = logout;
  logout = function () { shownNow = false; if (box) { box.remove(); box = null; } return origLogout(); };
})();
