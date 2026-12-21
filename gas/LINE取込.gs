/*
 * 連絡ボード LINE取込（サーバー側・Apps Script）
 *
 * LINEグループで「タスク：〜」と書かれた発言を、「タスク」シートに1行足す。
 *
 * ■ 入れ方
 *   1. このファイルを、連絡ボードの Apps Script に新しいファイルとして貼る（名前：LINE取込）
 *   2. 今ある doPost(e) の「中の一番上」に、次の1行だけ足す：
 *        if (e && e.parameter && e.parameter.line === '1') return lineWebhook_(e);
 *   3. スクリプト プロパティに次の値を入れる（コードには書かない）
 *        LINE_CHANNEL_ACCESS_TOKEN … LINEのチャネルアクセストークン（長期）
 *        LINE_WEBHOOK_KEY          … lineMakeKey() を1回実行すると自動で入る
 *      ほかに使えるもの（なくても動く）
 *        LINE_REPLY      … off にすると、登録できたときの返信をしない（失敗の知らせだけ返す）
 *        SPREADSHEET_ID  … スクリプトがスプレッドシートに付いていない場合だけ入れる
 *
 * ■ 守り（Apps Script はLINEの署名ヘッダーを読めないため、代わりに3つ重ねる）
 *   1. 合言葉：Webhook URL の key が LINE_WEBHOOK_KEY と同じときだけ受ける
 *   2. 許可したグループだけ：「LINEグループ」シートの「使う」に ○ を付けたグループの発言だけ拾う
 *   3. 発言者の確認：LINEに「このグループにこの人がいるか」を問い合わせ、いなければ捨てる
 *
 * ■ 書き方の例（「タスク：」は全角でも半角でもよい）
 *   タスク：トイレの紙を補充 担当：鈴木 期限：12/20
 *   タスク：年末の棚卸し準備
 *   担当：@鈴木 @佐藤
 *   期限：明日
 *   内容：各店の棚卸し日を決めて報告
 */

const LINE_API = 'https://api.line.me/v2/bot';
const LINE_TZ = 'Asia/Tokyo';
const LINE_TASK_SHEET = 'タスク';
const LINE_GROUP_SHEET = 'LINEグループ';
const LINE_PEOPLE_SHEET = 'LINE名簿';

/* 「タスク」シートの見出しの呼び名（今の見出しに合わせて自動で探す） */
const LINE_TASK_COLS = {
  id: ['ID', 'ＩＤ', 'タスクID', '番号'],
  group: ['グループ', 'まとめ', 'グループID'],
  parent: ['親', '親ID', '親タスク'],
  from: ['振った人', '依頼者', '依頼した人', '差出人', '送った人'],
  to: ['担当', '担当者', '宛先', '振られた人'],
  title: ['タイトル', '件名', '題名'],
  body: ['内容', '本文', '詳細'],
  due: ['期限', '締切', 'しめきり', '締め切り'],
  state: ['状態', 'ステータス'],
  report: ['報告', '完了報告'],
  created: ['作成', '作成日', '作成日時', '登録日時', '振った日', '振った日時'],
  updated: ['更新', '更新日', '更新日時'],
  canceled: ['取消', '取り消し', 'キャンセル', '取消し'],
  line: ['LINEグループ', 'LINE'],
};

/* ================= 受け口 ================= */

function lineWebhook_(e) {
  const ok = ContentService.createTextOutput('OK');
  try {
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty('LINE_WEBHOOK_KEY');
    if (!key || e.parameter.key !== key) return ok;            // 合言葉ちがい：何もしない
    const body = JSON.parse((e.postData && e.postData.contents) || '{}');
    (body.events || []).forEach(ev => {
      try { lineHandleEvent_(ev); } catch (err) { console.error('LINE取込 失敗', err && err.stack || err); }
    });
  } catch (err) {
    console.error('LINE取込 失敗', err && err.stack || err);
  }
  return ok;
}

