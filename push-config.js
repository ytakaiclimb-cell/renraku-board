/*
 * 通知（Firebase Cloud Messaging）の設定。
 * Firebaseの画面で出てくる値を入れると、ボードに「通知をオンにする」が出るようになる。
 * ここに入れる値は公開されても問題ないもの（秘密の鍵はApps Scriptの方に入れる）。
 */
self.PUSH_CONFIG = {
  // Firebase → プロジェクトの設定 → マイアプリ（ウェブ）の firebaseConfig をそのまま
  firebase: null,
  // Firebase → プロジェクトの設定 → Cloud Messaging → ウェブプッシュ証明書 の「鍵ペア」
  vapidKey: '',
};
