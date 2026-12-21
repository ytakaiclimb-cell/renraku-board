/*
 * 連絡ボード LINEリマインド（サーバー側・Apps Script）
 *
 * 「リマインド：12/20 9時 棚卸の準備」「リマインド：30分後 発注の締め」と書くと、
 * その時刻にD-BOTがグループへお知らせを送る。
 * 「リマインド一覧」で待っているものを見る。「リマインド取消：番号」でやめる。
 * LINE取込.gs と LINE予定.gs と一緒に使う（日時の読み方は LINE予定 と共通）。
 *
 * ■ 料金の注意
 *   お知らせは「返事」ではなく、D-BOTから送るメッセージ（プッシュ）なので、LINEの無料通数を使う。
 *   グループへ1回送ると「グループの人数分」の通数になる（10人なら10通）。無料プランは月200通まで。
 *   上限を超えると送れなくなるだけで、勝手にお金はかからない（シートに「失敗」と残る）。
 *
 * ■ 入れ方
 *   1. このファイルを、連絡ボードの Apps Script に新しいファイルとして貼る（名前：LINEリマインド）
 *   2. エディタで lineRemindSetup を1回実行する（5分ごとに送る時刻を見る予約をする）
 *   3. デプロイを管理 → 鉛筆 → 新バージョン
 */

const LINE_REMIND_SHEET = 'LINEリマインド';
const LINE_REMIND_HEAD = ['番号', 'グループID', 'グループ名', '送る日時', '内容', '登録した人', '状態', '登録日時'];

function lineRemindCommand_(text) {
  if (/^\s*リマインド\s*一覧\s*$/.test(text)) return 'list';
  if (/^\s*リマインド\s*(取消|取り消し|削除|中止)\s*[：:]/.test(text)) return 'cancel';
  if (/^\s*リマインド\s*[：:]/.test(text)) return 'add';
  return '';
}

/* LINE取込.gs から呼ばれる（グループの許可は確認済み） */
function lineRemindHandle_(ev, msg, src, g) {
  const kind = lineRemindCommand_(msg.text);
  const sh = lineSheet_(LINE_REMIND_SHEET, LINE_REMIND_HEAD);
  if (kind === 'list') { lineReply_(ev.replyToken, lineRemindList_(sh, g)); return; }
  if (kind === 'cancel') { lineReply_(ev.replyToken, lineRemindCancel_(sh, g, msg.text)); return; }

  const p = lineRemindParse_(msg.text);
  if (p.error) { lineReply_(ev.replyToken, p.error); return; }
  const who = linePerson_(src.groupId, src.userId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let no;
  try {
    const last = sh.getLastRow();
    const nos = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => +r[0] || 0) : [];
    no = (nos.length ? Math.max.apply(null, nos) : 0) + 1;
    sh.appendRow([no, src.groupId, g.name || '', p.at, lineSafe_(p.title), who ? who.name : '', '待ち', new Date()]);
  } finally { lock.releaseLock(); }
  lineTrace_('→ リマインドを登録：番号 ' + no);
  const cnt = g.dm ? { count: 1 } : lineGet_('/group/' + src.groupId + '/members/count');
  lineReply_(ev.replyToken, lineRemindWhen_(p.at) + (g.dm ? ' に、ここへお知らせします：' : ' に、このグループへお知らせします：') + p.title + '（番号 ' + no + '）'
    + (cnt && cnt.count ? '\n※ お知らせはLINEの無料通数を使います（' + (g.dm ? '1回で1通' : 'このグループは ' + cnt.count + '人なので、1回で' + cnt.count + '通') + '）' : ''));
}

/* 「リマインド：〜」を {at: Date, title} にする。時刻がなければ朝9時 */
function lineRemindParse_(raw, now) {
  now = now || new Date();
  const m = String(raw).replace(/\r/g, '').match(/^\s*リマインド\s*[：:]\s*([\s\S]*)$/);
  if (!m) return { error: '「リマインド：」で始めてください。' };
  const EX = '\n例）リマインド：12/20 9時 棚卸の準備\n例）リマインド：30分後 発注の締め';
  const s = m[1].replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim();
  // 「30分後」「1時間後」「2時間半後」
  const rel = s.match(/^(?:(\d+)\s*時間\s*(半)?)?\s*(?:(\d+)\s*分)?\s*後[\s　]*([\s\S]*)$/);
  if (rel && (rel[1] || rel[3])) {
    const min = (+rel[1] || 0) * 60 + (rel[2] ? 30 : 0) + (+rel[3] || 0);
    const title = rel[4].trim();
    if (!title) return { error: 'お知らせする内容がありません。' + EX };
    if (min < 1 || min > 60 * 24 * 60) return { error: '時間が読めません。' + EX };
    return { at: new Date(now.getTime() + min * 60000), title: title.slice(0, 200) };
  }
  if (typeof lineCalParse_ !== 'function') return { error: '日時の読み取りには「LINE予定」のファイルが必要です。' };
  const p = lineCalParse_('予定：' + s, now);
  if (p.error) return { error: p.error.replace(/予定の名前/g, 'お知らせする内容').replace(/例）[^\n]*/g, '').trim() + EX };
  const d = lineToDate_(p.ymd);
  const hm = p.start || [9, 0];
  const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hm[0], hm[1]);
  if (at <= now) return { error: lineRemindWhen_(at) + ' はもう過ぎています。' };
  return { at, title: (p.title + (p.body ? '\n' + p.body : '')).slice(0, 200) };
}