function lineHandleEvent_(ev) {
  // 同じ通知が2回届いても1回だけ処理する
  if (ev.webhookEventId) {
    const cache = CacheService.getScriptCache();
    const ck = 'lineev_' + ev.webhookEventId;
    if (cache.get(ck)) return;
    cache.put(ck, '1', 21600);
  }
  const src = ev.source || {};
  lineTrace_('届いた：' + ev.type + ' / ' + src.type + ' / 発言者ID' + (src.userId ? 'あり' : 'なし')
    + (ev.message && ev.message.type === 'text' ? ' / 「' + String(ev.message.text).slice(0, 15) + '」' : ''));
  // 1対1のトーク：その人だけの場所として、グループと同じ仕組みで動かす（宛先＝その人のID）
  const dm = src.type === 'user' && !!src.userId;
  if (dm) {
    src.groupId = src.userId;
    if (ev.type === 'follow') {
      const g = lineDmInfo_(src.userId);
      lineReply_(ev.replyToken, g.allowed ? 'D-BOTです。ここは' + g.name + 'の場所です。ほかの人には見えません。\n\n' + lineHelp_(g) : lineDmDenied_());
      return;
    }
  } else if (src.type !== 'group' || !src.groupId) return;      // トークルーム（複数人トーク）は使わない

  if (!dm && ev.type === 'join') {
    const g = lineGroupInfo_(src.groupId, true);
    if (!g.allowed) lineReply_(ev.replyToken, 'このグループはまだ連絡ボードにつながっていません。管理者が「' + LINE_GROUP_SHEET + '」シートの「使う」に ○ を付けると、「@D-BOT」を付けた発言に反応します。');
    return;
  }
  if (!dm && ev.type === 'leave') { lineMarkLeft_(src.groupId); return; }
  const ctx = () => dm ? lineDmInfo_(src.userId) : lineGroupInfo_(src.groupId, true);
  if (ev.type !== 'message' || !ev.message || ev.message.type !== 'text') return;

  // 頭の「@D-BOT」は取ってから見る
  let msg = lineStripSelf_(ev.message);
  // 候補から選ばずに「@D-BOT」と手で打った場合も、呼ばれたことにする
  const typedRe = new RegExp('^\\s*[@＠]\\s*(' + lineBotNames_().join('|') + ')[\\s　:：,、]*', 'i');
  const typedCall = typedRe.test(msg.text);
  if (typedCall) {
    const text = msg.text.replace(typedRe, ''), cut = msg.text.length - text.length;
    msg = { type: 'text', text, mention: { mentionees: ((msg.mention && msg.mention.mentionees) || []).filter(m => m.index >= cut).map(m => Object.assign({}, m, { index: m.index - cut })) } };
  }
  const called = dm || typedCall || ((ev.message.mention && ev.message.mention.mentionees) || []).some(m => m.isSelf);
  if (called) msg = Object.assign({}, msg, { text: lineLooseColon_(msg.text) });   // 呼ばれたときは「：」なしでも読む
  let cmd = lineCmdOf_(msg.text);
  // グループでは「@D-BOT」が付いた発言だけに反応する（LINE_NEED_CALL を off にすると、決まった言葉だけでも反応）
  const needCall = !dm && String(PropertiesService.getScriptProperties().getProperty('LINE_NEED_CALL') || 'on').toLowerCase() !== 'off';
  // 要約用に会話を残す（「要約」が ○ のグループだけ。要約の頼みそのものは残さない）
  if (!dm && typeof lineMorningCommand_ === 'function') { try { lineSeen_(src); } catch (e) { lineTrace_('名簿に残せない：' + e); } }
  if (!dm && typeof lineSumLog_ === 'function' && !(called && cmd === 'sum')) { try { lineSumLog_(src, ev.message); } catch (e) { lineTrace_('会話を残せない：' + e); } }
  if (needCall && !called) { lineTrace_('→ 「@D-BOT」が付いていないので拾わない'); return; }
  if (!cmd) {
    if (!called) { lineTrace_('→ 決まった言葉で始まらないので拾わない'); return; }
    const g0 = ctx();
    if (!g0.allowed) { lineTrace_('→ 使えない（グループの ○ がない／1対1で名簿にない）'); if (dm) lineReply_(ev.replyToken, lineDmDenied_()); return; }
    // 「@D-BOT」と呼ばれたのに決まった言葉がない：AIが使えれば読み替える。使えなければ使い方を返す（返事は無料）
    if (typeof lineAiRoute_ !== 'function') { lineTrace_('→ 呼ばれたので使い方を返す'); lineReply_(ev.replyToken, lineHelp_(g0)); return; }
    const me0 = linePerson_(src.groupId, src.userId);
    const r = lineAiRoute_(lineResolveMentions_(msg, src.groupId), g0, me0 && me0.name);
    if (r.reply) { lineTrace_('→ AIが返事'); lineReply_(ev.replyToken, r.reply); return; }
    msg = { type: 'text', text: r.text, mention: { mentionees: [] } };
    cmd = lineCmdOf_(msg.text);
    lineTrace_('→ AIが読み替え：「' + r.text.slice(0, 30) + '」');
    if (!cmd) { lineReply_(ev.replyToken, 'うまく読み取れませんでした。\n\n' + lineHelp_(g0)); return; }
  }

  const g = ctx();
  if (!g.allowed) { lineTrace_('→ 使えない（グループの ○ がない／1対1で名簿にない）'); if (dm) lineReply_(ev.replyToken, lineDmDenied_()); return; }

  if (cmd === 'name' && dm) { lineReply_(ev.replyToken, '名前の登録は、D-BOTのいるお店のグループで「@D-BOT 名前 佐々木」と送ってください。'); return; }
  if (cmd === 'name') { lineReply_(ev.replyToken, lineSetMyName_(src, msg.text)); return; }
  if (cmd === 'cal') { lineCalHandle_(ev, msg, src, g); return; }
  if (cmd === 'sum') { lineSumHandle_(ev, msg, src, g); return; }
  if (cmd === 'remind') { lineRemindHandle_(ev, msg, src, g); return; }
  if (cmd === 'lst') { lineListHandle_(ev, msg, src, g); return; }
  if (cmd === 'morning') { lineMorningHandle_(ev, msg, src, g); return; }

  if (cmd !== 'add') {
    const me = linePerson_(src.groupId, src.userId);
    if (!me) {
      lineReply_(ev.replyToken, 'あなたの名前が分かりません。' + LINE_NAME_HINT);
      return;
    }
    const out = cmd === 'list' ? lineListCmd_(me) : lineStatusCmd_(me, msg.text);
    lineTrace_('→ ' + (cmd === 'list' ? 'タスク一覧' : '完了・対応中') + 'に返事');
    lineReply_(ev.replyToken, out);
    return;
  }

  // 発言者の名前をLINEに問い合わせる。分からなくても登録はする（振った人は「LINE：グループ名」）
  let who = linePerson_(src.groupId, src.userId);
  const unknownWho = !who;
  if (!who) { lineTrace_('→ 発言者の名前が取れない（そのまま登録する）'); who = { id: '', name: 'LINE：' + (g.name || 'グループ') }; }

  const parsed = lineParseTask_(lineResolveMentions_(msg, src.groupId));
  if (parsed.error) { lineReply_(ev.replyToken, parsed.error); return; }
  const names = lineResolveNames_(parsed.to, lineStaff_());
  parsed.to = names.names;
  if (dm && !parsed.to.length && !unknownWho) parsed.to = [who.name];     // 1対1で担当がなければ自分のタスク

  const res = lineAddTask_(parsed, who, g);
  if (res.error) { lineTrace_('→ 登録できない：' + res.error); lineReply_(ev.replyToken, res.error); return; }
  lineTrace_('→ 登録した：ID ' + res.id);
  const whoNote = unknownWho ? '\n※ 送った人の名前が分からないため、振った人は「' + who.name + '」にしました。' + LINE_NAME_HINT : '';
  const off = String(PropertiesService.getScriptProperties().getProperty('LINE_REPLY') || '').toLowerCase() === 'off';
  if (!off) {
    const bits = [];
    if (parsed.to.length) bits.push('担当 ' + parsed.to.join('・'));
    if (parsed.due) bits.push('期限 ' + Utilities.formatDate(lineToDate_(parsed.due), LINE_TZ, 'M/d'));
    lineReply_(ev.replyToken, '登録しました：' + parsed.title + (bits.length ? '（' + bits.join('・') + '）' : '')
      + (names.unknown.length ? '\n※「' + names.unknown.join('」「') + '」はボードの名前と合わないため、その人の画面には出ません' : '') + whoNote);
    lineTrace_('→ 返事を送った');
  } else if (names.unknown.length || whoNote) {
    lineReply_(ev.replyToken, ((names.unknown.length ? '※「' + names.unknown.join('」「') + '」はボードの名前と合わないため、その人の画面には出ません' : '') + whoNote).trim());
  }
}

