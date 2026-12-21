/*
 * 通知を受け取る裏方（ボードを閉じていても通知を出す）。
 * 通知の中身はApps Scriptが送り、ここではFirebaseに表示を任せる（タップするとボードが開く）。
 */
importScripts('push-config.js');
const C = self.PUSH_CONFIG || {};
if (C.firebase) {
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  firebase.initializeApp(C.firebase);
  firebase.messaging();
}
// 通知が届いたら、ホーム画面のアイコンに印を付ける（数はボードを開いたときに正しく直る）
self.addEventListener('push', () => { try { if (self.navigator.setAppBadge) self.navigator.setAppBadge().catch(() => {}); } catch (e) {} });
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
