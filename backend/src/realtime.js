import { WebSocketServer, WebSocket } from 'ws';
import { Ball } from './models.js';
import { createClient } from 'redis';

const clients = new Map();
let publisher, subscriber;
const channel = 'krickbuzz:events';

export async function setupRealtime(server) {
  if (process.env.REDIS_URL) {
    publisher = createClient({ url: process.env.REDIS_URL });
    subscriber = publisher.duplicate();
    publisher.on('error', e => console.error('Redis publisher:', e.message));
    subscriber.on('error', e => console.error('Redis subscriber:', e.message));
    await publisher.connect(); await subscriber.connect();
    await subscriber.subscribe(channel, message => broadcastLocal(JSON.parse(message)));
  }
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') return socket.destroy();
    const matchId = url.searchParams.get('matchId') || 'demo';
    const since = Math.max(0, Number(url.searchParams.get('since') || 0));
    wss.handleUpgrade(req, socket, head, ws => {
      const key = matchId;
      if (!clients.has(key)) clients.set(key, new Set());
      clients.get(key).add(ws);
      ws.on('close', () => clients.get(key)?.delete(ws));
      ws.on('error', () => clients.get(key)?.delete(ws));
      (async () => {
        // Register before replay. Buffer live events until replay is complete to avoid gaps/order inversions.
        ws.replaying = true; ws.pending = [];
        const missed = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
        for (const ball of missed) send(ws, { type: 'ball', ...ball, _id: undefined });
        ws.replaying = false;
        for (const event of ws.pending) send(ws, event);
        ws.pending = [];
      })().catch(() => ws.close(1011, 'Replay failed'));
    });
  });
}

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function broadcastLocal(event) {
  const set = clients.get(event.matchId);
  if (!set) return;
  for (const ws of set) {
    if (ws.replaying) ws.pending.push(event);
    else send(ws, event);
  }
}
export async function publishEvent(event) {
  if (publisher) await publisher.publish(channel, JSON.stringify(event));
  else broadcastLocal(event);
}