/* ボットの呼び名（手で打った「@D-BOT」を見分ける）。LINEの表示名と、よくある打ち方 */
function lineBotNames_() {
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = ['D[-ー－‐]?BOT', 'Ｄ[-ー－‐]?ＢＯＴ', 'でぃーぼっと', 'ディーボット'];
  try {
    const c = CacheService.getScriptCache();
    let n = c.get('line_bot_name');
    if (n === null) { const info = lineGet_('/info'); n = info && info.displayName || ''; c.put('line_bot_name', n, 21600); }
    if (n) names.unshift(esc(n));
  } catch (e) { /* 名前が取れなくても、よくある打ち方で見る */ }
  return names;
}

/* 「タスク 発注 担当 鈴木」を「タスク：発注 担当：鈴木」にする（空白1文字を「：」に置きかえるので、文字の位置はずれない） */
function lineLooseColon_(text) {
  const KW = 'リスト(?:済み?|完了|消す|チェック|削除|全部消す)|リマインド(?:取消|取り消し|削除|中止)|リマインド|リスト|タスク|完了|対応中|予定|朝の?まとめ|(?:私の|わたしの)?名前';
  let t = String(text || '').replace(new RegExp('^(\\s*(?:' + KW + '))[ \\t　](?![\\s　]*(?:一覧[\\s　]*$|[：:]))'), '$1：');
  if (/^\s*(タスク|予定|リマインド)\s*[：:]/.test(t)) {
    t = t.replace(/([\s　](?:担当|期限|内容|詳細|場所))[ \t　](?=[^\s　：:])/g, '$1：');
  }
  return t;
}

/* 決まった言葉のどれか。'add' / 'status' / 'list' / 'cal' / 'sum' / '' */
function lineCmdOf_(text) {
  return /^\s*タスク\s*[：:]/.test(text) ? 'add'
    : /^\s*(完了|対応中)\s*[：:]/.test(text) ? 'status'
    : /^\s*タスク\s*一覧\s*$/.test(text) ? 'list'
    : /^\s*(?:私の|わたしの)?名前\s*[：:]/.test(text) ? 'name'
    : typeof lineCalCommand_ === 'function' && lineCalCommand_(text) ? 'cal'
    : typeof lineSumCommand_ === 'function' && lineSumCommand_(text) ? 'sum'
    : typeof lineRemindCommand_ === 'function' && lineRemindCommand_(text) ? 'remind'
    : typeof lineListCommand_ === 'function' && lineListCommand_(text) ? 'lst'
    : typeof lineMorningCommand_ === 'function' && lineMorningCommand_(text) ? 'morning' : '';
}

/* 「@D-BOT」だけで呼ばれたときの使い方 */
function lineHelp_(g) {
  const dm = g && g.dm;
  const t = ['D-BOTの使い方',
    'タスク：〇〇 担当：鈴木 期限：12/20' + (dm ? '（担当なし＝自分）' : ''),
    'タスク一覧',
    '完了：番号 ひとこと報告',
    '対応中：番号'];
  if (typeof lineCalCommand_ === 'function') t.push('予定：12/20 10時 棚卸', '今日の予定／明日の予定／今週の予定／予定一覧');
  if (!dm && typeof lineSumCommand_ === 'function') t.push('要約／今日の要約／昨日の要約／今週の要約');
  if (typeof lineRemindCommand_ === 'function') t.push('リマインド：12/20 9時 棚卸の準備（30分後 も可）', 'リマインド一覧／リマインド取消：番号');
  if (typeof lineListCommand_ === 'function') t.push('リスト：買い物 牛乳、卵', 'リスト：買い物（見る）／リスト一覧／リスト済：買い物 1');
  if (typeof lineMorningCommand_ === 'function') t.push('朝のまとめ（今すぐ見る）' + (dm ? '／朝のまとめ：オン・オフ（毎朝届く）' : ''));
  if (!dm) t.push('', 'グループでは、どれも頭に「@D-BOT」を付けて送ります');
  if (typeof lineAiRoute_ === 'function' && PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY')) {
    t.push('', dm ? 'ふつうの文でも頼めます' : '「@D-BOT」を付ければ、ふつうの文でも頼めます',
      '例）' + (dm ? '' : '@D-BOT ') + '明日9時に発注の締めを教えて');
  }
  return t.join('\n');
}

/* 許可したグループで話した人を、「LINE名簿」に「このグループにいる」と残す（朝のまとめで使う。6時間に1回だけ確かめる） */
function lineSeen_(src) {
  if (!src.userId) return;
  const cache = CacheService.getScriptCache();
  const ck = 'lineseen_' + src.groupId.slice(-10) + src.userId.slice(-10);
  if (cache.get(ck)) return;
  cache.put(ck, '1', 21600);
  if (lineGroupInfo_(src.groupId, false).allowed) linePerson_(src.groupId, src.userId);
}

