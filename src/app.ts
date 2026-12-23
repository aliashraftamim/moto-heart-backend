import express from 'express';
import { errorMiddleware } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { feedRouter } from './routes/feed.js';
import { groupsRouter } from './routes/groups.js';
import { marketplaceRouter } from './routes/marketplace.js';
import { notificationsRouter } from './routes/notifications.js';
import { racesRouter } from './routes/races.js';
import { tripsRouter } from './routes/trips.js';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'moto-heart-backend',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', feedRouter);
  app.use('/api', groupsRouter);
  app.use('/api', marketplaceRouter);
  app.use('/api', racesRouter);
  app.use('/api', tripsRouter);
  app.use('/api', chatRouter);
  app.use('/api', notificationsRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));
  app.use(errorMiddleware);
  return app;
}
