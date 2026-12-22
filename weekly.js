/*
 * 連絡ボード 週のまとめ（店長・SV・本部だけ）
 *
 * 前の7日間の「やること」の済み具合、残っている毎週・毎月の項目、まだの人がいる連絡、しばらく入っていない人を出す。
 * 「連絡」の画面のボタンから開く。毎週月曜日には、店長のスマホにも通知が届く。
 * サーバー側は コード.gs の weeklyApi・weeklyReport。
 */
(function () {
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  const sample = !inGas && !useApi;
  let wData = null, wSeq = 0;

  const canSee = () => isAdmin && myInfo && ['店長', 'SV', '本部'].indexOf(myInfo.role) >= 0;
  const day = s => { const d = new Date(s + 'T00:00:00'); return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WEEK[d.getDay()] + ')'; };

  const mock = () => Promise.resolve({ store: viewStore || 'A店', from: '2026-12-06', to: '2026-12-12', used: 6, rate: 68, people: 5,
    days: [22, 0, 30, 25, 28, 19, 27].map((n, i) => ({ date: '2026-12-' + String(6 + i).padStart(2, '0'), done: n, total: 37 })),
    missed: [{ text: '人工芝水拭き', miss: 6, of: 6 }, { text: 'ホールド仕分け', miss: 5, of: 6 }, { text: '窓拭き', miss: 4, of: 6 }],
    late: [{ text: '入金・両替', repText: '毎週 金', since: '2026-12-11' }],
    unread: [{ title: '年末年始の営業時間', due: '12/20', shift: false, names: ['鈴木', '佐藤'] }, { title: '12/23 午後のシフト募集', due: '', shift: true, names: ['小林'] }], unreadCount: 2,
    away: [{ name: '小林', last: '' }, { name: '鈴木', last: '12/3' }] });

  /** 「連絡」の画面に出すボタン */
  window.weeklyButton = function () {
    if (!canSee() || storeOff('weekly')) return null;
    return el('button', { class: 'btn sub', style: 'width:100%;margin-bottom:16px', onclick: () => go('weekly') }, '📊 週のまとめを見る');
  };

  const origRender = render, origGo = go, origLogout = logout;
  render = function () {
    if (view === 'weekly') { renderNav(); renderWeekly(); return; }
    origRender();
  };
  go = async function (next, keepNotice) {
    if (next !== 'weekly') return origGo(next, keepNotice);
    view = 'weekly'; error = ''; notice = '';
    renderWho(); renderNav();   // 見ている店舗を変えたときも、ここから読み直す
    window.scrollTo(0, 0);
    load();
  };
  logout = function () { wData = null; return origLogout(); };

  async function load() {
    if (!canSee()) { go('notice'); return; }
    if (!pin && !(myInfo && myInfo.pinAuth) && !sample) { renderPinForm(); return; }
    const seq = ++wSeq;
    wData = null; error = '';
    renderWeekly();
    try {
      const d = await (sample ? mock() : call('weekly', me, pin, viewStore));
      if (seq === wSeq) wData = d;
    } catch (e) { if (seq === wSeq) error = handleAdminError(e); }
    if (seq === wSeq && view === 'weekly') renderWeekly();
  }

  const card = (title, ...kids) => el('div', { class: 'card' }, el('h2', { style: 'margin:0 0 8px;font-size:17px' }, title), ...kids);
  const line = (left, right) => el('div', { style: 'display:flex;gap:10px;justify-content:space-between;align-items:baseline;padding:8px 0;border-top:1px solid rgba(128,128,128,.2)' },
    el('div', { style: 'min-width:0;word-break:break-word' }, left), right && el('div', { style: 'flex:none;font-size:13px;opacity:.75' }, right));

  function renderWeekly() {
    const back = el('button', { class: 'btn sub', style: 'width:100%;margin-top:4px', onclick: () => go('notice') }, '連絡にもどる');
    const w = wData;
    if (!w) { show(error ? el('div', { class: 'msg' }, error) : el('div', { class: 'loading' }, '集計しています…'), back); return; }
    show(
      el('div', { class: 'card' },
        el('div', { class: 'meta' }, el('span', { class: 'badge blue' }, '週のまとめ'), el('span', {}, w.store)),
        el('h2', { style: 'margin:4px 0 0' }, day(w.from) + ' 〜 ' + day(w.to))),
      !w.noDaily && card('毎日のやること',
        w.rate === null ? el('div', { class: 'hint' }, 'この7日間は、まだ1つも押されていません')
          : el('div', {}, el('b', { style: 'font-size:26px' }, '平均 ' + w.rate + '%'), el('span', { class: 'hint' }, '　済み')),
        w.days.map(d => el('div', { style: 'display:flex;align-items:center;gap:8px;font-size:13px;margin-top:6px' },
          el('span', { style: 'width:64px;flex:none' }, day(d.date)),
          el('div', { style: 'flex:1;height:8px;border-radius:4px;background:rgba(128,128,128,.22);overflow:hidden' },
            el('div', { style: 'height:100%;background:#16a34a;width:' + (d.total ? Math.round(d.done / d.total * 100) : 0) + '%' })),
          el('span', { style: 'width:64px;flex:none;text-align:right' }, d.done ? d.done + '/' + d.total : '記録なし'))),
        el('div', { class: 'hint' }, '1つも押されていない日は、平均に入れていません。項目は今のリストで数えています'),
        w.missed.length > 0 && el('div', { style: 'margin-top:12px' }, el('b', {}, 'できていない日が多い項目'),
          w.missed.map(x => line(x.text, x.of + '日のうち' + x.miss + '日まだ')))),
      w.late.length > 0 && card('残っている毎週・毎月のやること', w.late.map(x => line(x.text, day(x.since) + 'の分'))),
      card('まだの人がいる連絡' + (w.unreadCount ? '（' + w.unreadCount + '件）' : ''),
        w.unread.length ? w.unread.map(x => line([el('div', { style: 'font-weight:600' }, x.title),
          el('div', { class: 'hint', style: 'margin:2px 0 0' }, x.names.join('、'))], x.names.length + '名' + (x.due ? '・期限 ' + x.due : '')))
          : el('div', { class: 'hint' }, '全員が確認しています'),
        w.unreadCount > w.unread.length && el('div', { class: 'hint' }, '多い順に' + w.unread.length + '件を出しています'),
        w.unread.length > 0 && el('button', { class: 'btn sub', style: 'width:100%;margin-top:8px', onclick: () => go('manage') }, '「出した連絡」でもう一度知らせる')),
      card('7日以上入っていない人（' + w.away.length + ' / ' + w.people + '名）',
        w.away.length ? w.away.map(x => line(x.name, x.last ? '最後 ' + x.last : '記録なし'))
          : el('div', { class: 'hint' }, '全員が7日以内に入っています')),
      back);
  }
})();