const LINE_NAME_HINT = '「@D-BOT 名前 佐々木」のように自分の名前を1回送ると、次からその名前で登録します。';

/* 「名前：佐々木」で、送った人が自分のボードの名前を登録する（管理者が名簿に入れなくてよい）。
   ほかの人がもう使っている名前は登録しない */
function lineSetMyName_(src, text) {
  const want = String(text).replace(/^\s*(?:私の|わたしの)?名前\s*[：:]\s*/, '').replace(/さん$/, '').trim();
  if (!src.userId) return 'LINEが送った人を教えてくれないため、登録できません。管理者に「' + LINE_PEOPLE_SHEET + '」シートへ入れてもらってください。';
  if (!want) return '「@D-BOT 名前 佐々木」のように、名前を付けて送ってください。';
  const staff = lineStaff_();
  let name = lineMatchName_(want, staff);
  if (!name) {
    const two = staff.filter(x => lineNorm_(x).indexOf(lineNorm_(want)) === 0);
    return two.length > 1 ? '「' + want + '」に当てはまる人が何人かいます。フルネームで送ってください。'
      : '「' + want + '」はボードの名前に見つかりません。ボードに出ている名前で送ってください。';
  }
  const sh = lineSheet_(LINE_PEOPLE_SHEET, ['LINEのユーザーID', 'LINEの名前', 'ボードの名前', '最初に見た日']);
  let v = sh.getDataRange().getValues();
  const taken = v.slice(1).find(r => String(r[0]) !== src.userId && lineNorm_(r[2] || '') === lineNorm_(name));
  if (taken) return '「' + name + '」は、ほかのLINEのアカウントで登録されています。まちがいなら管理者に「' + LINE_PEOPLE_SHEET + '」シートを直してもらってください。';
  let i = v.findIndex((r, k) => k > 0 && String(r[0]) === src.userId);
  if (i < 0) { linePerson_(src.groupId, src.userId); v = sh.getDataRange().getValues(); i = v.findIndex((r, k) => k > 0 && String(r[0]) === src.userId); }
  if (i < 0) return '登録できませんでした。もう一度送ってください。';
  sh.getRange(i + 1, 3).setValue(name);
  if (lineDmInfo_.cache) delete lineDmInfo_.cache[src.userId];
  lineTrace_('→ 名前を登録：' + name);
  return name + 'さんで登録しました。次からこの名前でタスクを登録します。';
}

/* 1対1のトークで使える人か。「LINE名簿」の「ボードの名前」に、在籍している人の名前が入っている人だけ */
function lineDmInfo_(userId) {
  lineDmInfo_.cache = lineDmInfo_.cache || {};
  if (lineDmInfo_.cache[userId]) return lineDmInfo_.cache[userId];
  let board = '';
  const sh = lineSheet_(LINE_PEOPLE_SHEET, ['LINEのユーザーID', 'LINEの名前', 'ボードの名前', '最初に見た日']);
  const row = sh.getDataRange().getValues().slice(1).find(r => String(r[0]) === userId);
  if (row) board = String(row[2] || '').trim();
  else linePerson_(userId, userId);                                     // 名簿に1行足しておく（管理者が名前を入れられるように）
  const staff = lineStaff_();
  const ok = !!board && staff.some(n => lineNorm_(n) === lineNorm_(board));
  return (lineDmInfo_.cache[userId] = { id: userId, name: (board || 'あなた') + 'さん', allowed: ok, summary: false, dm: true });
}

function lineDmDenied_() {
  return 'このアカウントは、お店のスタッフ専用です。使うには、D-BOTのいるお店のグループで「@D-BOT 名前 佐々木」のように自分の名前を送ってください。';
}

/* ================= 一覧と完了報告 ================= */

/* 自分の未完了タスク（タスク.gs の taskApi で読む） */
function lineMyOpen_(me) {
  if (typeof taskApi !== 'function') throw new Error('タスクの仕組み（タスク.gs）が見つかりません');
  const d = taskApi(me.name, '', 'list', {});
  return { name: d.me.name, list: (d.mine || []).filter(t => t.state !== '完了') };
}

function lineDueText_(t) {
  if (!t.due) return '期限なし';
  const p = String(t.due).split('-');
  const md = p.length === 3 ? (+p[1]) + '/' + (+p[2]) : t.due;
  const today = Utilities.formatDate(new Date(), LINE_TZ, 'yyyy-MM-dd');
  return '期限 ' + md + (t.due < today ? '・期限切れ' : t.due === today ? '・今日まで' : '');
}

/* 「タスク一覧」：自分に振られた、まだ終わっていないタスク */
function lineListCmd_(me) {
  try {
    const r = lineMyOpen_(me);
    if (!r.list.length) return r.name + 'さんの、まだ終わっていないタスクはありません。';
    const shown = r.list.slice(0, 15);
    return r.name + 'さんのタスク（' + r.list.length + '件）\n'
      + shown.map(t => '・' + t.id + ' ' + t.title + '（' + lineDueText_(t) + '・' + t.state + '）').join('\n')
      + (r.list.length > shown.length ? '\n…ほか ' + (r.list.length - shown.length) + '件はボードで見てください' : '')
      + '\n\n終わったら「完了：' + shown[0].id + '」のように番号で送ってください';
  } catch (e) {
    return 'タスクを読めませんでした：' + String(e && e.message || e);
  }
}

