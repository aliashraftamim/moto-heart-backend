import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { badRequest, forbidden, handler, notFound, parseBody } from '../lib/http.js';
import { store, type PositionUpdate, type Race } from '../lib/store.js';

export const racesRouter = Router();

function serializeRace(r: Race) {
  return {
    id: r.id,
    name: r.name,
    organizerId: r.organizerId,
    status: r.status,
    startsAt: r.startsAt,
    participantCount: r.participantIds.size,
    createdAt: r.createdAt,
  };
}

const createRaceSchema = z.object({
  name: z.string().min(2).max(120),
  startsAt: z.string().datetime(),
});

racesRouter.post(
  '/races',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(createRaceSchema, req.body);
    const race: Race = {
      id: store.id(),
      name: body.name,
      organizerId: req.user!.id,
      status: 'scheduled',
      startsAt: new Date(body.startsAt),
      participantIds: new Set([req.user!.id]),
      createdAt: new Date(),
    };
    store.races.set(race.id, race);
    res.status(201).json({ race: serializeRace(race) });
  }),
);

racesRouter.get(
  '/races',
  requireAuth,
  handler((_req, res) => {
    res.json({ races: [...store.races.values()].map(serializeRace) });
  }),
);

racesRouter.post(
  '/races/:id/join',
  requireAuth,
  handler((req, res) => {
    const race = store.races.get(req.params.id);
    if (!race) throw notFound('Race not found');
    if (race.status === 'finished') throw badRequest('Race already finished');
    race.participantIds.add(req.user!.id);
    res.json({ race: serializeRace(race) });
  }),
);

const statusSchema = z.object({ status: z.enum(['scheduled', 'live', 'finished']) });

racesRouter.patch(
  '/races/:id/status',
  requireAuth,
  handler((req, res) => {
    const race = store.races.get(req.params.id);
    if (!race) throw notFound('Race not found');
    if (race.organizerId !== req.user!.id) throw forbidden('Only the organizer can change race status');
    race.status = parseBody(statusSchema, req.body).status;
    res.json({ race: serializeRace(race) });
  }),
);

const positionSchema = z.object({
  raceId: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  elevationM: z.number(),
  distanceM: z.number().nonnegative(),
});

/**
 * Record one live GPS ping. Shared by the REST endpoint and the
 * WebSocket `race:position` event so both paths validate identically.
 */
export function recordPosition(userId: string, raw: unknown) {
  const body = parseBody(positionSchema, raw);
  const race = store.races.get(body.raceId);
  if (!race) throw notFound('Race not found');
  if (!race.participantIds.has(userId)) throw forbidden('Join the race before sending positions');
  if (race.status !== 'live') throw badRequest('Race is not live');

  const position: PositionUpdate = {
    id: store.id(),
    raceId: race.id,
    userId,
    lat: body.lat,
    lng: body.lng,
    elevationM: body.elevationM,
    distanceM: body.distanceM,
    recordedAt: new Date(),
  };
  store.positions.push(position);
  return { position, leaderboard: leaderboard(race.id) };
}

/**
 * Live leaderboard: latest ping per rider, ranked by distance ridden,
 * elevation as the tie-breaker (hill-climb races reward altitude).
 */
export function leaderboard(raceId: string) {
  const latest = new Map<string, PositionUpdate>();
  for (const p of store.positions) {
    if (p.raceId !== raceId) continue;
    const prev = latest.get(p.userId);
    if (!prev || p.recordedAt >= prev.recordedAt) latest.set(p.userId, p);
  }
  return [...latest.values()]
    .sort((a, b) => b.distanceM - a.distanceM || b.elevationM - a.elevationM)
    .map((p, i) => ({
      rank: i + 1,
      userId: p.userId,
      displayName: store.users.get(p.userId)?.displayName ?? 'Unknown rider',
      lat: p.lat,
      lng: p.lng,
      elevationM: p.elevationM,
      distanceM: p.distanceM,
      recordedAt: p.recordedAt,
    }));
}

racesRouter.post(
  '/races/:id/positions',
  requireAuth,
  handler((req, res) => {
    const result = recordPosition(req.user!.id, { ...req.body, raceId: req.params.id });
    res.status(201).json(result);
  }),
);

racesRouter.get(
  '/races/:id/leaderboard',
  requireAuth,
  handler((req, res) => {
    if (!store.races.has(req.params.id)) throw notFound('Race not found');
    res.json({ leaderboard: leaderboard(req.params.id) });
  }),
);
