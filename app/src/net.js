// WebSocket connection (binary protobuf): access check, room join, auto-reconnect and
// server clock estimation. On every (re)connect it re-authenticates with the stored token
// and re-joins the current room, if any.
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

export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.token = '';
    this.authed = false;
    this.join = null; // { room, name, clientId } while in a room
    this.offset = 0; // serverTime - localTime, ms
    this.bestRtt = Infinity;
    this.retry = 0;
    this.pingTimer = null;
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
    this.retry = 0;
    this.ws?.close();
  }

  /** send('chat', { text }) — kind is a ClientMessage oneof case. */
  send(kind, value) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(encodeClient(kind, value));
      return true;
    }
    return false;
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  #open() {
    const ws = new WebSocket(WS_URL);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.authed = false;
    this.#emit('status', 'connecting');

    ws.onopen = () => {
      this.retry = 0;
      this.bestRtt = Infinity;
      this.#emit('status', 'online');
      // A burst of pings for a good initial clock estimate, then periodic refresh.
      for (let i = 0; i < 5; i++) setTimeout(() => this.#ping(), i * 150);
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.#ping(), 15_000);
      this.send('auth', { token: this.token, invite: this.invite });
    };

    ws.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      const msg = decodeServer(new Uint8Array(e.data));
      if (!msg?.case) return;
      if (msg.case === 'pong') return this.#onPong(msg.value);
      if (msg.case === 'auth') return this.#onAuth(msg.value);
      this.#emit('message', msg);
    };

    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.ws !== ws) return;
      this.authed = false;
      this.#emit('status', 'offline');
      const delay = this.retry === 0 ? 0 : Math.min(1000 * 2 ** (this.retry - 1), 10_000);
      this.retry++;
      setTimeout(() => this.#open(), delay);
    };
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