/* 「完了：3 報告文」「完了：タイトルの一部」「対応中：3」 */
function lineStatusCmd_(me, text) {
  const m = String(text).match(/^\s*(完了|対応中)\s*[：:]\s*([\s\S]*)$/);
  const state = m[1];
  let rest = m[2].trim();
  try {
    const r = lineMyOpen_(me);
    let target = null, report = '';
    const idm = rest.match(/^[#＃]?([0-9０-９]+)(?:[\s　]+([\s\S]*))?$/);
    if (idm) {
      const id = idm[1].replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
      target = r.list.find(t => String(t.id) === id);
      report = (idm[2] || '').trim();
      if (!target) return '番号 ' + id + ' は、' + r.name + 'さんのまだ終わっていないタスクにありません。\n「タスク一覧」で番号を確かめてください。';
    } else {
      const first = rest.split(/\n/)[0].trim();
      report = rest.split(/\n/).slice(1).join('\n').trim();
      const key = lineNorm_(first);
      if (!key) return '「' + state + '：番号」のように送ってください。番号は「タスク一覧」で分かります。';
      const exact = r.list.filter(t => lineNorm_(t.title) === key);
      const hits = exact.length === 1 ? exact : r.list.filter(t => lineNorm_(t.title).indexOf(key) >= 0);
      if (hits.length !== 1) {
        return (hits.length ? '当てはまるタスクが ' + hits.length + '件あります。番号で送ってください。\n' + hits.slice(0, 10).map(t => '・' + t.id + ' ' + t.title).join('\n')
          : '「' + first + '」に当てはまるタスクが見つかりません。「タスク一覧」で番号を確かめてください。');
      }
      target = hits[0];
    }
    if (state === '対応中' && target.state === '対応中') return '「' + target.title + '」はもう対応中です。';
    taskApi(me.name, '', 'status', { id: target.id, status: state, report: state === '完了' ? report : '' });
    return state === '完了'
      ? '完了にしました：' + target.title + '（' + target.id + '）' + (report ? '\n報告：' + report : '')
      : '対応中にしました：' + target.title + '（' + target.id + '）';
  } catch (e) {
    return state + 'にできませんでした：' + String(e && e.message || e);
  }
}

/* ================= 発言を読む ================= */

/* 文の中の「@D-BOT」（ボット自身へのメンション）を取りのぞく */
function lineStripSelf_(msg) {
  let text = String(msg.text || '');
  let ms = ((msg.mention && msg.mention.mentionees) || []).slice().sort((a, b) => b.index - a.index);
  ms.forEach(m => {
    if (!m.isSelf) return;
    text = text.slice(0, m.index) + text.slice(m.index + m.length);
    ms.forEach(o => { if (!o.isSelf && o.index > m.index) o.index -= m.length; });
  });
  const lead = text.length - text.replace(/^\s+/, '').length;
  const rest = ms.filter(m => !m.isSelf).map(m => Object.assign({}, m, { index: m.index - lead }));
  return { type: 'text', text: text.slice(lead), mention: { mentionees: rest } };
}

/* 何が起きたかを6時間だけ覚えておく（lineDiagnose で見られる） */
function lineTrace_(line) {
  try {
    const c = CacheService.getScriptCache();
    const list = JSON.parse(c.get('line_trace') || '[]');
    list.unshift(Utilities.formatDate(new Date(), LINE_TZ, 'H:mm:ss') + ' ' + line);
    c.put('line_trace', JSON.stringify(list.slice(0, 30)), 21600);
  } catch (e) { /* 記録できなくても本体は止めない */ }
}

/* @メンションを「@ボードの名前」に置きかえる（名前に空白があっても1人として扱うため） */
function lineResolveMentions_(msg, groupId) {
  let text = String(msg.text || '');
  const ms = (msg.mention && msg.mention.mentionees) || [];
  ms.slice().sort((a, b) => b.index - a.index).forEach(m => {
    let rep = '';
    if (!m.isSelf && m.type !== 'all' && m.userId) {
      const p = linePerson_(groupId, m.userId);
      if (p) rep = '@' + p.name.replace(/[\s　]+/g, '');
    }
    if (m.isSelf) rep = '';
    if (rep || m.isSelf) text = text.slice(0, m.index) + rep + text.slice(m.index + m.length);
  });
  return text;
}

/* 「タスク：〜」を {title, body, to[], due, dueText} に分ける */
function lineParseTask_(raw) {
  const text = String(raw).replace(/\r/g, '');
  const m = text.match(/^\s*タスク\s*[：:]\s*([\s\S]*)$/);
  if (!m) return { error: '「タスク：」で始めてください。' };
  const LBL = '(?:担当|期限|内容|詳細)\\s*[：:]';
  let to = [], due = '', dueText = '';
  const bodyLines = [];
  let inBody = false;
  const lines = m[1].split('\n');
  const rest = [];
  lines.forEach((line, i) => {
    if (inBody) { bodyLines.push(line); return; }
    let l = line;
    const bm = l.match(/(?:^|[\s　])(?:内容|詳細)\s*[：:]\s*(.*)$/);
    if (bm) { bodyLines.push(bm[1]); l = l.slice(0, bm.index); inBody = true; }
    l = l.replace(new RegExp('(?:^|[\\s　])担当\\s*[：:]\\s*(.*?)(?=[\\s　]*' + LBL + '|$)', 'g'), (_, v) => {
      v.split(/[、,，・\s　]+/).map(s => s.replace(/^[@＠]/, '').replace(/(さん|くん|ちゃん|様)$/, '').trim())
        .filter(Boolean).forEach(n => { if (to.indexOf(n) < 0) to.push(n); });
      return ' ';
    });
    l = l.replace(new RegExp('(?:^|[\\s　])期限\\s*[：:]\\s*(.*?)(?=[\\s　]*' + LBL + '|$)', 'g'), (_, v) => {
      dueText = v.trim(); return ' ';
    });
    rest.push(l.trim());
  });
  let title = rest.shift() || '';
  const extra = rest.filter(Boolean);
  let body = extra.concat(bodyLines).join('\n').trim();
  if (!title) {
    const bl = body.split('\n');
    title = (bl.shift() || '').trim();
    body = bl.join('\n').trim();
  }
  if (!title) return { error: 'タスクの中身がありません。\n例）タスク：〇〇をする 担当：鈴木 期限：12/20' };
  if (dueText) {
    due = lineParseDue_(dueText);
    if (!due) body = (body ? body + '\n' : '') + '期限：' + dueText;   // 読めない期限は内容に残す
  }
  return { title: title.slice(0, 100), body, to, due, dueText };
}

/* 期限を yyyy-MM-dd にする。読めなければ '' */
function lineParseDue_(s, now) {
  now = now || new Date();
  s = String(s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[（(][^）)]*[）)]/g, '').replace(/まで(に)?$/, '').trim();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fmt = d => Utilities.formatDate(d, LINE_TZ, 'yyyy-MM-dd');
  const add = n => { const d = new Date(today); d.setDate(d.getDate() + n); return fmt(d); };
  if (/^(今日|本日)/.test(s)) return add(0);
  if (/^明日/.test(s)) return add(1);
  if (/^(明後日|あさって)/.test(s)) return add(2);
  let m = s.match(/^(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})日?/);
  if (m) return lineValidDate_(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/月.](\d{1,2})日?/);
  if (m) {
    let y = today.getFullYear();
    const d = new Date(y, +m[1] - 1, +m[2]);
    if (d < new Date(today.getTime() - 60 * 864e5)) y++;          // 2か月以上前の日付なら来年のこと
    return lineValidDate_(y, +m[1], +m[2]);
  }
  return '';
}

