import { randomUUID } from 'node:crypto';

/**
 * In-memory repository layer.
 *
 * The production data model lives in `prisma/schema.prisma` (PostgreSQL).
 * This store mirrors those entities so the API, WebSocket layer and the
 * whole test-suite run with zero infrastructure: `npm test` needs no DB.
 * Swap this class for Prisma queries module-by-module when deploying —
 * route handlers only depend on the shapes defined here.
 */

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  bio: string;
  bikeModel: string | null;
  fcmToken: string | null;
  createdAt: Date;
}

export interface Post {
  id: string;
  authorId: string;
  groupId: string | null;
  body: string;
  imageUrl: string | null;
  createdAt: Date;
}

export interface Comment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  memberIds: Set<string>;
  createdAt: Date;
}

export interface Listing {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceCents: number;
  currency: string;
  category: string;
  condition: 'new' | 'used';
  status: 'active' | 'sold' | 'removed';
  createdAt: Date;
  updatedAt: Date;
}

export type RaceStatus = 'scheduled' | 'live' | 'finished';

export interface Race {
  id: string;
  name: string;
  organizerId: string;
  status: RaceStatus;
  startsAt: Date;
  participantIds: Set<string>;
  createdAt: Date;
}

export interface PositionUpdate {
  id: string;
  raceId: string;
  userId: string;
  lat: number;
  lng: number;
  elevationM: number;
  /** Cumulative distance ridden in this race, metres (client GPS odometer). */
  distanceM: number;
  recordedAt: Date;
}

export interface RoutePoint {
  lat: number;
  lng: number;
  elevationM: number;
  recordedAt: Date;
}

export interface Trip {
  id: string;
  userId: string;
  title: string;
  points: RoutePoint[];
  createdAt: Date;
}

export interface ChatMessage {
  id: string;
  groupId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: Date;
}

export class Store {
  users = new Map<string, User>();
  usersByEmail = new Map<string, string>();
  posts = new Map<string, Post>();
  comments = new Map<string, Comment>();
  /** postId -> set of userIds who liked it */
  likes = new Map<string, Set<string>>();
  groups = new Map<string, Group>();
  listings = new Map<string, Listing>();
  races = new Map<string, Race>();
  positions: PositionUpdate[] = [];
  trips = new Map<string, Trip>();
  messages: ChatMessage[] = [];
  notifications: AppNotification[] = [];

  id(): string {
    return randomUUID();
  }
}

export const store = new Store();

export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    bio: u.bio,
    bikeModel: u.bikeModel,
    createdAt: u.createdAt,
  };
}
