// Smoke test: two clients join a room, chat, set a source and control playback.
// Run with the server started: npm run test -w server
import { Action, decodeServer, encodeClient } from 'shared';

const URL = process.env.WS_URL || 'ws://localhost:3001/ws';
const room = `test${Date.now()}`;

function client(name) {
  const ws = new WebSocket(URL);
  ws.binaryType = 'arraybuffer';
  const inbox = [];
  const waiters = [];
  ws.onmessage = (e) => {
    const msg = decodeServer(new Uint8Array(e.data));
    const i = waiters.findIndex((w) => w.kind === msg.case);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg.value);
    else inbox.push(msg);
  };
  return {
    ready: new Promise((r) => (ws.onopen = r)),
    send: (kind, value) => ws.send(encodeClient(kind, value)),
    next(kind, timeout = 2000) {
      const i = inbox.findIndex((m) => m.case === kind);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0].value);
      return new Promise((resolve, reject) => {
        waiters.push({ kind, resolve });
        setTimeout(() => reject(new Error(`${name}: timeout waiting for ${kind}`)), timeout);
      });
    },
    close: () => ws.close(),
  };
}

function assert(cond, text) {
  if (!cond) throw new Error(`FAIL: ${text}`);
  console.log(`ok - ${text}`);
}

const a = client('alice');
const b = client('bob');
await Promise.all([a.ready, b.ready]);

a.send('ping', { ct: 123 });
const pong = await a.next('pong');
assert(pong.ct === 123 && pong.st > 0, 'ping/pong with server time');

a.send('join', { room, name: 'Alice' });
const ja = await a.next('joined');
assert(ja.you.name === 'Alice' && ja.users.length === 1, 'alice joined');

b.send('join', { room, name: 'Bob' });
const jb = await b.next('joined');
assert(jb.users.length === 2, 'bob joined, sees 2 users');
const ua = await a.next('users');
assert(ua.users.length === 2, 'alice notified about bob');

b.send('chat', { text: 'привет' });
const ca = await a.next('chat');
const cb = await b.next('chat');
assert(ca.text === 'привет' && cb.name === 'Bob', 'chat delivered to everyone');

a.send('source', { url: 'https://example.com/movie.mp4' });
const sb = await b.next('playback');
assert(sb.action === Action.SOURCE && sb.playback.src.endsWith('movie.mp4'), 'source broadcast');
await a.next('playback');

a.send('control', { action: Action.PLAY, pos: 10 });
const pb = await b.next('playback');
assert(pb.playback.playing && pb.playback.pos === 10 && pb.by === 'Alice', 'play broadcast');
await a.next('playback');

b.send('control', { action: Action.SEEK, pos: 42.5 });
const sk = await a.next('playback');
assert(sk.action === Action.SEEK && sk.playback.pos === 42.5 && sk.playback.playing, 'seek broadcast');

b.send('source', { url: 'not a link' });
const err = await b.next('error');
assert(err.msg.length > 0, 'invalid source rejected');

b.close();
const left = await a.next('users');
assert(left.users.length === 1, 'alice notified when bob leaves');

a.close();
console.log('\nall passed');
