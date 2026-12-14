import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer } from 'ws';
import { type Conn, Lobby } from './rooms.ts';
import { StatsStore } from './stats.ts';

/**
 * The Mech Arena multiplayer server: WebSocket rooms on /ws, the Top 10 at /api/leaderboard,
 * and (when the client has been built) the game itself, so one process can serve everything.
 *   PORT        port to listen on (default 2567)
 *   STATS_FILE  where saved stats are kept (default server/data/stats.json)
 *   CLIENT_DIR  built client to serve (default client/dist)
 */
const here = new URL('.', import.meta.url).pathname;
const PORT = Number(process.env.PORT ?? 2567);
const STATS_FILE = process.env.STATS_FILE ?? resolve(here, '../data/stats.json');
const CLIENT_DIR = resolve(process.env.CLIENT_DIR ?? resolve(here, '../../client/dist'));

const stats = new StatsStore(STATS_FILE);
const lobby = new Lobby({ stats });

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
  const path = normalize(join(CLIENT_DIR, decodeURIComponent(url.pathname)));
  let file = path.startsWith(CLIENT_DIR) && existsSync(path) && statSync(path).isFile() ? path : join(CLIENT_DIR, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Mech Arena server. Build the client (npm run build) to play from here.');
    return;
  }
  if (!file.startsWith(CLIENT_DIR)) file = join(CLIENT_DIR, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});

const wss = new WebSocketServer({ server: http, path: '/ws', perMessageDeflate: { threshold: 512 }, maxPayload: 64 * 1024 });
let nextConn = 1;
wss.on('connection', (ws) => {
  const conn: Conn = {
    id: `p${nextConn++}`,
    send(msg) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
  };
  ws.on('message', (data) => {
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
  ws.on('close', () => lobby.disconnected(conn));
});

http.listen(PORT, () => console.log(`Mech Arena server on http://localhost:${PORT}  (WebSocket /ws)`));
