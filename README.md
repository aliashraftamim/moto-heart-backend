# 🏍️ Moto Heart — Backend (Clean-Room Showcase)

A production-shaped backend for a social platform built for motorcycle
enthusiasts: social feed, groups, marketplace, **live bike-race tracking**,
trip route analysis, group chat and real-time notifications.

> **Clean-room note:** This is a public showcase written from scratch from a
> public feature description. It contains **no client code, no proprietary
> data and no secrets** — every line was authored for this repository to
> demonstrate the architecture behind this class of product.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-010101?style=flat-square&logo=socketdotio&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)

## ✨ Features

| Module | What it does |
|---|---|
| **Auth & profiles** | JWT auth, salted scrypt password hashing, rider profile (bio, bike model, FCM token) |
| **Feed** | Posts, likes (toggle), comments, like/comment notifications |
| **Groups** | Create/join/leave riding groups, group-only posts |
| **Marketplace** | Gear & bike listings, CRUD, search + category/price filters, seller-only edits |
| **Live races** | Create/join races, organizer-controlled lifecycle, GPS position pings over REST **and** WebSocket, live leaderboard ranked by distance + elevation |
| **Trips** | Record route points, **straight-vs-detour analysis** (detour ratio, classification, elevation gain, avg speed) |
| **Chat** | Group messages over WebSocket with REST history, membership enforced |
| **Notifications** | In-app inbox + unread count, FCM-ready push sender (stubbed interface) |

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Clients
        APP[Mobile App<br/>iOS / Android]
        WEB[Next.js Admin Panel]
    end

    subgraph API["Backend (this repo)"]
        REST[Express REST API<br/>auth · feed · groups<br/>marketplace · races · trips]
        WS[WebSocket Layer<br/>race rooms · group chat]
        NOTIFY[Notification Service<br/>inbox + FCM-ready push]
        GEO[Geo Engine<br/>haversine · detour analysis]
    end

    subgraph Data
        PG[(PostgreSQL<br/>via Prisma schema)]
        REDIS[(Redis<br/>pub/sub fan-out)]
    end

    APP -->|HTTPS + JWT| REST
    WEB -->|HTTPS + JWT| REST
    APP -->|WSS ?token=JWT| WS
    REST --> GEO
    REST --> NOTIFY
    WS --> NOTIFY
    REST --> PG
    WS -.->|multi-instance| REDIS
    NOTIFY -.->|push| FCM[Firebase FCM]
