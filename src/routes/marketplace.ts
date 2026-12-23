import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { forbidden, handler, notFound, parseBody } from '../lib/http.js';
import { store, type Listing } from '../lib/store.js';

export const marketplaceRouter = Router();

const listingSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().max(2000).default(''),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().length(3).default('USD'),
  category: z.string().min(1).max(40),
  condition: z.enum(['new', 'used']).default('used'),
});

marketplaceRouter.post(
  '/listings',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(listingSchema, req.body);
    const now = new Date();
    const listing: Listing = {
      id: store.id(),
      sellerId: req.user!.id,
      title: body.title,
      description: body.description ?? '',
      priceCents: body.priceCents,
      currency: body.currency ?? 'USD',
      category: body.category,
      condition: body.condition ?? 'used',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    store.listings.set(listing.id, listing);
    res.status(201).json({ listing });
  }),
);

/** Search: ?q=helmet&category=gear&maxPriceCents=50000 */
marketplaceRouter.get(
  '/listings',
  requireAuth,
  handler((req, res) => {
    const q = String(req.query.q ?? '').toLowerCase();
    const category = String(req.query.category ?? '').toLowerCase();
    const maxPrice = Number(req.query.maxPriceCents ?? Number.MAX_SAFE_INTEGER);
    const listings = [...store.listings.values()]
      .filter((l) => l.status === 'active')
      .filter((l) => !q || `${l.title} ${l.description}`.toLowerCase().includes(q))
      .filter((l) => !category || l.category.toLowerCase() === category)
      .filter((l) => l.priceCents <= maxPrice)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    res.json({ listings });
  }),
);

marketplaceRouter.get(
  '/listings/:id',
  requireAuth,
  handler((req, res) => {
    const listing = store.listings.get(req.params.id);
    if (!listing) throw notFound('Listing not found');
    res.json({ listing });
  }),
);

const updateSchema = listingSchema.partial().extend({
  status: z.enum(['active', 'sold', 'removed']).optional(),
});

marketplaceRouter.patch(
  '/listings/:id',
  requireAuth,
  handler((req, res) => {
    const listing = store.listings.get(req.params.id);
    if (!listing) throw notFound('Listing not found');
    if (listing.sellerId !== req.user!.id) throw forbidden('Only the seller can edit this listing');
    Object.assign(listing, parseBody(updateSchema, req.body), { updatedAt: new Date() });
    res.json({ listing });
  }),
);

marketplaceRouter.delete(
  '/listings/:id',
  requireAuth,
  handler((req, res) => {
    const listing = store.listings.get(req.params.id);
    if (!listing) throw notFound('Listing not found');
    if (listing.sellerId !== req.user!.id) throw forbidden('Only the seller can delete this listing');
    store.listings.delete(listing.id);
    res.status(204).send();
  }),
);
