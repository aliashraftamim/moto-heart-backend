import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { forbidden, handler, notFound, parseBody } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { store, type ChatMessage } from '../lib/store.js';

export const chatRouter = Router();

/**
 * Create a group chat message. Shared by REST and the WebSocket
 * `chat:message` event; membership is enforced in both paths.
 */
export async function createChatMessage(
  userId: string,
  groupId: unknown,
  body: unknown,
): Promise<ChatMessage> {
  const parsed = parseBody(
    z.object({ groupId: z.string(), body: z.string().min(1).max(2000) }),
    { groupId, body },
  );
  const group = store.groups.get(parsed.groupId);
  if (!group) throw notFound('Group not found');
  if (!group.memberIds.has(userId)) throw forbidden('Join the group before chatting');

  const message: ChatMessage = {
    id: store.id(),
    groupId: group.id,
    authorId: userId,
    body: parsed.body,
    createdAt: new Date(),
  };
  store.messages.push(message);

  const author = store.users.get(userId);
  await Promise.all(
    [...group.memberIds]
      .filter((id) => id !== userId)
      .map((id) =>
        notify(id, 'chat.message', group.name, `${author?.displayName ?? 'Rider'}: ${parsed.body}`),
      ),
  );
  return message;
}

chatRouter.post(
  '/groups/:id/messages',
  requireAuth,
  handler(async (req, res) => {
    const message = await createChatMessage(req.user!.id, req.params.id, req.body?.body);
    res.status(201).json({ message });
  }),
);

chatRouter.get(
  '/groups/:id/messages',
  requireAuth,
  handler((req, res) => {
    const group = store.groups.get(req.params.id);
    if (!group) throw notFound('Group not found');
    if (!group.memberIds.has(req.user!.id)) throw forbidden('Join the group to read its chat');
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
    const messages = store.messages
      .filter((m) => m.groupId === group.id)
      .slice(-limit);
    res.json({ messages });
  }),
);
