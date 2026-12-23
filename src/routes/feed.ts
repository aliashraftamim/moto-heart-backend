import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { handler, notFound, parseBody } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { store, type Post } from '../lib/store.js';

export const feedRouter = Router();

function serializePost(post: Post) {
  const author = store.users.get(post.authorId);
  return {
    ...post,
    author: author
      ? { id: author.id, displayName: author.displayName, bikeModel: author.bikeModel }
      : null,
    likeCount: store.likes.get(post.id)?.size ?? 0,
    commentCount: [...store.comments.values()].filter((c) => c.postId === post.id).length,
  };
}

const createPostSchema = z.object({
  body: z.string().min(1).max(2000),
  imageUrl: z.string().url().optional(),
  groupId: z.string().optional(),
});

feedRouter.post(
  '/posts',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(createPostSchema, req.body);
    if (body.groupId && !store.groups.has(body.groupId)) throw notFound('Group not found');
    const post: Post = {
      id: store.id(),
      authorId: req.user!.id,
      groupId: body.groupId ?? null,
      body: body.body,
      imageUrl: body.imageUrl ?? null,
      createdAt: new Date(),
    };
    store.posts.set(post.id, post);
    res.status(201).json({ post: serializePost(post) });
  }),
);

/** Global feed (group posts excluded), newest first. `?limit=` caps page size. */
feedRouter.get(
  '/posts',
  requireAuth,
  handler((req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
    const posts = [...store.posts.values()]
      .filter((p) => p.groupId === null)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map(serializePost);
    res.json({ posts });
  }),
);

feedRouter.post(
  '/posts/:id/like',
  requireAuth,
  handler(async (req, res) => {
    const post = store.posts.get(req.params.id);
    if (!post) throw notFound('Post not found');
    const likers = store.likes.get(post.id) ?? new Set<string>();
    const liked = !likers.has(req.user!.id);
    if (liked) likers.add(req.user!.id);
    else likers.delete(req.user!.id);
    store.likes.set(post.id, likers);
    if (liked && post.authorId !== req.user!.id) {
      await notify(post.authorId, 'post.like', 'New like', `${req.user!.displayName} liked your post`);
    }
    res.json({ liked, likeCount: likers.size });
  }),
);

const commentSchema = z.object({ body: z.string().min(1).max(1000) });

feedRouter.post(
  '/posts/:id/comments',
  requireAuth,
  handler(async (req, res) => {
    const post = store.posts.get(req.params.id);
    if (!post) throw notFound('Post not found');
    const { body } = parseBody(commentSchema, req.body);
    const comment = {
      id: store.id(),
      postId: post.id,
      authorId: req.user!.id,
      body,
      createdAt: new Date(),
    };
    store.comments.set(comment.id, comment);
    if (post.authorId !== req.user!.id) {
      await notify(post.authorId, 'post.comment', 'New comment', `${req.user!.displayName}: ${body}`);
    }
    res.status(201).json({ comment });
  }),
);

feedRouter.get(
  '/posts/:id/comments',
  requireAuth,
  handler((req, res) => {
    if (!store.posts.has(req.params.id)) throw notFound('Post not found');
    const comments = [...store.comments.values()]
      .filter((c) => c.postId === req.params.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    res.json({ comments });
  }),
);
