// WebSocket connection (binary protobuf) with auto-reconnect and server clock estimation.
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
    this.join = null;
    this.offset = 0; // serverTime - localTime, ms
    this.bestRtt = Infinity;
    this.retry = 0;
    this.closedByUser = false;
    this.pingTimer = null;
  }

  /** Server time in ms, estimated from local clock + offset. */
  serverNow() {
    return Date.now() + this.offset;
  }

  /** join: { room, name } */
  connect(join) {
    this.join = join;
    this.closedByUser = false;
    this.#open();
  }

  close() {
    this.closedByUser = true;
    clearInterval(this.pingTimer);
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
    this.#emit('status', 'connecting');

    ws.onopen = () => {
      this.retry = 0;
      this.bestRtt = Infinity;
      this.#emit('status', 'online');
      // A burst of pings for a good initial clock estimate, then periodic refresh.
      for (let i = 0; i < 5; i++) setTimeout(() => this.#ping(), i * 150);
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.#ping(), 15_000);
      this.send('join', this.join);
    };

    ws.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      const msg = decodeServer(new Uint8Array(e.data));
      if (!msg?.case) return;
      if (msg.case === 'pong') return this.#onPong(msg.value);
      this.#emit('message', msg);
    };

    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closedByUser) return;
      this.#emit('status', 'offline');
      const delay = Math.min(1000 * 2 ** this.retry, 10_000);
      this.retry++;
      setTimeout(() => this.#open(), delay);
    };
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
