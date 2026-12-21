/*
 * 連絡ボード LINE朝のまとめ（サーバー側・Apps Script）
 *
 * 毎朝、今日の予定・今日のリマインド・期限が今日か過ぎたタスクをまとめて送る。
 *   グループ：「LINEグループ」シートの「朝のまとめ」に ○ を付けたグループへ
 *   1対1  ：D-BOTとのトークで「朝のまとめ：オン」と送った人へ（「朝のまとめ：オフ」でやめる）
 * 書くことが何もない日は送らない（通数を使わない）。
 * 「朝のまとめ」と送ると、今すぐ返事で見られる（返事なので無料）。
 * LINE取込.gs と一緒に使う（予定・リマインドのファイルがあれば、その分も入る）。
 *
 * ■ 料金の注意
 *   毎朝のまとめは D-BOT から送るメッセージ（プッシュ）なので、LINEの無料通数（月200通）を使う。
 *   グループへは1回で「人数分」。8人のグループに毎日送ると、それだけで月240通前後になり、無料分を超える。
 *   1対1なら1人1日1通（30日で30通）。上限を超えると送れないだけで、勝手にお金はかからない。
 *
 * ■ 入れ方
 *   1. このファイルを、連絡ボードの Apps Script に新しいファイルとして貼る（名前：LINE朝のまとめ）
 *   2. エディタで lineMorningSetup を1回実行する（見出しを足し、毎朝7時の予約をする）
 *   3. デプロイを管理 → 鉛筆 → 新バージョン
 *
 * ■ ほかに使えるスクリプト プロパティ（なくても動く）
 *   LINE_MORNING_HOUR … 送る時（0〜23）。ふつうは 7
 *   LINE_MORNING_DAYS … 送る曜日。ふつうは「月火水木金土日」（例：月火水木金）
 */

function lineMorningCommand_(text) {
  if (/^\s*朝の?まとめ\s*[：:]\s*(オン|on|ON|はい|送って)\s*$/.test(text)) return 'on';
  if (/^\s*朝の?まとめ\s*[：:]\s*(オフ|off|OFF|いいえ|止めて|とめて)\s*$/.test(text)) return 'off';
  if (/^\s*朝の?まとめ\s*$/.test(text)) return 'show';
  return '';
}

/* LINE取込.gs から呼ばれる */
function lineMorningHandle_(ev, msg, src, g) {
  const kind = lineMorningCommand_(msg.text);
  if (kind === 'show') {
    lineReply_(ev.replyToken, (g.dm ? lineMorningPersonText_(src.userId) : lineMorningGroupText_(g)) || '今日の予定・リマインド・期限のタスクはありません。');
    return;
  }
  if (!g.dm) {
    lineReply_(ev.replyToken, 'グループへの毎朝のまとめは、管理者が「' + LINE_GROUP_SHEET + '」シートの「朝のまとめ」に ○ を付けると届きます。\n自分だけに届けたいときは、D-BOTとの1対1のトークで「朝のまとめ：オン」と送ってください。');
    return;
  }
  lineMorningSetPerson_(src.userId, kind === 'on');
  lineReply_(ev.replyToken, kind === 'on'
    ? '毎朝' + lineMorningHour_() + '時ごろに、ここへまとめを送ります（書くことがない日は送りません）。やめるときは「朝のまとめ：オフ」。'
    : '毎朝のまとめを止めました。');
}

function lineMorningHour_() { return +(PropertiesService.getScriptProperties().getProperty('LINE_MORNING_HOUR') || 7); }

/* 「LINE名簿」のF列「朝のまとめ」に ○ を付ける／消す */
function lineMorningSetPerson_(userId, on) {
  const sh = lineSheet_(LINE_PEOPLE_SHEET, ['LINEのユーザーID', 'LINEの名前', 'ボードの名前', '最初に見た日']);
  if (String(sh.getRange(1, 6).getValue()) !== '朝のまとめ') {
    if (String(sh.getRange(1, 5).getValue()) === '') sh.getRange(1, 5).setValue('グループ');
    sh.getRange(1, 6).setValue('朝のまとめ');
  }
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === userId) { sh.getRange(i + 1, 6).setValue(on ? '○' : ''); return; }
  }
}

/* ================= まとめの中身 ================= */