```

**Zero-infrastructure by default:** the app runs on an in-memory repository
(`src/lib/store.ts`) that mirrors the Prisma/PostgreSQL model 1:1, so
`npm install && npm test` works anywhere with no database. The production
schema lives in [`prisma/schema.prisma`](prisma/schema.prisma); swapping the
store for Prisma queries is a module-by-module change behind stable shapes.

## 🚀 Quick start

```bash
npm install
npm run dev        # http://localhost:4000  (tsx watch)
npm test           # 10 integration tests, no DB needed
npm run build      # tsc -> dist/
npm start          # node dist/server.js
```

With Docker (API + PostgreSQL + Redis):

```bash
docker compose up --build
curl http://localhost:4000/health
```

Try it:

```bash
# Register and grab a token
curl -s -X POST localhost:4000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"ali@example.com","password":"supersecret1","displayName":"Ali","bikeModel":"Yamaha MT-15"}'
```

## 📡 API

All routes except `/health` and `/api/auth/*` need `Authorization: Bearer <JWT>`.

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/auth/register` · `/api/auth/login` | Create account / sign in |
| GET/PATCH | `/api/auth/me` | Profile (incl. `fcmToken`) |
| POST/GET | `/api/posts` | Create post / global feed |
| POST | `/api/posts/:id/like` | Toggle like |
| POST/GET | `/api/posts/:id/comments` | Comment / list comments |
| POST/GET | `/api/groups` | Create / list groups |
| POST | `/api/groups/:id/join` · `/leave` | Membership |
| GET | `/api/groups/:id/posts` | Group feed |
| POST/GET | `/api/listings` | Create / search (`?q=&category=&maxPriceCents=`) |
| GET/PATCH/DELETE | `/api/listings/:id` | Listing detail / seller-only edit & delete |
| POST/GET | `/api/races` | Create / list races |
| POST | `/api/races/:id/join` | Join a race |
| PATCH | `/api/races/:id/status` | Organizer: `scheduled → live → finished` |
| POST | `/api/races/:id/positions` | GPS ping (lat, lng, elevation, distance) |
| GET | `/api/races/:id/leaderboard` | Live ranking |
| POST/GET | `/api/trips` | Record trip / my trips with analysis |
| GET | `/api/trips/:id/analysis` | Straight-vs-detour analysis |
| POST/GET | `/api/groups/:id/messages` | Group chat (REST) |
| GET | `/api/notifications` | Inbox + unread count |
| POST | `/api/notifications/:id/read` · `/read-all` | Mark read |

### WebSocket protocol — `ws://host/ws?token=<JWT>`

```jsonc
// client -> server
{ "type": "subscribe",     "room": "race:<id>" }        // or "group:<id>"
{ "type": "race:position", "raceId": "...", "lat": 23.81, "lng": 90.41,
  "elevationM": 120, "distanceM": 5200 }
{ "type": "chat:message",  "groupId": "...", "body": "Ride at 6am?" }

// server -> room subscribers
{ "type": "race:position",    "position": { ... } }
{ "type": "race:leaderboard", "raceId": "...", "leaderboard": [ ... ] }
{ "type": "chat:message",     "message": { ... } }
```

## 🧠 Design decisions

**Real-time race tracking.** GPS pings arrive over WebSocket (REST fallback
for flaky connections) and are validated by one shared function
(`recordPosition`), so both transports enforce identical rules: race must be
live, rider must have joined. Every ping rebroadcasts the leaderboard —
latest ping per rider, ranked by distance with elevation as tie-breaker, so
hill-climb races reward altitude. Rooms are in-process today; the module
boundary is drawn so Redis pub/sub fan-out drops in for multi-instance
deploys without touching callers.

**Straight-vs-detour route analysis.** Ridden distance is the sum of
haversine segments between recorded points; the straight distance is
start→end. Their ratio classifies a trip as `direct` (< 1.15), `scenic`
(< 1.5) or `detour-heavy`, with closed loops detected separately (start ≈
end makes the ratio meaningless). Elevation gain/loss and average speed ride
along in the same single pass — O(n), no external geo service needed.

**Auth without native deps.** Passwords use salted `scrypt` from Node's
crypto module with timing-safe comparison; sessions are 7-day JWTs. Fewer
native builds, same security posture for a showcase.

**Notifications, FCM-ready.** Every event writes to the in-app inbox first,
then attempts push through a small `PushSender` interface. The default
implementation logs; dropping in `firebase-admin` is a one-function change
(`src/lib/notify.ts`).

**Validation at the edge.** Every body is parsed with Zod; failures become
uniform `400 { error }` responses, domain errors carry their own status
(`401/403/404/409`) through one error middleware.

## 🗂️ Project structure

```
src/
  app.ts               Express app factory (routes + health + errors)
  server.ts            HTTP server + WebSocket attach
  lib/
    store.ts           In-memory repository (mirrors Prisma model)
    auth.ts            scrypt hashing, JWT, requireAuth middleware
    realtime.ts        WebSocket rooms: race tracking + group chat
    geo.ts             Haversine + straight-vs-detour analysis
    notify.ts          Inbox + FCM-ready push sender
    http.ts            HttpError, Zod body parsing, error middleware
  routes/
    auth.ts  feed.ts  groups.ts  marketplace.ts
    races.ts trips.ts chat.ts    notifications.ts
prisma/schema.prisma   Production PostgreSQL model
tests/api.test.ts      10 integration tests (REST + WebSocket)
Dockerfile             Multi-stage production image
docker-compose.yml     API + PostgreSQL + Redis
```

## 🛣️ Roadmap

- [ ] Prisma-backed repositories behind the existing store interface
- [ ] Redis pub/sub fan-out for multi-instance WebSocket rooms
- [ ] Real FCM delivery via `firebase-admin`
- [ ] Media uploads (S3 presigned URLs) for posts & listings
- [ ] Rate limiting + refresh-token rotation
- [ ] Google Maps route snapping for trip polylines

## 📄 License

MIT — see [LICENSE](LICENSE).

---

Built by [Ali Ashraf](https://aliashraftamim.com) — backend-heavy full-stack
engineer. *I don't just write code — I ship systems that go live.*