function lineValidDate_(y, mo, d) {
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
  return Utilities.formatDate(dt, LINE_TZ, 'yyyy-MM-dd');
}

function lineToDate_(ymd) { const p = ymd.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }

/* ================= シートに書く ================= */

function lineSS_() {
  const id = typeof TASK_SHEET_ID !== 'undefined' ? TASK_SHEET_ID : PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

/* 見出しから列の位置を探す（1始まり） */
function lineTaskColumns_(sh) {
  const head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0]
    .map(h => String(h).replace(/[\s　]/g, ''));
  const used = {}, col = {};
  const keys = ['line'].concat(Object.keys(LINE_TASK_COLS).filter(k => k !== 'line'));
  [true, false].forEach(exact => keys.forEach(k => {
    if (col[k]) return;
    for (let i = 0; i < head.length; i++) {
      if (used[i] || !head[i]) continue;
      const hit = LINE_TASK_COLS[k].some(a => exact ? head[i] === a : head[i].indexOf(a) === 0);
      if (hit) { col[k] = i + 1; used[i] = true; return; }
    }
  }));
  return { head, col, width: head.length };
}

function lineAddTask_(p, who, g) {
  const ss = lineSS_();
  const sh = ss.getSheetByName(LINE_TASK_SHEET);
  if (!sh) return { error: '「' + LINE_TASK_SHEET + '」シートが見つからず、登録できませんでした。' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const { col, width } = lineTaskColumns_(sh);
    if (!col.title || !col.state) return { error: '「タスク」シートの見出し（タイトル・状態）が見つからず、登録できませんでした。' };
    const last = sh.getLastRow();
    const ids = (col.id && last > 1) ? sh.getRange(2, col.id, last - 1, 1).getValues().map(r => String(r[0])) : [];
    const nextId = lineNextId_(ids);
    const now = new Date();
    const where = g.name || g.id;
    let body = p.body;
    if (!col.line) body = (body ? body + '\n' : '') + '［LINE：' + where + '］';
    const tos = p.to.length ? p.to : [''];
    const firstId = nextId(0);
    const rows = tos.map((to, i) => {
      const r = new Array(width).fill('');
      const set = (k, v) => { if (col[k]) r[col[k] - 1] = v; };
      set('id', nextId(i));
      set('group', firstId);
      set('from', lineSafe_(who.name));
      set('to', lineSafe_(to));
      set('title', lineSafe_(p.title));
      set('body', lineSafe_(body));
      set('due', p.due);
      set('state', '未着手');
      set('created', now);
      set('updated', now);
      set('canceled', false);
      set('line', where);
      return r;
    });
    if (col.due) sh.getRange(last + 1, col.due, rows.length, 1).setNumberFormat('@');   // 期限は今と同じく文字で入れる
    sh.getRange(last + 1, 1, rows.length, width).setValues(rows);
    return { ok: true, id: firstId };
  } finally {
    lock.releaseLock();
  }
}

/* 今のIDの形（数字だけ／T0012 など）に合わせて次のIDを作る */
function lineNextId_(ids) {
  let max = 0, prefix = '', pad = 0;
  ids.forEach(s => {
    const m = String(s).match(/^(.*?)(\d+)$/);
    if (m && +m[2] >= max) { max = +m[2]; prefix = m[1]; pad = m[2].length; }
  });
  return i => {
    const n = String(max + 1 + i);
    return prefix + (n.length < pad ? '0'.repeat(pad - n.length) + n : n);
  };
}

/* ================= グループと名簿 ================= */

function lineSheet_(name, head) {
  const ss = lineSS_();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); sh.setFrozenRows(1); }
  return sh;
}

/* グループを「LINEグループ」シートで探す。なければ足す（使う は空＝まだ許可しない） */
function lineGroupInfo_(groupId, addIfMissing) {
  const sh = lineSheet_(LINE_GROUP_SHEET, ['グループID', 'グループ名', '使う', '追加した日', 'メモ']);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === groupId) {
      const yes = x => /^(○|◯|〇|はい|true|TRUE|使う)$/.test(String(x == null ? '' : x).trim());
      return { id: groupId, name: String(v[i][1] || ''), allowed: yes(v[i][2]), summary: yes(v[i][5]), morning: yes(v[i][6]) };
    }
  }
  if (!addIfMissing) return { id: groupId, name: '', allowed: false };
  let name = '';
  const s = lineGet_('/group/' + groupId + '/summary');
  if (s && s.groupName) name = s.groupName;
  sh.appendRow([groupId, name, '', Utilities.formatDate(new Date(), LINE_TZ, 'yyyy-MM-dd HH:mm'), '']);
  return { id: groupId, name, allowed: false };
}

