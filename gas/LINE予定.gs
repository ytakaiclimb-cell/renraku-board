/*
 * 連絡ボード LINE予定（サーバー側・Apps Script）
 *
 * LINEグループで「予定：12/20 10時 棚卸」と書くと、Googleカレンダーに予定を入れる。
 * 「今日の予定」「明日の予定」「今週の予定」「来週の予定」「予定一覧」で、予定を返事で知らせる。
 * 頭に「@D-BOT」を付けてもよい。LINE取込.gs と一緒に使う（このファイルだけでは動かない）。
 *
 * ■ 入れ方
 *   1. このファイルを、連絡ボードの Apps Script に新しいファイルとして貼る（名前：LINE予定）
 *   2. エディタで lineCalSetup を1回実行する
 *      → 「D-BOT 予定」というカレンダーを作り、その番号をスクリプト プロパティ LINE_CALENDAR_ID に入れる
 *      → 初めてのときはカレンダーを使う許可を求められるので、許可する
 *   3. デプロイを管理 → 鉛筆 → 新バージョン
 *
 * ■ 書き方の例
 *   予定：12/20 10時 棚卸
 *   予定：明日 15:00〜16:30 面接 場所：事務所
 *   予定：12/24 クリスマス準備            （時刻なし＝終日）
 *   予定：12/26 午後2時〜4時 本部会議
 *   本部の〇〇さんも来る                  （2行目からはメモ）
 */

const LINE_CAL_NAME = 'D-BOT 予定';

/* 予定の言葉か。'add'（予定：）/ 'list'（今日の予定 など）/ '' */
function lineCalCommand_(text) {
  if (/^\s*予定\s*[：:]/.test(text)) return 'add';
  if (/^\s*(今日|本日|明日|今週|来週)?\s*の?\s*予定\s*(一覧)?\s*[?？]?\s*$/.test(text)) return 'list';
  return '';
}

/* LINE取込.gs から呼ばれる（グループの許可は確認済み） */
function lineCalHandle_(ev, msg, src, g) {
  const cal = lineCal_();
  if (!cal) {
    lineTrace_('→ カレンダーがまだない');
    lineReply_(ev.replyToken, '予定の機能はまだ準備中です。管理者が Apps Script で lineCalSetup を実行すると使えます。');
    return;
  }
  if (lineCalCommand_(msg.text) === 'list') {
    lineTrace_('→ 予定一覧に返事');
    lineReply_(ev.replyToken, lineCalList_(cal, g, msg.text));
    return;
  }
  const p = lineCalParse_(msg.text);
  if (p.error) { lineTrace_('→ 予定が読めない'); lineReply_(ev.replyToken, p.error); return; }
  const who = linePerson_(src.groupId, src.userId) || { id: '', name: 'LINE：' + (g.name || 'グループ') };
  const e = lineCalAdd_(cal, p, who, g);
  lineTrace_('→ 予定を入れた');
  const off = String(PropertiesService.getScriptProperties().getProperty('LINE_REPLY') || '').toLowerCase() === 'off';
  if (!off) lineReply_(ev.replyToken, '予定に入れました：' + lineCalWhen_(e) + ' ' + p.title + (p.where ? '（' + p.where + '）' : ''));
}

/* ================= 読む ================= */

/* 「予定：〜」を {ymd, start:[時,分]|null, end, title, body, where} に分ける */
function lineCalParse_(raw, now) {
  now = now || new Date();
  const m = String(raw).replace(/\r/g, '').match(/^\s*予定\s*[：:]\s*([\s\S]*)$/);
  if (!m) return { error: '「予定：」で始めてください。' };
  const EX = '\n例）予定：12/20 10時 棚卸\n例）予定：明日 15:00〜16:30 面接';
  const lines = m[1].split('\n');
  let where = '';
  const pick = s => s.replace(/(?:^|[\s　])場所\s*[：:]\s*([^\n]*)/, (_, v) => { where = v.trim(); return ''; });
  let s = pick(lines.shift() || '').trim();
  let body = pick(lines.join('\n')).trim();
  s = s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/：/g, ':').replace(/／/g, '/').replace(/[～〜~]/g, '〜');

  const dm = s.match(/^(今日|本日|明日|明後日|あさって|\d{4}[-\/年.]\d{1,2}[-\/月.]\d{1,2}日?|\d{1,2}[\/月.]\d{1,2}日?)[\s　]*(?:[（(][^）)]*[）)])?/);
  if (!dm) return { error: '日付が読めません。日付を先に書いてください。' + EX };
  const ymd = lineParseDue_(dm[1], now);
  if (!ymd) return { error: '「' + dm[1] + '」は日付として正しくありません。' + EX };
  const today = Utilities.formatDate(now, LINE_TZ, 'yyyy-MM-dd');
  if (ymd < today) return { error: Utilities.formatDate(lineToDate_(ymd), LINE_TZ, 'M/d') + ' はもう過ぎています。' };
  s = s.slice(dm[0].length).replace(/^[\s　]+/, '');

  const T = '(午前|午後)?[\\s　]*(\\d{1,2})(?::(\\d{2})|時(?:[\\s　]*(\\d{1,2})分|(半))?)';
  const tm = s.match(new RegExp('^' + T + '(?:[\\s　]*(?:〜|-|－|から)[\\s　]*' + T + '(?:まで)?)?'));
  let start = null, end = null;
  if (tm) {
    start = lineCalHM_(tm[1], tm[2], tm[3], tm[4], tm[5]);
    if (tm[7]) end = lineCalHM_(tm[6] || tm[1], tm[7], tm[8], tm[9], tm[10]);
    if (!start || (tm[7] && !end)) return { error: '時刻が読めません。' + EX };
    if (end && end[0] * 60 + end[1] <= start[0] * 60 + start[1]) return { error: '終わりの時刻が、始まりより前になっています。' };
    s = s.slice(tm[0].length).trim();
  }
  let title = s;
  if (!title && body) { const bl = body.split('\n'); title = bl.shift().trim(); body = bl.join('\n').trim(); }
  if (!title) return { error: '予定の名前がありません。' + EX };
  return { ymd, start, end, title: title.slice(0, 100), body, where };
}

