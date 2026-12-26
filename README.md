# Krickbuzz Live

A mobile-first live cricket  app with a Next.js client, Express/MongoDB API, native WebSocket fan-out, an always-running `demo` match simulator, predictions, leaderboard, chat moderation, and optional Gemini AI.

## Requirements
- Node.js 20+
- MongoDB 7+ (local or Atlas)
- Optional Redis 7+ (only for multi-instance WebSocket pub/sub)
- Optional Gemini API key (the app works without it using deterministic fallback commentary/Q&A/moderation)

## Quick start

### 1. Configure backend
```bash
cd backend
cp .env.example .env
npm install
```
Set `MONGODB_URI`, `JWT_SECRET`, and optionally `GEMINI_API_KEY`. Set `ADMIN_EMAILS` to a comma-separated list of emails that should receive the `admin` role at signup. Do not commit `.env`.

### 2. Configure frontend
```bash
cd ../frontend
cp .env.local.example .env.local
npm install
```

### 3. Start MongoDB, then run both apps
In terminal 1:
```bash
cd backend
npm run dev
```
In terminal 2:
```bash
cd frontend
npm run dev
```
Open http://localhost:3000. The backend listens on http://localhost:4000. The demo simulator starts automatically and emits at least one delivery every 3 seconds.

## Production
- Deploy backend and frontend separately.
- Set `CLIENT_ORIGIN` to the frontend origin.
- Use a long random `JWT_SECRET`; keep provider keys only in backend environment variables.
- Use MongoDB replica set/Atlas for transaction support if you later add transactions.
- For two or more API instances, set `REDIS_URL`. Each instance publishes ball/chat events through Redis; clients connected to any instance receive events.
- Run one simulator instance only (`SIMULATOR_ENABLED=true` on one backend, false on the rest) to avoid duplicate demo balls.
- Use HTTPS/WSS in production and configure trusted reverse-proxy settings/rate limits.

## Contract endpoints
- `GET /api/health`
- `POST /api/auth/signup`, `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=0`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)
- WebSocket: `/ws?matchId=demo&since=0`

## Demo accounts
Create an account using an email listed in `ADMIN_EMAILS` to get admin access. All other signups are fans. There is no hard-coded admin password.

## Notes
- Prediction buckets are based on total runs scored in the over (including extras): 0–5, 6–10, 11+.
- Predictions lock as soon as the first delivery of the target over is stored.
- Legal-ball count excludes wides and no-balls; byes/leg-byes are legal deliveries.
- AI calls are deliberately fire-and-forget and never delay ball persistence or WebSocket delivery.
- The simulator is a demo generator, not a live sports data provider.