function lineMarkLeft_(groupId) {
  const sh = lineSheet_(LINE_GROUP_SHEET, ['グループID', 'グループ名', '使う', '追加した日', 'メモ']);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === groupId) {
      sh.getRange(i + 1, 5).setValue('ボットが退出（' + Utilities.formatDate(new Date(), LINE_TZ, 'M/d') + '）');
      return;
    }
  }
}

/* 発言者の名前。「LINE名簿」の「ボードの名前」があればそれ、なければLINEの名前。
   LINEが名前を教えてくれない人も、IDで「LINE名簿」に1行足しておき、ボードの名前を入れてもらう。
   分からなければ null */
function linePerson_(groupId, userId) {
  if (!userId) return null;
  const inGroup = groupId && groupId !== userId;
  const prof = (inGroup && lineGet_('/group/' + groupId + '/member/' + userId + '/profile')) || lineGet_('/profile/' + userId);
  const lineName = prof && prof.displayName ? prof.displayName : '';
  const sh = lineSheet_(LINE_PEOPLE_SHEET, ['LINEのユーザーID', 'LINEの名前', 'ボードの名前', '最初に見た日']);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === userId) {
      if (lineName && String(v[i][1]) !== lineName) sh.getRange(i + 1, 2).setValue(lineName);
      if (inGroup && String(v[i][4] || '').indexOf(groupId) < 0) {          // どのグループにいるか（朝のまとめで使う）
        if (String(sh.getRange(1, 5).getValue()) === '') sh.getRange(1, 5).setValue('グループ');
        sh.getRange(i + 1, 5).setValue((v[i][4] ? v[i][4] + ',' : '') + groupId);
      }
      const name = String(v[i][2] || '').trim() || lineMatchName_(lineName || String(v[i][1]), lineStaff_()) || lineName;
      return name ? { id: userId, name } : null;
    }
  }
  if (inGroup && String(sh.getRange(1, 5).getValue()) === '') sh.getRange(1, 5).setValue('グループ');
  sh.appendRow([userId, lineName || '（LINEが名前を教えてくれない）', '', Utilities.formatDate(new Date(), LINE_TZ, 'yyyy-MM-dd HH:mm'), inGroup ? groupId : '']);
  const name = lineMatchName_(lineName, lineStaff_()) || lineName;
  return name ? { id: userId, name } : null;
}

/* ================= ボードの名前に合わせる ================= */

/* 「従業員」シートの名前の一覧 */
function lineStaff_() {
  if (lineStaff_.cache) return lineStaff_.cache;
  if (typeof taskPeople_ === 'function') return (lineStaff_.cache = taskPeople_().map(p => p.name));   // 在籍している人だけ
  const sh = lineSS_().getSheetByName('従業員');
  if (!sh || sh.getLastRow() < 2) return (lineStaff_.cache = []);
  const v = sh.getDataRange().getValues();
  const head = v[0].map(h => lineNorm_(h));
  let c = head.findIndex(h => ['名前', '氏名', 'スタッフ名', '名'].indexOf(h) >= 0);
  if (c < 0) c = head.findIndex(h => /名前|氏名/.test(h));
  const out = [];
  if (c >= 0) for (let i = 1; i < v.length; i++) {
    const n = String(v[i][c]).trim();
    if (n && out.indexOf(n) < 0) out.push(n);
  }
  return (lineStaff_.cache = out);
}

/* = や + で始まる文字が数式にならないようにする（タスク.gs と同じ） */
function lineSafe_(s) { s = String(s || ''); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function lineNorm_(s) { return String(s).replace(/[\s　]/g, '').replace(/髙/g, '高').replace(/﨑/g, '崎').replace(/[邊邉]/g, '辺'); }

/* 書かれた名前をボードの名前にする。空白のちがいは気にしない。
   苗字だけでも、当てはまる人が1人ならその人。2人以上や0人なら '' */
function lineMatchName_(s, staff) {
  const n = lineNorm_(s);
  if (!n) return '';
  const ex = staff.filter(x => lineNorm_(x) === n);
  if (ex.length) return ex[0];
  const pre = staff.filter(x => lineNorm_(x).indexOf(n) === 0);
  return pre.length === 1 ? pre[0] : '';
}

/* 担当の名前の並びをボードの名前にする（「佐々木 秀真」のように空白で分かれたフルネームもまとめる） */
function lineResolveNames_(tokens, staff) {
  const names = [], unknown = [];
  const push = n => { if (names.indexOf(n) < 0) names.push(n); };
  for (let i = 0; i < tokens.length; i++) {
    if (i + 1 < tokens.length) {
      const both = tokens[i] + tokens[i + 1];
      const j = lineMatchName_(both, staff);
      if (j && lineNorm_(j) === lineNorm_(both)) { push(j); i++; continue; }
    }
    const m = lineMatchName_(tokens[i], staff);
    if (m) push(m); else { push(tokens[i]); unknown.push(tokens[i]); }
  }
  return { names, unknown };
}

/* ================= LINEとのやり取り ================= */

function lineToken_() {
  const t = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  if (!t) throw new Error('LINE_CHANNEL_ACCESS_TOKEN が入っていません');
  return t;
}

function lineGet_(path) {
  const res = UrlFetchApp.fetch(LINE_API + path, {
    headers: { Authorization: 'Bearer ' + lineToken_() }, muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    lineTrace_('LINEへの問い合わせ失敗：' + path.replace(/[UC][0-9a-f]{32}/g, '…') + ' → ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 120));
    return null;
  }
  return JSON.parse(res.getContentText());
}

/* 返信（応答メッセージ）。月の無料通数には数えられない */
function lineReply_(replyToken, text) {
  if (!replyToken) return;
  UrlFetchApp.fetch(LINE_API + '/message/reply', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + lineToken_() },
    payload: JSON.stringify({ replyToken, messages: [{ type: 'text', text: String(text).slice(0, 4000) }] }),
  });
}

/* ================= 準備・確認用（エディタから手で実行する） ================= */

/* 合言葉を作ってスクリプト プロパティに入れ、Webhook URL の後ろに付ける部分を表示する */
function lineMakeKey() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('LINE_WEBHOOK_KEY');
  if (!key) { key = Utilities.getUuid().replace(/-/g, ''); props.setProperty('LINE_WEBHOOK_KEY', key); }
  console.log('Webhook URL は、今のウェブアプリのURL（…/exec）の後ろに次を付けたもの：\n?line=1&key=' + key);
}