function lineMorningToday_() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { from, to: new Date(from.getTime() + 864e5), ymd: Utilities.formatDate(now, LINE_TZ, 'yyyy-MM-dd'),
    label: Utilities.formatDate(now, LINE_TZ, 'M/d') + '(' + '月火水木金土日'.charAt(+Utilities.formatDate(now, LINE_TZ, 'u') - 1) + ')' };
}

/* 今日の予定（その場所の予定と、カレンダーに直接入れた予定） */
function lineMorningEvents_(placeId, day) {
  if (typeof lineCal_ !== 'function') return [];
  const cal = lineCal_();
  if (!cal) return [];
  return cal.getEvents(day.from, day.to).filter(e => { const t = e.getTag('lineGroup'); return !t || t === placeId; })
    .map(e => '・' + (e.isAllDayEvent() ? '終日' : Utilities.formatDate(e.getStartTime(), LINE_TZ, 'H:mm')) + ' ' + e.getTitle());
}

/* 今日送るリマインド（まだ送っていないもの） */
function lineMorningReminds_(placeId, day) {
  if (typeof LINE_REMIND_SHEET === 'undefined') return [];
  const sh = lineSS_().getSheetByName(LINE_REMIND_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getDataRange().getValues().slice(1)
    .filter(r => String(r[1]) === placeId && r[6] === '待ち' && r[3] instanceof Date && r[3] >= day.from && r[3] < day.to)
    .sort((a, b) => a[3] - b[3])
    .map(r => '・' + Utilities.formatDate(r[3], LINE_TZ, 'H:mm') + ' ' + String(r[4]).replace(/^'/, ''));
}

/* その人の、期限が今日か過ぎている未完了タスク */
function lineMorningDue_(name, day) {
  try {
    return lineMyOpen_({ name }).list.filter(t => t.due && String(t.due) <= day.ymd);
  } catch (e) { return []; }
}

/* グループあてのまとめ。書くことがなければ '' */
function lineMorningGroupText_(g) {
  const day = lineMorningToday_();
  const ev = lineMorningEvents_(g.id, day), rm = lineMorningReminds_(g.id, day);
  // このグループで話したことがある人（「LINE名簿」のE列）のタスク
  const tasks = [];
  const ps = lineSS_().getSheetByName(LINE_PEOPLE_SHEET);
  const staff = lineStaff_();
  if (ps) ps.getDataRange().getValues().slice(1).forEach(r => {
    if (String(r[4] || '').indexOf(g.id) < 0) return;
    const name = String(r[2] || '').trim() || lineMatchName_(String(r[1]), staff);
    if (!name) return;
    lineMorningDue_(name, day).forEach(t => tasks.push('・' + name.replace(/[\s　].*$/, '') + '：' + t.title + '（' + (String(t.due) < day.ymd ? '期限切れ' : '今日まで') + '）'));
  });
  if (!ev.length && !rm.length && !tasks.length) return '';
  return lineMorningJoin_('おはようございます。' + day.label + 'のまとめです。', ev, rm, tasks);
}

/* 1人あてのまとめ。書くことがなければ '' */
function lineMorningPersonText_(userId) {
  const g = lineDmInfo_(userId);
  if (!g.allowed) return '';
  const name = g.name.replace(/さん$/, '');
  const day = lineMorningToday_();
  const ev = lineMorningEvents_(userId, day), rm = lineMorningReminds_(userId, day);
  let open = [];
  try { open = lineMyOpen_({ name }).list; } catch (e) { open = []; }
  const due = open.filter(t => t.due && String(t.due) <= day.ymd);
  const tasks = due.map(t => '・' + t.id + ' ' + t.title + '（' + (String(t.due) < day.ymd ? '期限切れ' : '今日まで') + '）');
  if (open.length > due.length) tasks.push('（ほかに未完了 ' + (open.length - due.length) + '件。「タスク一覧」で見られます）');
  if (!ev.length && !rm.length && !due.length) return '';
  return lineMorningJoin_('おはようございます。' + name + 'さんの' + day.label + 'のまとめです。', ev, rm, tasks);
}

function lineMorningJoin_(head, ev, rm, tasks) {
  const out = [head];
  if (ev.length) out.push('', '■今日の予定', ev.join('\n'));
  if (rm.length) out.push('', '■今日のリマインド', rm.join('\n'));
  if (tasks.length) out.push('', '■期限が今日・過ぎたタスク', tasks.join('\n'));
  return out.join('\n');
}

/* ================= 毎朝送る（自動で動く） ================= */

function lineMorningTick() {
  const days = PropertiesService.getScriptProperties().getProperty('LINE_MORNING_DAYS') || '月火水木金土日';
  const today = '月火水木金土日'.charAt(+Utilities.formatDate(new Date(), LINE_TZ, 'u') - 1);
  if (days.indexOf(today) < 0) return;
  const ss = lineSS_();
  const sent = [];
  const gs = ss.getSheetByName(LINE_GROUP_SHEET);
  if (gs) gs.getDataRange().getValues().slice(1).forEach(r => {
    const g = lineGroupInfo_(String(r[0]), false);
    if (!g.allowed || !g.morning) return;
    const text = lineMorningGroupText_(g);
    if (text) sent.push((g.name || 'グループ') + '：' + lineMorningPush_(g.id, text));
  });
  const ps = ss.getSheetByName(LINE_PEOPLE_SHEET);
  if (ps) ps.getDataRange().getValues().slice(1).forEach(r => {
    if (!/^(○|◯|〇)$/.test(String(r[5] || '').trim())) return;
    const text = lineMorningPersonText_(String(r[0]));
    if (text) sent.push((r[2] || r[1]) + '：' + lineMorningPush_(String(r[0]), text));
  });
  console.log('朝のまとめ：' + (sent.length ? sent.join(' / ') : '送るものなし'));
  lineTrace_('朝のまとめ：' + (sent.length ? sent.length + '件' : '送るものなし'));
}

function lineMorningPush_(to, text) {
  const res = UrlFetchApp.fetch(LINE_API + '/message/push', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + lineToken_(), 'X-Line-Retry-Key': Utilities.getUuid() },
    payload: JSON.stringify({ to, messages: [{ type: 'text', text: text.slice(0, 4000) }] }),
  });
  const code = res.getResponseCode();
  return code === 200 ? '送信' : code === 429 ? '失敗（無料通数の上限か、送りすぎ）' : '失敗（' + code + '）';
}

/* ================= 準備・確認用（エディタから手で実行する） ================= */

/* 「LINEグループ」に「朝のまとめ」、「LINE名簿」に「グループ」「朝のまとめ」の見出しを足し、毎朝の予約をする */
function lineMorningSetup() {
  const gs = lineSheet_(LINE_GROUP_SHEET, ['グループID', 'グループ名', '使う', '追加した日', 'メモ']);
  if (String(gs.getRange(1, 6).getValue()) === '') gs.getRange(1, 6).setValue('要約');
  if (String(gs.getRange(1, 7).getValue()) !== '朝のまとめ') gs.getRange(1, 7).setValue('朝のまとめ');
  const ps = lineSheet_(LINE_PEOPLE_SHEET, ['LINEのユーザーID', 'LINEの名前', 'ボードの名前', '最初に見た日']);
  if (String(ps.getRange(1, 5).getValue()) === '') ps.getRange(1, 5).setValue('グループ');
  if (String(ps.getRange(1, 6).getValue()) !== '朝のまとめ') ps.getRange(1, 6).setValue('朝のまとめ');
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'lineMorningTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('lineMorningTick').timeBased().atHour(lineMorningHour_()).everyDays(1).inTimezone(LINE_TZ).create();
  console.log('見出しを足し、毎朝' + lineMorningHour_() + '時台に送る予約をしました');
}

/* 読むだけ：今朝のまとめが、どこへ何が送られるかを表示する（送らない） */
function lineMorningPreview() {
  const ss = lineSS_();
  const gs = ss.getSheetByName(LINE_GROUP_SHEET);
  if (gs) gs.getDataRange().getValues().slice(1).forEach(r => {
    const g = lineGroupInfo_(String(r[0]), false);
    if (g.allowed) console.log('【グループ：' + (g.name || g.id) + '】' + (g.morning ? '' : '（朝のまとめ ○ なし＝送らない）') + '\n' + (lineMorningGroupText_(g) || '（書くことなし＝送らない）'));
  });
  const ps = ss.getSheetByName(LINE_PEOPLE_SHEET);
  if (ps) ps.getDataRange().getValues().slice(1).forEach(r => {
    if (/^(○|◯|〇)$/.test(String(r[5] || '').trim())) console.log('【1対1：' + (r[2] || r[1]) + '】\n' + (lineMorningPersonText_(String(r[0])) || '（書くことなし＝送らない）'));
  });
}
