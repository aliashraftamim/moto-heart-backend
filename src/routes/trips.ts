import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { analyseRoute } from '../lib/geo.js';
import { forbidden, handler, notFound, parseBody } from '../lib/http.js';
import { store, type Trip } from '../lib/store.js';

export const tripsRouter = Router();

const pointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  elevationM: z.number().default(0),
  recordedAt: z.string().datetime(),
});

const createTripSchema = z.object({
  title: z.string().min(1).max(120),
  points: z.array(pointSchema).min(2),
});

tripsRouter.post(
  '/trips',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(createTripSchema, req.body);
    const trip: Trip = {
      id: store.id(),
      userId: req.user!.id,
      title: body.title,
      points: body.points.map((p) => ({ lat: p.lat, lng: p.lng, elevationM: p.elevationM ?? 0, recordedAt: new Date(p.recordedAt) })),
      createdAt: new Date(),
    };
    store.trips.set(trip.id, trip);
    res.status(201).json({ trip, analysis: analyseRoute(trip.points) });
  }),
);

tripsRouter.get(
  '/trips',
  requireAuth,
  handler((req, res) => {
    const trips = [...store.trips.values()]
      .filter((t) => t.userId === req.user!.id)
      .map((t) => ({ id: t.id, title: t.title, createdAt: t.createdAt, analysis: analyseRoute(t.points) }));
    res.json({ trips });
  }),
);

tripsRouter.get(
  '/trips/:id/analysis',
  requireAuth,
  handler((req, res) => {
    const trip = store.trips.get(req.params.id);
    if (!trip) throw notFound('Trip not found');
    if (trip.userId !== req.user!.id) throw forbidden('Not your trip');
    res.json({ tripId: trip.id, title: trip.title, analysis: analyseRoute(trip.points) });
  }),
);
