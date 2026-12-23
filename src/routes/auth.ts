import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, requireAuth, signToken, verifyPassword } from '../lib/auth.js';
import { conflict, handler, parseBody, unauthorized } from '../lib/http.js';
import { publicUser, store, type User } from '../lib/store.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().min(1).max(80),
  bikeModel: z.string().max(80).optional(),
});

authRouter.post(
  '/register',
  handler((req, res) => {
    const body = parseBody(registerSchema, req.body);
    const email = body.email.toLowerCase();
    if (store.usersByEmail.has(email)) throw conflict('Email already registered');

    const user: User = {
      id: store.id(),
      email,
      passwordHash: hashPassword(body.password),
      displayName: body.displayName,
      bio: '',
      bikeModel: body.bikeModel ?? null,
      fcmToken: null,
      createdAt: new Date(),
    };
    store.users.set(user.id, user);
    store.usersByEmail.set(email, user.id);
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  }),
);

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post(
  '/login',
  handler((req, res) => {
    const body = parseBody(loginSchema, req.body);
    const id = store.usersByEmail.get(body.email.toLowerCase());
    const user = id ? store.users.get(id) : undefined;
    if (!user || !verifyPassword(body.password, user.passwordHash)) {
      throw unauthorized('Invalid email or password');
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  handler((req, res) => {
    res.json({ user: publicUser(req.user!) });
  }),
);

const profileSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  bio: z.string().max(500).optional(),
  bikeModel: z.string().max(80).nullable().optional(),
  fcmToken: z.string().max(500).nullable().optional(),
});

authRouter.patch(
  '/me',
  requireAuth,
  handler((req, res) => {
    const body = parseBody(profileSchema, req.body);
    Object.assign(req.user!, body);
    res.json({ user: publicUser(req.user!) });
  }),
);
