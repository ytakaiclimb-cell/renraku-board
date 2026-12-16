/*
 * 連絡ボード ログイン記録（tok_〜）の掃除
 *
 * まず tokSurvey を実行して中身の形を調べる（読むだけ・何も消さない）。
 */

/* 読むだけ：スクリプト プロパティの数と、tok_ の中身の形を調べる（値は出さない） */
function tokSurvey() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const keys = Object.keys(all);
  let bytes = 0;
  const byPrefix = {};
  keys.forEach(k => {
    bytes += k.length + String(all[k]).length;
    const m = k.match(/^([A-Za-z]+_)/);
    const p = m ? m[1] : '(その他)';
    byPrefix[p] = (byPrefix[p] || 0) + 1;
  });
  console.log('プロパティ：' + keys.length + '個、およそ ' + Math.round(bytes / 1024) + 'KB（上限 500KB）');
  console.log('種類ごとの数：' + Object.keys(byPrefix).map(p => p + ' ' + byPrefix[p] + '個').join('、'));

  const staff = typeof taskPeople_ === 'function' ? taskPeople_().map(p => String(p.name).replace(/[\s　]/g, '')) : null;
  const toks = keys.filter(k => k.indexOf('tok_') === 0);
  const fieldCount = {}, fieldType = {};
  let notJson = 0, noStaff = 0, hMatch = 0, hDiff = 0, hNoPin = 0;
  const perName = {};
  const times = [];
  toks.forEach(k => {
    let o;
    try { o = JSON.parse(all[k]); } catch (e) { notJson++; return; }
    if (!o || typeof o !== 'object') { notJson++; return; }
    Object.keys(o).forEach(f => {
      fieldCount[f] = (fieldCount[f] || 0) + 1;
      const v = o[f];
      const t = typeof v === 'number' ? (v > 1e12 && v < 2e12 ? '日時(数字)' : '数字')
        : typeof v === 'string' ? (/^\d{4}-\d{2}-\d{2}/.test(v) || !isNaN(Date.parse(v)) && /\d{4}/.test(v) ? '日時(文字)' : '文字' + v.length + '字')
        : typeof v;
      fieldType[f] = fieldType[f] || {};
      fieldType[f][t] = (fieldType[f][t] || 0) + 1;
      if (t.indexOf('日時') === 0) times.push(typeof v === 'number' ? v : Date.parse(v));
    });
    const name = String(o.n || '');
    const nn = name.replace(/[\s　]/g, '');
    perName[nn] = (perName[nn] || 0) + 1;
    if (staff && staff.indexOf(nn) < 0) noStaff++;
    const pinh = all['pinh_' + name];
    if (pinh === undefined) hNoPin++;
    else if (Object.keys(o).some(f => f !== 'n' && String(o[f]) && String(pinh).indexOf(String(o[f])) >= 0)) hMatch++;
    else hDiff++;
  });
  console.log('tok_：' + toks.length + '個（JSONでないもの ' + notJson + '個）');
  console.log('中身の項目：\n' + Object.keys(fieldCount).map(f => '  ' + f + '：' + fieldCount[f] + '個 ' + JSON.stringify(fieldType[f])).join('\n'));
  if (times.length) {
    times.sort((a, b) => a - b);
    const fmt = t => Utilities.formatDate(new Date(t), 'Asia/Tokyo', 'yyyy-MM-dd');
    console.log('日時らしい項目の範囲：' + fmt(times[0]) + ' 〜 ' + fmt(times[times.length - 1]));
  }
  console.log('今の暗証番号の目印（pinh_）と：合う ' + hMatch + '個 / 合わない ' + hDiff + '個 / その人の pinh_ がない ' + hNoPin + '個');
  if (staff) console.log('今の従業員にいない名前の tok_：' + noStaff + '個');
  const many = Object.keys(perName).filter(n => perName[n] >= 3).map(n => n.slice(0, 1) + '…さん ' + perName[n] + '個');
  console.log('1人で3個以上：' + (many.length ? many.join('、') : 'なし'));
}

/* ================= 掃除 ================= */

const TOK_KEEP_PER_PERSON = 3;   // 1人あたり残す入場券の数（新しい順）。スマホを3台以上使う人がいれば増やす
const TOK_MAX_DAYS = 0;          // 発行から何日たった入場券を消すか。0 なら日数では消さない

