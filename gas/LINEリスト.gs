/*
 * 連絡ボード LINEリスト（サーバー側・Apps Script）
 *
 * グループごとに、名前つきの箇条書きリスト（買い物・持ち物・確認すること など）を作る。
 *   リスト：買い物 牛乳、卵、洗剤      … 「買い物」リストに3つ足す
 *   リスト：買い物                      … 「買い物」リストを見る
 *   リスト一覧                          … このグループのリストの名前を見る
 *   リスト済：買い物 1、3               … 1番と3番を消す（番号の代わりに名前でもよい）
 *   リスト削除：買い物                  … 「買い物」リストを丸ごと消す
 * LINE取込.gs と一緒に使う。返事だけなので、LINEの無料通数は使わない。
 *
 * ■ 入れ方
 *   1. このファイルを、連絡ボードの Apps Script に新しいファイルとして貼る（名前：LINEリスト）
 *   2. デプロイを管理 → 鉛筆 → 新バージョン（「LINEリスト」シートは最初に使ったとき自動でできる）
 */

const LINE_LIST_SHEET = 'LINEリスト';
const LINE_LIST_HEAD = ['グループID', 'リスト名', '項目', '追加した人', '追加した日時'];

function lineListCommand_(text) {
  if (/^\s*リスト\s*一覧\s*$/.test(text)) return 'names';
  if (/^\s*リスト\s*(済|済み|完了|消す|チェック)\s*[：:]/.test(text)) return 'done';
  if (/^\s*リスト\s*(削除|全部消す)\s*[：:]/.test(text)) return 'drop';
  if (/^\s*リスト\s*[：:]/.test(text)) return 'add';
  return '';
}

function lineListName_(s) { return String(s || '').trim().replace(/リスト$/, '').trim(); }
function lineListItems_(s) { return String(s || '').split(/[、,，\n]+/).map(x => x.replace(/^[・\-\s　]+/, '').trim()).filter(Boolean); }

/* LINE取込.gs から呼ばれる（グループの許可は確認済み） */
function lineListHandle_(ev, msg, src, g) {
  const kind = lineListCommand_(msg.text);
  const sh = lineSheet_(LINE_LIST_SHEET, LINE_LIST_HEAD);
  const text = String(msg.text).replace(/\r/g, '');
  const after = (text.match(/^[^：:]*[：:]\s*([\s\S]*)$/) || [])[1] || '';
  const sp = after.match(/^(\S+?)(?:[\s　]+([\s\S]*))?$/) || [];
  const name = lineListName_(sp[1]), rest = (sp[2] || '').trim();
  let out;
  if (kind === 'names') out = lineListNames_(sh, g);
  else if (!name) out = 'リストの名前を書いてください。\n例）リスト：買い物 牛乳、卵\n例）リスト：買い物';
  else if (kind === 'drop') out = lineListDrop_(sh, g, name);
  else if (kind === 'done') out = rest ? lineListDone_(sh, g, name, rest) : '消す番号か項目を書いてください。\n例）リスト済：' + name + ' 1、3';
  else if (rest) {
    const who = linePerson_(src.groupId, src.userId);
    const items = lineListItems_(rest).slice(0, 50);
    const now = new Date();
    items.forEach(it => sh.appendRow([src.groupId, name, lineSafe_(it.slice(0, 200)), who ? who.name : '', now]));
    out = '「' + name + '」に ' + items.length + '件足しました。\n\n' + lineListShow_(sh, g, name);
  } else out = lineListShow_(sh, g, name);
  lineTrace_('→ リスト（' + kind + '）に返事');
  lineReply_(ev.replyToken, out);
}

function lineListRows_(sh, g, name) {
  const v = sh.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === g.id && (name == null || lineNorm_(v[i][1]) === lineNorm_(name))) rows.push({ row: i + 1, name: String(v[i][1]), item: String(v[i][2]).replace(/^'/, '') });
  }
  return rows;
}

function lineListShow_(sh, g, name) {
  const rows = lineListRows_(sh, g, name);
  if (!rows.length) return '「' + name + '」リストは空です。\n足すとき：リスト：' + name + ' 項目1、項目2';
  return '「' + name + '」リスト（' + rows.length + '件）\n' + rows.map((r, i) => (i + 1) + '. ' + r.item).join('\n')
    + '\n\n消すとき：リスト済：' + name + ' 番号';
}

function lineListNames_(sh, g) {
  const cnt = {};
  lineListRows_(sh, g, null).forEach(r => { cnt[r.name] = (cnt[r.name] || 0) + 1; });
  const names = Object.keys(cnt);
  if (!names.length) return 'リストはまだありません。\n作るとき：リスト：買い物 牛乳、卵';
  return 'このグループのリスト\n' + names.map(n => '・' + n + '（' + cnt[n] + '件）').join('\n') + '\n\n見るとき：リスト：名前';
}

/* 番号（1、3）か、項目の名前で消す */
function lineListDone_(sh, g, name, rest) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rows = lineListRows_(sh, g, name);
    if (!rows.length) return '「' + name + '」リストは空です。';
    const picked = {}, miss = [];
    lineListItems_(rest.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s　]+/g, '、')).forEach(t => {
      const n = /^#?\d+$/.test(t) ? +t.replace('#', '') : 0;
      const hit = n ? rows[n - 1] : rows.find(r => lineNorm_(r.item) === lineNorm_(t)) || rows.find(r => lineNorm_(r.item).indexOf(lineNorm_(t)) >= 0);
      if (hit) picked[hit.row] = hit; else miss.push(t);
    });
    const del = Object.keys(picked).map(Number).sort((a, b) => b - a);
    del.forEach(r => sh.deleteRow(r));
    return (del.length ? '消しました：' + del.map(r => picked[r].item).reverse().join('、') : '消すものが見つかりませんでした')
      + (miss.length ? '\n※「' + miss.join('」「') + '」は見つかりません' : '') + '\n\n' + lineListShow_(sh, g, name);
  } finally { lock.releaseLock(); }
}

function lineListDrop_(sh, g, name) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rows = lineListRows_(sh, g, name);
    if (!rows.length) return '「' + name + '」リストはありません。';
    rows.map(r => r.row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
    return '「' + name + '」リストを消しました（' + rows.length + '件）。';
  } finally { lock.releaseLock(); }
}
