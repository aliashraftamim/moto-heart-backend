import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { handler, notFound, parseBody } from '../lib/http.js';
import { store, type Group } from '../lib/store.js';

export const groupsRouter = Router();

function serializeGroup(g: Group) {
  return {
    id: g.id,
    name: g.name,
    description: g.description,
    ownerId: g.ownerId,
    memberCount: g.memberIds.size,
    createdAt: g.createdAt,
  };
}

const createGroupSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(500).default(''),
});

groupsRouter.post(
  '/groups',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(createGroupSchema, req.body);
    const group: Group = {
      id: store.id(),
      name: body.name,
      description: body.description ?? '',
      ownerId: req.user!.id,
      memberIds: new Set([req.user!.id]),
      createdAt: new Date(),
    };
    store.groups.set(group.id, group);
    res.status(201).json({ group: serializeGroup(group) });
  }),
);

groupsRouter.get(
  '/groups',
  requireAuth,
  handler((_req, res) => {
    res.json({ groups: [...store.groups.values()].map(serializeGroup) });
  }),
);

groupsRouter.post(
  '/groups/:id/join',
  requireAuth,
  handler((req, res) => {
    const group = store.groups.get(req.params.id);
    if (!group) throw notFound('Group not found');
    group.memberIds.add(req.user!.id);
    res.json({ group: serializeGroup(group) });
  }),
);

groupsRouter.post(
  '/groups/:id/leave',
  requireAuth,
  handler((req, res) => {
    const group = store.groups.get(req.params.id);
    if (!group) throw notFound('Group not found');
    group.memberIds.delete(req.user!.id);
    res.json({ group: serializeGroup(group) });
  }),
);

groupsRouter.get(
  '/groups/:id/posts',
  requireAuth,
  handler((req, res) => {
    const group = store.groups.get(req.params.id);
    if (!group) throw notFound('Group not found');
    const posts = [...store.posts.values()]
      .filter((p) => p.groupId === group.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    res.json({ posts });
  }),
);