function lineRemindWhen_(d) {
  return Utilities.formatDate(d, LINE_TZ, 'M/d') + '(' + '月火水木金土日'.charAt(+Utilities.formatDate(d, LINE_TZ, 'u') - 1) + ') '
    + Utilities.formatDate(d, LINE_TZ, 'H:mm');
}

function lineRemindList_(sh, g) {
  const rows = sh.getDataRange().getValues().slice(1)
    .filter(r => String(r[1]) === g.id && r[6] === '待ち' && r[3] instanceof Date)
    .sort((a, b) => a[3] - b[3]);
  if (!rows.length) return '待っているリマインドはありません。';
  return 'リマインド（' + rows.length + '件）\n' + rows.slice(0, 20).map(r => '・' + r[0] + ' ' + lineRemindWhen_(r[3]) + ' ' + r[4]).join('\n')
    + (rows.length > 20 ? '\nほか ' + (rows.length - 20) + '件' : '') + '\nやめるとき：リマインド取消：番号';
}

function lineRemindCancel_(sh, g, text) {
  const n = +(String(text).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).match(/[：:]\s*#?(\d+)/) || [])[1];
  if (!n) return '番号を書いてください。番号は「リマインド一覧」で分かります。\n例）リマインド取消：3';
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (+v[i][0] === n && String(v[i][1]) === g.id) {
      if (v[i][6] !== '待ち') return '番号 ' + n + ' は「' + v[i][6] + '」なので、取り消せません。';
      sh.getRange(i + 1, 7).setValue('取消');
      return 'リマインドを取り消しました：' + v[i][4];
    }
  }
  return 'このグループに番号 ' + n + ' のリマインドはありません。';
}

/* ================= 時刻が来たら送る（5分ごとに自動で動く） ================= */

function lineRemindTick() {
  const sh = lineSS_().getSheetByName(LINE_REMIND_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const v = sh.getRange(2, 1, sh.getLastRow() - 1, LINE_REMIND_HEAD.length).getValues();
    const now = new Date();
    v.forEach((r, i) => {
      if (r[6] !== '待ち' || !(r[3] instanceof Date) || r[3] > now) return;
      const text = '【リマインド】' + String(r[4]).replace(/^'/, '') + (r[5] && /^C/.test(String(r[1])) ? '\n（' + r[5] + 'さんの登録）' : '');
      const res = UrlFetchApp.fetch(LINE_API + '/message/push', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + lineToken_(), 'X-Line-Retry-Key': Utilities.getUuid() },
        payload: JSON.stringify({ to: String(r[1]), messages: [{ type: 'text', text: text.slice(0, 4000) }] }),
      });
      const code = res.getResponseCode();
      const when = Utilities.formatDate(new Date(), LINE_TZ, 'M/d H:mm');
      sh.getRange(i + 2, 7).setValue(code === 200 ? '送信済 ' + when
        : code === 429 ? '失敗（無料通数の上限か、送りすぎ）' : '失敗（' + code + '）');
    });
  } finally { lock.releaseLock(); }
}

/* ================= 準備（エディタから手で実行する） ================= */

/* シートを作り、5分ごとに送る時刻を見る予約をする */
function lineRemindSetup() {
  lineSheet_(LINE_REMIND_SHEET, LINE_REMIND_HEAD);
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'lineRemindTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('lineRemindTick').timeBased().everyMinutes(5).create();
  console.log('「' + LINE_REMIND_SHEET + '」シートを用意し、5分ごとに送る予約をしました（お知らせは最大5分ほど遅れることがあります）');
  const q = lineGet_('/message/quota'), c = lineGet_('/message/quota/consumption');
  if (q && c) console.log('今月のLINE通数：' + c.totalUsage + ' / ' + (q.value != null ? q.value : '上限なし'));
}

/* 読むだけ：今月のLINEの通数を見る */
function lineRemindQuota() {
  const q = lineGet_('/message/quota'), c = lineGet_('/message/quota/consumption');
  console.log(q && c ? '今月のLINE通数：' + c.totalUsage + ' / ' + (q.value != null ? q.value : '上限なし') : '通数を取れませんでした');
}
