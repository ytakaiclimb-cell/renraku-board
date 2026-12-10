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
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
