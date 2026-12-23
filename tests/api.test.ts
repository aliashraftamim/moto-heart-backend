import { createServer, type Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { attachRealtime } from '../src/lib/realtime.js';
import { analyseRoute, haversineM } from '../src/lib/geo.js';

const app = createApp();
let tokenA = '';
let tokenB = '';
let userBId = '';

async function register(email: string, displayName: string) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ email, password: 'supersecret1', displayName, bikeModel: 'Yamaha MT-15' });
  expect(res.status).toBe(201);
  return res.body;
}

beforeAll(async () => {
  tokenA = (await register('ali@example.com', 'Ali')).token;
  const b = await register('rahim@example.com', 'Rahim');
  tokenB = b.token;
  userBId = b.user.id;
});

describe('health & auth', () => {
  it('health endpoint responds', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects duplicate email and bad login', async () => {
    const dup = await request(app)
      .post('/api/auth/register')
      .send({ email: 'ali@example.com', password: 'supersecret1', displayName: 'Copy' });
    expect(dup.status).toBe(409);

    const bad = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ali@example.com', password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  it('requires auth and returns profile', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokenA}`);
    expect(me.body.user.displayName).toBe('Ali');
  });
});

describe('feed, groups, marketplace', () => {
  it('post -> like -> comment -> notification flow', async () => {
    const created = await request(app)
      .post('/api/posts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'Sunday ride to Sajek, who is in?' });
    expect(created.status).toBe(201);
    const postId = created.body.post.id;

    const like = await request(app)
      .post(`/api/posts/${postId}/like`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(like.body).toEqual({ liked: true, likeCount: 1 });

    const comment = await request(app)
      .post(`/api/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ body: 'Count me in!' });
    expect(comment.status).toBe(201);

    const feed = await request(app).get('/api/posts').set('Authorization', `Bearer ${tokenB}`);
    expect(feed.body.posts[0].likeCount).toBe(1);
    expect(feed.body.posts[0].commentCount).toBe(1);

    const notifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(notifs.body.unreadCount).toBe(2);
  });

  it('group create/join/chat with membership enforcement', async () => {
    const group = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Dhaka Riders', description: 'Weekend rides' });
    const groupId = group.body.group.id;

    const blocked = await request(app)
      .post(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ body: 'hello?' });
    expect(blocked.status).toBe(403);

    await request(app).post(`/api/groups/${groupId}/join`).set('Authorization', `Bearer ${tokenB}`);
    const msg = await request(app)
      .post(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ body: 'Assalamu alaikum riders' });
    expect(msg.status).toBe(201);

    const history = await request(app)
      .get(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(history.body.messages).toHaveLength(1);
  });

  it('marketplace CRUD + search + seller-only edit', async () => {
    const created = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Full-face helmet, size L',
        description: 'Barely used',
        priceCents: 4500,
        category: 'gear',
      });
    expect(created.status).toBe(201);
    const id = created.body.listing.id;

    const search = await request(app)
      .get('/api/listings?q=helmet&maxPriceCents=5000')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(search.body.listings).toHaveLength(1);

    const forbiddenEdit = await request(app)
      .patch(`/api/listings/${id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ priceCents: 1 });
    expect(forbiddenEdit.status).toBe(403);

    const sold = await request(app)
      .patch(`/api/listings/${id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'sold' });
    expect(sold.body.listing.status).toBe('sold');
  });
});

describe('races & trips', () => {
  it('live race positions produce a ranked leaderboard', async () => {
    const race = await request(app)
      .post('/api/races')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Hill Climb Challenge', startsAt: new Date().toISOString() });
    const raceId = race.body.race.id;

    await request(app).post(`/api/races/${raceId}/join`).set('Authorization', `Bearer ${tokenB}`);

    // Positions are rejected until the organizer starts the race.
    const early = await request(app)
      .post(`/api/races/${raceId}/positions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ lat: 23.8, lng: 90.4, elevationM: 10, distanceM: 0 });
    expect(early.status).toBe(400);

    await request(app)
      .patch(`/api/races/${raceId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'live' });

    await request(app)
      .post(`/api/races/${raceId}/positions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ lat: 23.81, lng: 90.41, elevationM: 120, distanceM: 5200 });
    await request(app)
      .post(`/api/races/${raceId}/positions`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ lat: 23.82, lng: 90.42, elevationM: 200, distanceM: 6100 });

    const board = await request(app)
      .get(`/api/races/${raceId}/leaderboard`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(board.body.leaderboard[0].userId).toBe(userBId);
    expect(board.body.leaderboard[0].rank).toBe(1);
    expect(board.body.leaderboard[1].distanceM).toBe(5200);
  });

  it('trip analysis classifies straight vs detour routes', async () => {
    const t0 = Date.now();
    const straight = await request(app)
      .post('/api/trips')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Direct run',
        points: [
          { lat: 23.8, lng: 90.4, elevationM: 10, recordedAt: new Date(t0).toISOString() },
          { lat: 23.85, lng: 90.45, elevationM: 30, recordedAt: new Date(t0 + 600_000).toISOString() },
          { lat: 23.9, lng: 90.5, elevationM: 20, recordedAt: new Date(t0 + 1_200_000).toISOString() },
        ],
      });
    expect(straight.status).toBe(201);
    expect(straight.body.analysis.classification).toBe('direct');
    expect(straight.body.analysis.elevationGainM).toBe(20);

    const loop = analyseRoute([
      { lat: 23.8, lng: 90.4, elevationM: 0, recordedAt: new Date(t0) },
      { lat: 23.9, lng: 90.5, elevationM: 100, recordedAt: new Date(t0 + 600_000) },
      { lat: 23.8, lng: 90.4, elevationM: 0, recordedAt: new Date(t0 + 1_200_000) },
    ]);
    expect(loop.classification).toBe('loop');
    expect(loop.detourRatio).toBeNull();
  });

  it('haversine matches a known distance (Dhaka -> Chattogram ~214 km)', () => {
    const d = haversineM({ lat: 23.8103, lng: 90.4125 }, { lat: 22.3569, lng: 91.7832 });
    expect(d).toBeGreaterThan(200_000);
    expect(d).toBeLessThan(230_000);
  });
});

describe('websocket realtime', () => {
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    server = createServer(createApp());
    attachRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('broadcasts race positions to room subscribers', async () => {
    // Set up a live race over REST first.
    const race = await request(app)
      .post('/api/races')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'WS Sprint', startsAt: new Date().toISOString() });
    const raceId = race.body.race.id;
    await request(app)
      .patch(`/api/races/${raceId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'live' });

    const ws = new WebSocket(`ws://localhost:${port}/ws?token=${tokenA}`);
    const received: any[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });
    ws.on('message', (data) => received.push(JSON.parse(data.toString())));

    ws.send(JSON.stringify({ type: 'subscribe', room: `race:${raceId}` }));
    await new Promise((r) => setTimeout(r, 50));
    ws.send(
      JSON.stringify({
        type: 'race:position',
        raceId,
        lat: 23.8,
        lng: 90.4,
        elevationM: 50,
        distanceM: 1000,
      }),
    );
    await new Promise((r) => setTimeout(r, 150));
    ws.close();

    expect(received.some((m) => m.type === 'race:position')).toBe(true);
    expect(received.some((m) => m.type === 'race:leaderboard')).toBe(true);
  });
});
