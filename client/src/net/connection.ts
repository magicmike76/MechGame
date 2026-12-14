import type { ClientMessage, RoomInfo, ServerMessage } from '@mech/shared';

/**
 * Where the multiplayer server is. `?server=host:port` in the address overrides it. When the game
 * is served by the dev or preview server (Vite), it's the same machine on port 2567; otherwise the
 * game server itself served this page, so it's the same address.
 */
export function serverAddress(): { ws: string; http: string } {
  const override = new URLSearchParams(location.search).get('server') ?? (import.meta.env.VITE_SERVER as string | undefined);
  const secure = location.protocol === 'https:';
  let host: string;
  if (override) host = override.replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  else if (location.port === '5173' || location.port === '4173') host = `${location.hostname}:2567`;
  else host = location.host;
  return { ws: `${secure ? 'wss' : 'ws'}://${host}/ws`, http: `${secure ? 'https' : 'http'}://${host}` };
}

type Listener = (msg: ServerMessage) => void;

/**
 * The connection to the multiplayer server. One at a time, shared by the online lobby and the
 * game. If it drops while in a room, it keeps trying to get back in (with the rejoin key the
 * server gave us) for a while.
 */
export class NetClient {
  private ws: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  /** Our player id, the room we're in, and the key to get back into it. */
  you = '';
  room: RoomInfo | null = null;
  rejoinKey = '';
  /** Round trip to the server (ms), measured every couple of seconds. */
  rtt = 0;
  connected = false;
  /** Gave up reconnecting (or never got in). */
  lost = false;
  private reconnecting = false;
  private reconnectUntil = 0;
  private pingTimer = 0;
  private closedByUs = false;
  /** While switching scenes: messages wait here instead of going to listeners. */
  private held: ServerMessage[] | null = null;

  /** Connects; resolves when the socket is open. */
  open(): Promise<void> {
    this.closedByUs = false;
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(serverAddress().ws);
      } catch (err) {
        reject(err);
        return;
      }
      this.ws = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        this.connected = true;
        this.lost = false;
        this.startPings();
        resolve();
      };
      ws.onmessage = (e) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(e.data)) as ServerMessage;
        } catch {
          return;
        }
        this.note(msg);
        if (this.held) this.held.push(msg);
        else for (const l of [...this.listeners]) l(msg);
      };
      ws.onclose = () => {
        this.connected = false;
        window.clearInterval(this.pingTimer);
        if (!opened) reject(new Error('Could not reach the game server.'));
        else this.dropped();
      };
    });
  }

  /** Keep messages back (e.g. the first snapshots while the game scene is being built)… */
  hold(): void {
    this.held ??= [];
  }

  /** …and hand them over. */
  release(): ServerMessage[] {
    const out = this.held ?? [];
    this.held = null;
    return out;
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Leaves the room (if in one) and closes the connection. */
  close(): void {
    this.closedByUs = true;
    if (this.room) this.send({ type: 'leave' });
    this.room = null;
    this.rejoinKey = '';
    window.clearInterval(this.pingTimer);
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }

  /** Leaves the room but keeps the connection (back to the online menu). */
  leaveRoom(): void {
    this.send({ type: 'leave' });
    this.room = null;
    this.rejoinKey = '';
  }

  get inRoom(): boolean {
    return this.room !== null;
  }

  get isHost(): boolean {
    return !!this.room?.players.find((p) => p.id === this.you)?.host;
  }

  private note(msg: ServerMessage): void {
    if (msg.type === 'joined') {
      this.you = msg.you;
      this.rejoinKey = msg.rejoinKey;
      this.room = msg.room;
      this.reconnecting = false;
      rememberRoom(msg.room.code, msg.rejoinKey);
    } else if (msg.type === 'room') this.room = msg.room;
    else if (msg.type === 'pong') this.rtt = this.rtt ? this.rtt * 0.7 + (performance.now() - msg.t) * 0.3 : performance.now() - msg.t;
  }

  private startPings(): void {
    window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: performance.now() }), 2000);
    this.send({ type: 'ping', t: performance.now() });
  }

  /** The connection dropped by itself: if we were in a room, try to get back in. */
  private dropped(): void {
    if (this.closedByUs || !this.room || !this.rejoinKey) {
      this.lost = true;
      for (const l of [...this.listeners]) l({ type: 'error', message: 'Lost the connection to the game server.' });
      return;
    }
    if (!this.reconnecting) {
      this.reconnecting = true;
      this.reconnectUntil = performance.now() + 60_000;
    }
    const code = this.room.code;
    const key = this.rejoinKey;
    const retry = () => {
      if (!this.reconnecting) return;
      if (performance.now() > this.reconnectUntil) {
        this.reconnecting = false;
        this.lost = true;
        this.room = null;
        for (const l of [...this.listeners]) l({ type: 'error', message: 'Lost the connection to the game server.' });
        return;
      }
      this.open()
        .then(() => this.send({ type: 'join', code, name: '', save: false, rejoin: key }))
        .catch(() => window.setTimeout(retry, 2000));
    };
    window.setTimeout(retry, 1000);
  }

  get isReconnecting(): boolean {
    return this.reconnecting;
  }
}

/** The one connection in use (kept across scenes). */
let current: NetClient | null = null;

export function netClient(): NetClient {
  if (!current) current = new NetClient();
  return current;
}

/** The last room joined in this tab, so a reload can get back into a match. */
function rememberRoom(code: string, key: string): void {
  try {
    sessionStorage.setItem('mech-arena-room', JSON.stringify({ code, key }));
  } catch {
    // fine
  }
}

export function rememberedRoom(): { code: string; key: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem('mech-arena-room') ?? 'null') as { code: string; key: string } | null;
  } catch {
    return null;
  }
}

export function forgetRoom(): void {
  try {
    sessionStorage.removeItem('mech-arena-room');
  } catch {
    // fine
  }
}

/** The Top 10 (empty when the server can't be reached). */
export async function fetchLeaderboard(): Promise<import('@mech/shared').LeaderboardRow[] | null> {
  try {
    const res = await fetch(`${serverAddress().http}/api/leaderboard`);
    return res.ok ? ((await res.json()) as import('@mech/shared').LeaderboardRow[]) : null;
  } catch {
    return null;
  }
}
