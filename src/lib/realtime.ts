import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth.js';
import { store } from './store.js';
import { recordPosition } from '../routes/races.js';
import { createChatMessage } from '../routes/chat.js';

/**
 * Real-time layer (WebSocket).
 *
 * Clients connect with `ws://host/ws?token=<JWT>` and speak JSON:
 *   { "type": "subscribe",     "room": "race:<id>" | "group:<id>" }
 *   { "type": "race:position", "raceId": "...", "lat": 23.8, "lng": 90.4,
 *     "elevationM": 12, "distanceM": 15200 }
 *   { "type": "chat:message",  "groupId": "...", "body": "Ride at 6am?" }
 *
 * Server broadcasts to the room:
 *   { "type": "race:position", ... }  { "type": "chat:message", ... }
 *   { "type": "race:leaderboard", "raceId": "...", "leaderboard": [...] }
 *
 * Rooms are in-process Sets; for multi-instance deploys, fan out through
 * Redis pub/sub (docker-compose already ships Redis) behind this module.
 */

interface Client {
  ws: WebSocket;
  userId: string;
  rooms: Set<string>;
}

const clients = new Set<Client>();

export function broadcast(room: string, payload: unknown) {
  const data = JSON.stringify(payload);
  for (const client of clients) {
    if (client.rooms.has(room) && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(data);
    }
  }
}

export function attachRealtime(server: Server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const token = url.searchParams.get('token');
    let userId: string;
    try {
      if (!token) throw new Error('missing token');
      userId = verifyToken(token).sub;
      if (!store.users.has(userId)) throw new Error('unknown user');
    } catch {
      ws.close(4401, 'Unauthorized');
      return;
    }

    const client: Client = { ws, userId, rooms: new Set() };
    clients.add(client);
    ws.send(JSON.stringify({ type: 'connected', userId }));

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'subscribe' && typeof msg.room === 'string') {
          client.rooms.add(msg.room);
          ws.send(JSON.stringify({ type: 'subscribed', room: msg.room }));
        } else if (msg.type === 'race:position') {
          const { position, leaderboard } = recordPosition(userId, msg);
          broadcast(`race:${msg.raceId}`, { type: 'race:position', position });
          broadcast(`race:${msg.raceId}`, {
            type: 'race:leaderboard',
            raceId: msg.raceId,
            leaderboard,
          });
        } else if (msg.type === 'chat:message') {
          const message = await createChatMessage(userId, msg.groupId, msg.body);
          broadcast(`group:${msg.groupId}`, { type: 'chat:message', message });
        } else {
          ws.send(JSON.stringify({ type: 'error', error: 'Unknown message type' }));
        }
      } catch (err) {
        ws.send(
          JSON.stringify({
            type: 'error',
            error: err instanceof Error ? err.message : 'Bad message',
          }),
        );
      }
    });

    ws.on('close', () => clients.delete(client));
  });

  return wss;
}