/* 消す候補を選ぶ（消さない） */
function tokPlan_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  let staff = null;
  try { staff = typeof taskPeople_ === 'function' ? taskPeople_().map(p => String(p.name).replace(/[\s　]/g, '')) : null; } catch (e) { staff = null; }
  if (staff && !staff.length) staff = null;                       // 従業員が読めないときは「辞めた人」で消さない
  const now = Date.now();
  const del = {}, why = { '暗証番号を変える前の古いもの': 0, '辞めた人のもの': 0, '日数が古いもの': 0, '1人の数が多い分（古い順）': 0 };
  const keep = {};
  let withPin = 0;
  Object.keys(all).filter(k => k.indexOf('tok_') === 0).forEach(k => {
    let o; try { o = JSON.parse(all[k]); } catch (e) { return; }  // 形が分からないものは触らない
    if (!o || typeof o !== 'object') return;
    const name = String(o.n || ''), nn = name.replace(/[\s　]/g, '');
    const pinh = all['pinh_' + name];
    const h = String(o.h || '');
    if (pinh !== undefined) withPin++;
    if (pinh !== undefined && h && String(pinh).indexOf(h) < 0) { del[k] = 1; why['暗証番号を変える前の古いもの']++; return; }
    if (staff && staff.indexOf(nn) < 0) { del[k] = 1; why['辞めた人のもの']++; return; }
    if (TOK_MAX_DAYS > 0 && typeof o.t === 'number' && now - o.t > TOK_MAX_DAYS * 864e5) { del[k] = 1; why['日数が古いもの']++; return; }
    (keep[nn] = keep[nn] || []).push({ k, t: Number(o.t) || 0 });
  });
  Object.keys(keep).forEach(nn => {
    keep[nn].sort((a, b) => b.t - a.t).slice(TOK_KEEP_PER_PERSON).forEach(x => { del[x.k] = 1; why['1人の数が多い分（古い順）']++; });
  });
  const total = Object.keys(all).filter(k => k.indexOf('tok_') === 0).length;
  return { keys: Object.keys(del), why, total, withPin, props: Object.keys(all).length };
}

/* 読むだけ：何をいくつ消すかを見る（何も消さない） */
function tokCleanPreview() {
  const p = tokPlan_();
  console.log('入場券 ' + p.total + '個のうち、消す候補 ' + p.keys.length + '個（残り ' + (p.total - p.keys.length) + '個）');
  Object.keys(p.why).forEach(w => console.log('  ' + w + '：' + p.why[w] + '個'));
  console.log('掃除のあとのプロパティの数：' + (p.props - p.keys.length) + '個（50個以下なら画面から追加できる）');
}

/* 消す。消しすぎ防止：「暗証番号を変える前」と判断したものが、暗証番号を持つ人の入場券の半分を超えるときは
   （暗証番号の仕組みが変わった、などで見分け方が合わなくなったおそれがあるので）何も消さない */
function tokCleanup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const p = tokPlan_();
    if (p.why['暗証番号を変える前の古いもの'] > Math.ceil(p.withPin / 2)) {
      console.log('「暗証番号を変える前」と見えるものが多すぎるため（' + p.why['暗証番号を変える前の古いもの'] + ' / ' + p.withPin + '個）、何も消しませんでした。tokCleanPreview で中身を確かめてください。');
      return;
    }
    const props = PropertiesService.getScriptProperties();
    p.keys.forEach(k => props.deleteProperty(k));
    console.log('入場券を ' + p.keys.length + '個消しました（残り ' + (p.total - p.keys.length) + '個）');
    Object.keys(p.why).forEach(w => p.why[w] && console.log('  ' + w + '：' + p.why[w] + '個'));
  } finally {
    lock.releaseLock();
  }
}

/* 毎日 朝4時台に tokCleanup を動かす設定を入れる（2回押しても1つだけ） */
function tokInstallDaily() {
  tokRemoveDaily();
  ScriptApp.newTrigger('tokCleanup').timeBased().everyDays(1).atHour(4).inTimezone('Asia/Tokyo').create();
  console.log('毎日 朝4時台に入場券の掃除をする設定を入れました');
}

/* 毎日の掃除をやめる */
function tokRemoveDaily() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'tokCleanup').forEach(t => ScriptApp.deleteTrigger(t));
}
