/*
 * 通知（Firebase Cloud Messaging）の設定。
 * Firebaseの画面で出てくる値を入れると、ボードに「通知をオンにする」が出るようになる。
 * ここに入れる値は公開されても問題ないもの（秘密の鍵はApps Scriptの方に入れる）。
 */
self.PUSH_CONFIG = {
  // Firebase → プロジェクトの設定 → マイアプリ（ウェブ）の firebaseConfig をそのまま
  firebase: {
    apiKey: 'AIzaSyArcKOFq2afqoxIpdBtZhsKfIQMiFeZkTk',
    authDomain: 'renraku-board-fc157.firebaseapp.com',
    projectId: 'renraku-board-fc157',
    storageBucket: 'renraku-board-fc157.firebasestorage.app',
    messagingSenderId: '747937319854',
    appId: '1:747937319854:web:4ecdfa16a0f3b8eb12563f',
  },
  // Firebase → プロジェクトの設定 → Cloud Messaging → ウェブプッシュ証明書 の「鍵ペア」
  vapidKey: 'BEAHO-8meaKnWMaohxRWGLBUFj6rc0luMzvyuhBrRHnt9w80a3UaBrWzAz7HFF5DgUNRXx-0ztecoKLHtRdaAMg',
};
