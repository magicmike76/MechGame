import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { type Conn, Lobby } from './rooms.ts';
import { StatsStore } from './stats.ts';

/**
 * The Mike's Mech Madness multiplayer server: WebSocket rooms on /ws, the Top 10 at /api/leaderboard,
 * and (when the client has been built) the game itself, so one process can serve everything.
 *   PORT        port to listen on (default 2567)
 *   STATS_FILE  where saved stats are kept (default server/data/stats.json)
 *   CLIENT_DIR  built client to serve (default client/dist)
 *   MAX_ROOMS   most rooms open at once (default 40)
 */
// fileURLToPath (not URL.pathname): right on Windows and with spaces in folder names.
const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 2567);
const STATS_FILE = process.env.STATS_FILE ?? resolve(here, '../data/stats.json');
const CLIENT_DIR = resolve(process.env.CLIENT_DIR ?? resolve(here, '../../client/dist'));

const stats = new StatsStore(STATS_FILE);
const lobby = new Lobby({ stats, maxRooms: Number(process.env.MAX_ROOMS ?? 40) });
/** Most connections at once, and most messages one may send a second (a player sends about 61). */
const MAX_CONNECTIONS = 400;
const MAX_MESSAGES_PER_SECOND = 300;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const http = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (url.pathname === '/api/leaderboard') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(stats.top(10)));
    return;
  }
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: lobby.roomCount }));
    return;
  }
  // The built game, if there is one.
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    pathname = '/';
  }
  const path = normalize(join(CLIENT_DIR, pathname));
  const file = path.startsWith(CLIENT_DIR + sep) && existsSync(path) && statSync(path).isFile() ? path : join(CLIENT_DIR, 'index.html');
  const body = staticFile(file);
  if (!body) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end("Mike's Mech Madness server. Build the client (npm run build) to play from here.");
    return;
  }
  const headers: Record<string, string> = {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    // Files under assets/ have a hash in their name, so they never change; the page itself can.
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    Vary: 'Accept-Encoding',
  };
  const gzip = body.gzip && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  res.end(gzip ? body.gzip : body.raw);
});

/** The built game's files, read (and compressed) once. */
const fileCache = new Map<string, { raw: Buffer; gzip: Buffer | null }>();
function staticFile(file: string): { raw: Buffer; gzip: Buffer | null } | null {
  const cached = fileCache.get(file);
  if (cached) return cached;
  if (!existsSync(file)) return null;
  const raw = readFileSync(file);
  const compressible = ['.html', '.js', '.css', '.json', '.svg'].includes(extname(file));
  const entry = { raw, gzip: compressible && raw.length > 1024 ? gzipSync(raw, { level: 9 }) : null };
  fileCache.set(file, entry);
  return entry;
}

const wss = new WebSocketServer({ server: http, path: '/ws', perMessageDeflate: { threshold: 512 }, maxPayload: 64 * 1024 });
let nextConn = 1;
wss.on('connection', (ws) => {
  if (wss.clients.size > MAX_CONNECTIONS) {
    ws.close(1013, 'Server full');
    return;
  }
  // Sockets that stop answering (a laptop lid closed, a dropped network) are let go, so their
  // player is treated as disconnected and a bot takes over.
  let alive = true;
  ws.on('pong', () => (alive = true));
  const heartbeat = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 15000);
  let windowStart = Date.now();
  let messages = 0;
  const conn: Conn = {
    id: `p${nextConn++}`,
    send(msg) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
  };
  ws.on('message', (data) => {
    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      messages = 0;
    }
    if (++messages > MAX_MESSAGES_PER_SECOND) return ws.close(1008, 'Too many messages');
    let msg: unknown;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    try {
      lobby.handle(conn, msg);
    } catch (err) {
      console.error('Error handling a message:', err);
    }
  });
  ws.on('close', () => {
    clearInterval(heartbeat);
    lobby.disconnected(conn);
  });
});

http.listen(PORT, () => console.log(`Mike's Mech Madness server on http://localhost:${PORT}  (WebSocket /ws)`));

// Hosts stop the server with SIGTERM when they redeploy it: close connections so browsers start
// reconnecting straight away. (Saved stats are written as soon as each match ends.)
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    for (const ws of wss.clients) ws.close(1012, 'Server restarting');
    http.close();
    setTimeout(() => process.exit(0), 500).unref();
  });
}
