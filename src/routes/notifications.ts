import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import { handler, notFound } from '../lib/http.js';
import { store } from '../lib/store.js';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/notifications',
  requireAuth,
  handler((req, res) => {
    const notifications = store.notifications
      .filter((n) => n.userId === req.user!.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
    });
  }),
);

notificationsRouter.post(
  '/notifications/:id/read',
  requireAuth,
  handler((req, res) => {
    const notification = store.notifications.find(
      (n) => n.id === req.params.id && n.userId === req.user!.id,
    );
    if (!notification) throw notFound('Notification not found');
    notification.read = true;
    res.json({ notification });
  }),
);

notificationsRouter.post(
  '/notifications/read-all',
  requireAuth,
  handler((req, res) => {
    let updated = 0;
    for (const n of store.notifications) {
      if (n.userId === req.user!.id && !n.read) {
        n.read = true;
        updated++;
      }
    }
    res.json({ updated });
  }),
);