/* 読むだけ：「タスク」シートの見出しがどの列に当たるかを表示する（何も書き換えない） */
function lineCheckColumns() {
  const sh = lineSS_().getSheetByName(LINE_TASK_SHEET);
  if (!sh) { console.log('「' + LINE_TASK_SHEET + '」シートがありません'); return; }
  const { head, col } = lineTaskColumns_(sh);
  console.log('見出し：' + head.join(' | '));
  Object.keys(LINE_TASK_COLS).forEach(k => console.log(LINE_TASK_COLS[k][0] + ' → ' + (col[k] ? head[col[k] - 1] + '（' + col[k] + '列目）' : '見つからない')));
  const last = sh.getLastRow();
  if (col.id && last > 1) {
    const ids = sh.getRange(2, col.id, last - 1, 1).getValues().map(r => String(r[0]));
    console.log('次に付くID：' + lineNextId_(ids)(0));
  }
}

/* 読むだけ：名前の合わせ方を試す（何も書き換えない） */
function lineTestNames() {
  const staff = lineStaff_();
  console.log('「従業員」シートの名前：' + staff.length + '人');
  if (!staff.length) { console.log('名前の列が見つかりません'); return; }
  const full = staff[0];
  const parts = full.split(/[\s　]+/);
  [parts[0], lineNorm_(full), parts.join(' ')].forEach(t => {
    const r = lineResolveNames_(t.split(/[、,，・\s　]+/).filter(Boolean), staff);
    console.log('「' + t + '」→ ' + (r.unknown.length ? '合わない（同じ苗字の人がいる、など）' : r.names.join('・')));
  });
}

/* 読むだけ：書き方の例がどう読まれるかを表示する（何も書き換えない） */
function lineTestParse() {
  [
    'タスク：トイレの紙を補充 担当：鈴木 期限：12/20',
    'タスク:年末の棚卸し準備\n担当：@鈴木 @佐藤さん\n期限：明日\n内容：各店の棚卸し日を決めて報告',
    'タスク：POP貼りかえ 期限：来週中',
    'タスク：',
    'おつかれさまです',
  ].forEach(t => console.log(JSON.stringify(t) + '\n→ ' + JSON.stringify(/^\s*タスク\s*[：:]/.test(t) ? lineParseTask_(t) : '（拾わない）')));
}

/* トークンが使えるか確かめる（読むだけ） */
function lineCheckToken() {
  const info = lineGet_('/info');
  console.log(info ? 'トークンOK：' + info.displayName : 'トークンが使えません。入れ直してください');
}

/* 読むだけ：返事が来ないときの原因を調べる（何も書き換えない） */
function lineDiagnose() {
  const ss = lineSS_();
  console.log('スプレッドシート：' + ss.getName());
  const gs = ss.getSheetByName(LINE_GROUP_SHEET);
  if (!gs) { console.log('「' + LINE_GROUP_SHEET + '」シートがありません'); return; }
  const v = gs.getDataRange().getValues();
  console.log('見出し：' + v[0].join(' | '));
  for (let i = 1; i < v.length; i++) {
    const id = String(v[i][0]), use = v[i][2];
    const codes = String(use).split('').map(c => 'U+' + c.charCodeAt(0).toString(16).toUpperCase()).join(' ');
    const g = lineGroupInfo_(id, false);
    const s = lineGet_('/group/' + id + '/summary');
    console.log((i + 1) + '行目：' + (v[i][1] || '(名前なし)') + '\n  使う＝「' + use + '」（' + typeof use + ' ' + codes + '）→ ' + (g.allowed ? '使える' : '使えない')
      + '\n  LINEへの問い合わせ：' + (s ? 'OK（' + s.groupName + '）' : '失敗'));
    if (s) {
      const ids = lineGet_('/group/' + id + '/members/count');
      console.log('  メンバー数：' + (ids ? ids.count : '取れない'));
    }
  }
  const t = 'タスク：テスト　担当：髙井　期限：明日';
  const p = lineParseTask_(t);
  console.log('書き方の読み取り：' + JSON.stringify(p));
  if (!p.error) console.log('名前合わせ：' + JSON.stringify(lineResolveNames_(p.to, lineStaff_())));
  const ps = ss.getSheetByName(LINE_PEOPLE_SHEET);
  console.log('「' + LINE_PEOPLE_SHEET + '」：' + (ps ? Math.max(ps.getLastRow() - 1, 0) + '人' : 'まだない（発言者の確認まで進んでいない）'));
  const tr = JSON.parse(CacheService.getScriptCache().get('line_trace') || '[]');
  console.log('最近LINEから届いたもの（新しい順）：\n' + (tr.length ? tr.join('\n') : '（記録なし）'));
}

/* 合言葉を新しくする（漏れたかもしれないとき）。実行後、LINE Developers の Webhook URL も入れ替える */
function lineNewKey() {
  const key = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('LINE_WEBHOOK_KEY', key);
  console.log('新しい合言葉にしました。Webhook URL の後ろを次に入れ替えてください：\n?line=1&key=' + key);
}