function lineCalHM_(ap, h, mm, mm2, half) {
  h = +h;
  const mi = mm != null ? +mm : mm2 != null ? +mm2 : half ? 30 : 0;
  if (ap === '午後' && h < 12) h += 12;
  if (ap === '午前' && h === 12) h = 0;
  return h > 23 || mi > 59 ? null : [h, mi];
}

/* ================= カレンダー ================= */

function lineCal_() {
  const id = PropertiesService.getScriptProperties().getProperty('LINE_CALENDAR_ID');
  return id ? CalendarApp.getCalendarById(id) : null;
}

function lineCalAdd_(cal, p, who, g) {
  const day = lineToDate_(p.ymd);
  const opt = { description: ['［LINE：' + (g.name || 'グループ') + '］登録：' + who.name, p.body].filter(Boolean).join('\n') };
  if (p.where) opt.location = p.where;
  let e;
  if (p.start) {
    const st = new Date(day.getFullYear(), day.getMonth(), day.getDate(), p.start[0], p.start[1]);
    const en = p.end ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), p.end[0], p.end[1]) : new Date(st.getTime() + 3600e3);
    e = cal.createEvent(p.title, st, en, opt);
  } else {
    e = cal.createAllDayEvent(p.title, day, opt);
  }
  e.setTag('lineGroup', g.id);
  return e;
}

/* 「12/20(土) 10:00〜11:00」「12/24(水) 終日」 */
function lineCalWhen_(e) {
  const st = e.isAllDayEvent() ? e.getAllDayStartDate() : e.getStartTime();
  const day = Utilities.formatDate(st, LINE_TZ, 'M/d') + '(' + '月火水木金土日'.charAt(+Utilities.formatDate(st, LINE_TZ, 'u') - 1) + ')';
  if (e.isAllDayEvent()) return day + ' 終日';
  return day + ' ' + Utilities.formatDate(st, LINE_TZ, 'H:mm') + '〜' + Utilities.formatDate(e.getEndTime(), LINE_TZ, 'H:mm');
}

/* 一覧の期間。今日／明日／今週（日曜まで）／来週（月〜日）／なし＝今日から7日 */
function lineCalRange_(text, now) {
  now = now || new Date();
  const w = (String(text).match(/(今日|本日|明日|今週|来週)/) || [])[1] || '';
  const day = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const toMon = 7 - (now.getDay() + 6) % 7;              // 次の月曜まであと何日
  if (w === '今日' || w === '本日') return { label: '今日', from: day(0), to: day(1) };
  if (w === '明日') return { label: '明日', from: day(1), to: day(2) };
  if (w === '今週') return { label: '今週', from: day(0), to: day(toMon) };
  if (w === '来週') return { label: '来週', from: day(toMon), to: day(toMon + 7) };
  return { label: 'これから7日間', from: day(0), to: day(7) };
}

/* このグループの予定と、カレンダーに直接入れた予定を出す（ほかのグループの予定は出さない） */
function lineCalList_(cal, g, text) {
  const r = lineCalRange_(text);
  const evs = cal.getEvents(r.from, r.to).filter(e => { const t = e.getTag('lineGroup'); return !t || t === g.id; });
  if (!evs.length) return r.label + 'の予定はありません。';
  const MAX = 20;
  const out = evs.slice(0, MAX).map(e => '・' + lineCalWhen_(e) + ' ' + e.getTitle() + (e.getLocation() ? '（' + e.getLocation() + '）' : ''));
  if (evs.length > MAX) out.push('ほか ' + (evs.length - MAX) + '件');
  return r.label + 'の予定（' + evs.length + '件）\n' + out.join('\n');
}

/* ================= 準備・確認用（エディタから手で実行する） ================= */

/* 「D-BOT 予定」カレンダーを作り、番号をスクリプト プロパティに入れる。もうあれば何もしない */
function lineCalSetup() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('LINE_CALENDAR_ID');
  const old = id ? CalendarApp.getCalendarById(id) : null;
  if (old) { console.log('もう準備できています：' + old.getName()); }
  else {
    const cal = CalendarApp.createCalendar(LINE_CAL_NAME, { timeZone: LINE_TZ });
    props.setProperty('LINE_CALENDAR_ID', cal.getId());
    console.log('カレンダー「' + LINE_CAL_NAME + '」を作りました。Googleカレンダーのアプリにも出ます。');
  }
  const tz = Session.getScriptTimeZone();
  console.log('スクリプトの時間帯：' + tz + (tz === LINE_TZ ? '（OK）' : '（Asia/Tokyo ではありません。時刻がずれるので知らせてください）'));
}

/* 読むだけ：書き方の例がどう読まれるかを表示する（何も書き換えない） */
function lineCalTest() {
  [
    '予定：12/20 10時 棚卸',
    '予定：明日 15:00〜16:30 面接 場所：事務所',
    '予定：12/24 クリスマス準備',
    '予定：12/26 午後2時〜4時 本部会議\n本部の〇〇さんも来る',
    '予定：棚卸',
    '今日の予定', '予定一覧', 'よていは？',
  ].forEach(t => console.log(JSON.stringify(t) + '\n→ ' + (lineCalCommand_(t) === 'add' ? JSON.stringify(lineCalParse_(t)) : (lineCalCommand_(t) || '（拾わない）'))));
}
