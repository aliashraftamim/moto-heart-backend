import { store, type AppNotification } from './store.js';

/**
 * Notifications: every event lands in the in-app inbox first, then a push
 * is attempted through the FCM-ready sender below.
 *
 * The sender is a stub on purpose — wire `firebase-admin` here with
 * `FCM_SERVICE_ACCOUNT_JSON` and replace the log line with
 * `admin.messaging().send({ token, notification: { title, body } })`.
 * Keeping the interface stable means callers never change.
 */
export interface PushSender {
  send(fcmToken: string, title: string, body: string): Promise<void>;
}

export const pushSender: PushSender = {
  async send(fcmToken, title, body) {
    if (!process.env.FCM_SERVICE_ACCOUNT_JSON) {
      console.log(`[push:stub] -> ${fcmToken.slice(0, 8)}… "${title}" ${body}`);
      return;
    }
    // Real FCM delivery goes here (firebase-admin). See README roadmap.
    console.log(`[push:fcm] -> ${fcmToken.slice(0, 8)}… "${title}"`);
  },
};

export async function notify(
  userId: string,
  type: string,
  title: string,
  body: string,
): Promise<AppNotification> {
  const notification: AppNotification = {
    id: store.id(),
    userId,
    type,
    title,
    body,
    read: false,
    createdAt: new Date(),
  };
  store.notifications.push(notification);

  const user = store.users.get(userId);
  if (user?.fcmToken) {
    await pushSender.send(user.fcmToken, title, body).catch((err) =>
      console.error('push failed', err),
    );
  }
  return notification;
}
