// WebSocket connection (binary protobuf): access check, room join, server clock estimation
// and resilient auto-reconnect. On every (re)connect it re-authenticates with the stored
// token and re-joins the current room, so a network blip is invisible to the user.
import { isTauri } from '@tauri-apps/api/core';
import { decodeServer, encodeClient } from 'shared';

// Dev (browser or `tauri dev`): same origin, Vite proxies /ws to the server.
// Built desktop/mobile app: the page is served from tauri.localhost, so the server
// address must come from VITE_WS_URL (falls back to a local server for testing).
const WS_URL =
  import.meta.env.VITE_WS_URL ||
  (isTauri() && !import.meta.env.DEV
    ? 'ws://127.0.0.1:3001/ws'
    : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);

// Liveness. Browsers don't expose protocol pings to JS, so the client pings at the app level
// and treats a silent connection as dead: after a Wi-Fi ↔ LTE switch the old TCP connection
// often dies without any close event for minutes.
const PING_INTERVAL_MS = 10_000;
const STALE_AFTER_MS = 25_000; // no message at all for this long → reconnect
const CONNECT_TIMEOUT_MS = 8_000; // a connection attempt hanging this long → retry
const PROBE_TIMEOUT_MS = 4_000; // after a network change, an answer is expected this fast
// Exponential backoff: first retry immediately, then ~0.5 s, 1 s, 2 s, 4 s, 8 s … ≤ 15 s,
// with jitter so clients don't stampede a restarted server.
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 15_000;

export function backoffDelay(attempt) {
  if (attempt === 0) return 0;
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
  return base / 2 + Math.random() * (base / 2);
}

export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.started = false;
    this.token = '';
    this.invite = '';
    this.authed = false;
    this.join = null; // { room, name, clientId } while in a room
    this.offset = 0; // serverTime - localTime, ms
    this.bestRtt = Infinity;
    this.attempt = 0;
    this.lastSeen = 0;
    this.timers = { retry: null, ping: null, connect: null, probe: null };

    // Network changed or the app came back to the foreground: check the connection now
    // instead of waiting for the next heartbeat.
    addEventListener('online', () => this.reconnectNow());
    addEventListener('pageshow', () => this.probe());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.probe());
    navigator.connection?.addEventListener?.('change', () => this.probe());
  }

  /** Server time in ms, estimated from local clock + offset. */
  serverNow() {
    return Date.now() + this.offset;
  }

  /**
   * Opens the connection. `token` is a previously issued access token (may be empty);
   * `invite` is a one-time invite, sent only with the first auth attempt.
   */
  start(token, invite = '') {
    this.started = true;
    this.token = token || '';
    this.invite = invite;
    this.#open();
  }

  /** Sends the access password (the server answers with an 'auth' event). */
  login(password) {
    return this.send('auth', { password });
  }

  /** Redeems a one-time invite (the server answers with an 'auth' event). */
  redeem(invite) {
    return this.send('auth', { invite });
  }

  enterRoom(join) {
    this.join = join;
    if (this.authed) this.send('join', join);
  }

  /** The server has no "leave" message: leaving = a fresh connection without a room. */
  leaveRoom() {
    this.join = null;
    this.attempt = 0;
    this.#drop();
  }

  /** send('chat', { text }) — kind is a ClientMessage oneof case. */
  send(kind, value) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(encodeClient(kind, value));
      return true;
    }
    return false;
  }

  /** Reconnects right away (skipping the backoff) unless the connection is healthy. */
  reconnectNow() {
    if (!this.started || this.ws?.readyState === WebSocket.OPEN) return;
    this.attempt = 0;
    this.#drop();
  }

  /** Verifies a seemingly open connection with a ping; drops it if no answer comes quickly. */
  probe() {
    if (!this.started) return;
    if (this.ws?.readyState !== WebSocket.OPEN) return this.reconnectNow();
    const sentAt = Date.now();
    this.#ping();
    clearTimeout(this.timers.probe);
    this.timers.probe = setTimeout(() => {
      if (this.lastSeen < sentAt) {
        this.attempt = 0;
        this.#drop();
      }
    }, PROBE_TIMEOUT_MS);
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  #clearTimers() {
    for (const k of Object.keys(this.timers)) {
      clearTimeout(this.timers[k]);
      clearInterval(this.timers[k]);
      this.timers[k] = null;
    }
  }

  #open() {
    this.#clearTimers();
    const ws = new WebSocket(WS_URL);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.authed = false;
    this.#emit('status', 'connecting');

    this.timers.connect = setTimeout(() => {
      if (this.ws === ws && ws.readyState !== WebSocket.OPEN) this.#drop();
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      clearTimeout(this.timers.connect);
      this.attempt = 0;
      this.bestRtt = Infinity;
      this.lastSeen = Date.now();
      this.#emit('status', 'online');
      // A burst of pings for a good initial clock estimate, then the heartbeat.
      for (let i = 0; i < 5; i++) setTimeout(() => this.ws === ws && this.#ping(), i * 150);
      this.timers.ping = setInterval(() => {
        if (Date.now() - this.lastSeen > STALE_AFTER_MS) this.#drop();
        else this.#ping();
      }, PING_INTERVAL_MS);
      this.send('auth', { token: this.token, invite: this.invite });
    };

    ws.onmessage = (e) => {
      this.lastSeen = Date.now();
      if (!(e.data instanceof ArrayBuffer)) return;
      const msg = decodeServer(new Uint8Array(e.data));
      if (!msg?.case) return;
      if (msg.case === 'pong') return this.#onPong(msg.value);
      if (msg.case === 'auth') return this.#onAuth(msg.value);
      this.#emit('message', msg);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return; // already replaced by #drop()
      this.ws = null;
      this.#lost();
    };
  }

  /**
   * Abandons the current connection without waiting for the closing handshake (on a dead
   * network close() can take minutes to report) and schedules the next attempt.
   */
  #drop() {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close(4000, 'reconnect');
      } catch {}
    }
    this.#lost();
  }

  #lost() {
    this.#clearTimers();
    this.authed = false;
    this.#emit('status', 'offline');
    const delay = backoffDelay(this.attempt);
    this.attempt++;
    this.timers.retry = setTimeout(() => this.#open(), delay);
  }

  #onAuth(result) {
    this.invite = ''; // one-time: either redeemed now or useless
    if (result.ok) {
      this.authed = true;
      if (result.token) this.token = result.token;
      if (this.join) this.send('join', this.join);
    } else {
      this.token = '';
    }
    this.#emit('auth', result);
  }

  #ping() {
    this.send('ping', { ct: Date.now() });
  }

  #onPong({ ct, st }) {
    const now = Date.now();
    const rtt = now - ct;
    // Samples with lower RTT are more accurate; let old estimates decay slowly.
    if (rtt <= this.bestRtt * 1.2) {
      this.bestRtt = Math.min(this.bestRtt, rtt);
      this.offset = st - (ct + rtt / 2);
    } else {
      this.bestRtt *= 1.1;
    }
  }
}
