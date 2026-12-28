/*
 * 連絡ボード 手が空いたときの仕事の「手順」へのリンク
 *
 * 項目は「日常タスク」シートに、分類「手が空いたら」で店ごとに登録する。「やること」の3つ目の切り替えにチェックリストで出る（daily.js）。
 * ここには、業務名（内容の1行目）→ 手順のシートの番号(gid) の対応だけを持つ。
 * 画面で出し分けているだけなので、見られて困ることはここに書かない。
 */
(function () {
  const VIEWERS = ['社員', '準社員', '店長', 'SV'];
  const CHECKERS = ['社員', '準社員'];
  const BOOK = 'https://docs.google.com/spreadsheets/d/1-Ee4aCZNDSIIwbGournpSOwAPR_VX9BQZnxZHQ4ntog/edit#gid=';
  // [見出し, [[業務名, シートの番号(gid)]]]
  const GROUPS = [
    ['外部営業・集客', [['保育園・学校への営業', 2], ['企業営業(福利厚生の提案)', 3], ['チラシ配り・ポスティング', 4]]],
    ['Web・SNS・発信', [['HP NEWS・GoogleMap・Instagram投稿', 5], ['Instagram動画編集', 6], ['デザイン作成', 7], ['公式LINEの運用', 8], ['メール送信(個別・メルマガ)', 9]]],
    ['お客様フォロー・連絡', [['体験会の後追い連絡', 10], ['SD購入者で来ていない人への電話', 11], ['各種フォームの返信', 12]]],
    ['スクール・レッスン', [['大人レッスン', 13], ['スクール課題の作成', 14], ['スクール生カルテの作成', 15], ['雑務(スクール・ビギナー関連)', 16]]],
    ['課題・ホールド・施設', [['ウィークリー課題の作成', 17], ['追加セット', 18], ['ビス・ホールドの仕分け', 19], ['施設メンテナンス', 20]]],
    ['イベント・コミュニティ', [['イベント関連', 21], ['セッション', 22]]],
    ['スタッフ育成・仕組みづくり', [['1on1', 23], ['マニュアルの作成・整理・共有', 24]]],
  ];
  const BY_NAME = new Map(GROUPS.flatMap(([group, items]) => items.map(([name, gid]) => [name, { group, url: BOOK + gid }])));

  /** この一覧を見る人か */
  window.canSpare = () => !!(myInfo && VIEWERS.indexOf(myInfo.role) >= 0);
  /** チェックできる人か（店長・SVは見るだけ） */
  window.canCheckSpare = () => !!(myInfo && CHECKERS.indexOf(myInfo.role) >= 0);
  /** 業務名から、見出しと手順のリンク。店が独自に足した項目はリンクなし */
  window.spareInfo = name => BY_NAME.get(name) || { group: 'その他', url: '' };
})();
