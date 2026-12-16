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
