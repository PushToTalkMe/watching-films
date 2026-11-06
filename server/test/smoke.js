// Smoke test: E2E crypto + two clients in a room (chat, reactions, source, playback).
// Run with the server started: npm run test -w server
import { Action, SystemNotice_Kind, decodeServer, encodeClient } from 'shared';
import { fromBase64Url, newRoom, openRoom } from 'shared/crypto';

const URL = process.env.WS_URL || 'ws://localhost:3001/ws';

function assert(cond, text) {
  if (!cond) throw new Error(`FAIL: ${text}`);
  console.log(`ok - ${text}`);
}

async function rejects(promise) {
  try {
    await promise;
    return false;
  } catch {
    return true;
  }
}

const contains = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'utf8'));

// ---------- Crypto ----------

const { code, ownerSecret } = await newRoom();
const ka = await openRoom(code);
const kb = await openRoom(code);
const other = await openRoom((await newRoom()).code);
assert(code.length === 38 && ka.roomId === kb.roomId && ka.roomId !== other.roomId, 'room id derived from code');
assert(!code.includes(ka.roomId.split('.')[0]) && !ka.roomId.includes(code), 'room id differs from the secret code');
assert(!code.includes(ownerSecret), 'owner secret is not part of the code');

const blob = await ka.encrypt('chat', 'секрет 🔥');
assert((await kb.decrypt('chat', blob)) === 'секрет 🔥', 'encrypt/decrypt roundtrip between participants');
assert(!contains(blob, 'секрет'), 'ciphertext does not contain plaintext');
assert(await rejects(other.decrypt('chat', blob)), 'other room key cannot decrypt');
assert(await rejects(kb.decrypt('name', blob)), 'blob is bound to its field');
const tampered = blob.slice();
tampered[tampered.length - 1] ^= 1;
assert(await rejects(kb.decrypt('chat', tampered)), 'tampered ciphertext rejected');
const [b1, b2] = [await ka.encrypt('chat', 'a'), await ka.encrypt('chat', 'abcdefghij')];
assert(b1.length === b2.length, 'length padded to blocks');
assert((await ka.encrypt('chat', 'x')).some((v, i) => v !== b1[i]), 'random IV per message');
assert((await ka.tag('🔥')) === (await kb.tag('🔥')) && (await ka.tag('🔥')) !== (await ka.tag('❤️')), 'reaction tags deterministic');

// ---------- Server ----------

function client(name) {
  const ws = new WebSocket(URL);
  ws.binaryType = 'arraybuffer';
  const inbox = [];
  const waiters = [];
  const raw = [];
  ws.onmessage = (e) => {
    raw.push(new Uint8Array(e.data));
    const msg = decodeServer(new Uint8Array(e.data));
    const i = waiters.findIndex((w) => w.kind === msg.case);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg.value);
    else inbox.push(msg);
  };
  return {
    raw,
    ready: new Promise((r) => (ws.onopen = r)),
    closed: new Promise((r) => (ws.onclose = r)),
    send: (kind, value) => ws.send(encodeClient(kind, value)),
    next(kind, timeout = 2000) {
      const i = inbox.findIndex((m) => m.case === kind);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0].value);
      return new Promise((resolve, reject) => {
        const waiter = { kind, resolve };
        waiters.push(waiter);
        setTimeout(() => {
          // Drop the expired waiter, or it would swallow a later message.
          const j = waiters.indexOf(waiter);
          if (j < 0) return;
          waiters.splice(j, 1);
          reject(new Error(`${name}: timeout waiting for ${kind}`));
        }, timeout);
      });
    },
    close: () => ws.close(),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Run the server with the same ACCESS_PASSWORD to cover the access check.
// Note: the last check brute-forces the password and blocks this IP for a minute,
// so re-running within that minute needs a server restart.
const PASSWORD = process.env.ACCESS_PASSWORD || '';
let token = '';

if (PASSWORD) {
  const x = client('x');
  await x.ready;
  x.send('join', { room: ka.roomId, name: await ka.encrypt('name', 'X'), clientId: 'x-client-0001' });
  assert((await x.next('error')).code === 'auth_required', 'join rejected before access check');
  x.send('auth', { password: 'wrong-password' });
  const bad = await x.next('auth');
  assert(!bad.ok && bad.required && bad.error === 'wrong_password', 'wrong password rejected');
  x.send('auth', { password: PASSWORD });
  const good = await x.next('auth');
  assert(good.ok && good.token && good.token !== PASSWORD, 'password accepted, token issued');
  token = good.token;
  x.close();
} else {
  const x = client('x');
  await x.ready;
  x.send('auth', {});
  const r = await x.next('auth');
  assert(r.ok && !r.required, 'no access password configured: auth not required');
  x.close();
}

const a = client('alice');
const b = client('bob');
await Promise.all([a.ready, b.ready]);
if (PASSWORD) {
  for (const c of [a, b]) c.send('auth', { token });
  assert((await a.next('auth')).ok && (await b.next('auth')).ok, 'stored token works on a new connection');
}

a.send('ping', { ct: 123 });
const pong = await a.next('pong');
assert(pong.ct === 123 && pong.st > 0, 'ping/pong with server time');

a.send('join', {
  room: ka.roomId,
  name: await ka.encrypt('name', 'Alice'),
  clientId: 'alice-client-0001',
  ownerProof: fromBase64Url(ownerSecret),
});
const ja = await a.next('joined');
const aliceId = ja.you.id;
assert(/^[A-Za-z0-9_-]{16}$/.test(aliceId) && aliceId !== 'alice-client-0001' && ja.users.length === 1, 'alice joined; public id derived from her secret');
assert(ja.you.owner && ja.users[0].owner, 'creator with owner secret is the owner');
assert((await ka.decrypt('name', ja.you.name)) === 'Alice', 'name comes back encrypted and decrypts');

// Bob tries a made-up owner secret: joins as a regular guest.
b.send('join', {
  room: kb.roomId,
  name: await kb.encrypt('name', 'Bob'),
  clientId: 'bob-client-0002',
  ownerProof: crypto.getRandomValues(new Uint8Array(32)),
});
const jb = await b.next('joined');
assert(jb.users.length === 2 && jb.known.length === 2, 'bob joined, sees 2 users');
assert(!jb.you.owner, 'a wrong owner secret gives no ownership');
const ua = await a.next('users');
const bobId = jb.you.id;
const bobName = await ka.decrypt('name', ua.users.find((u) => u.id === bobId).name);
assert(bobName === 'Bob', 'alice decrypts bob name');
const sys = await a.next('system');
assert(sys.kind === SystemNotice_Kind.JOIN && sys.userId === bobId, 'join notice carries only user id');

b.send('chat', { text: await kb.encrypt('chat', 'привет, тайное сообщение') });
const ca = await a.next('chat');
await b.next('chat');
assert((await ka.decrypt('chat', ca.text)) === 'привет, тайное сообщение' && ca.from === bobId, 'encrypted chat delivered');

const tag = await ka.tag('🔥');
a.send('react', { messageId: ca.id, tag, emoji: await ka.encrypt('emoji', '🔥') });
const ra = await b.next('reaction');
await a.next('reaction');
assert(ra.reactions[0].tag === tag && (await kb.decrypt('emoji', ra.reactions[0].emoji)) === '🔥', 'encrypted reaction added');

b.send('react', { messageId: ca.id, tag: await kb.tag('🔥'), emoji: await kb.encrypt('emoji', '🔥') });
const rb = await a.next('reaction');
await b.next('reaction');
assert(rb.reactions.length === 1 && rb.reactions[0].userIds.length === 2, 'same emoji groups by tag');

a.send('react', { messageId: ca.id, tag, emoji: await ka.encrypt('emoji', '🔥') });
const rc = await b.next('reaction');
await a.next('reaction');
assert(rc.reactions[0].userIds.join() === bobId, 'reaction toggled off');

const movie = { url: 'https://drive.google.com/file/d/SECRETFILEID1234567890/view', title: 'Секретный фильм' };
b.send('source', { source: await kb.encryptJson('source', { url: 'https://example.com/x.mp4', title: 'x' }) });
assert((await b.next('error')).code === 'owner_only_source', 'guest cannot choose the movie');

// A forged commitment (own secret) lands in a separate, empty room — no takeover.
const forger = client('forger');
await forger.ready;
if (PASSWORD) {
  forger.send('auth', { token });
  await forger.next('auth');
}
const fakeSecret = crypto.getRandomValues(new Uint8Array(32));
const fakeCommitment = new Uint8Array(await crypto.subtle.digest('SHA-256', fakeSecret)).subarray(0, 12);
const forgedRoom = `${ka.roomId.split('.')[0]}.${Buffer.from(fakeCommitment).toString('base64url')}`;
forger.send('join', { room: forgedRoom, name: await ka.encrypt('name', 'F'), clientId: 'forger-0003', ownerProof: fakeSecret });
const jf = await forger.next('joined');
assert(jf.you.owner && jf.users.length === 1 && jf.history.length === 0, 'forged commitment = separate empty room');
forger.close();

a.send('source', { source: await ka.encryptJson('source', movie) });
const sb = await b.next('playback');
await a.next('playback');
assert(sb.action === Action.SOURCE && (await kb.decryptJson('source', sb.playback.source)).title === movie.title, 'encrypted source broadcast');

a.send('control', { action: Action.PLAY, pos: 10 });
const pb = await b.next('playback');
await a.next('playback');
assert(pb.playback.playing && pb.playback.pos === 10 && pb.by === aliceId, 'play broadcast');

b.send('control', { action: Action.PAUSE, pos: 12 });
const gp = await a.next('playback');
await b.next('playback');
assert(!gp.playback.playing && gp.playback.pos === 12 && gp.by === bobId, 'guest can pause for everyone');
b.send('control', { action: Action.PLAY, pos: 12 });
const gr = await a.next('playback');
await b.next('playback');
assert(gr.playback.playing && gr.by === bobId, 'guest can resume for everyone');
b.send('control', { action: Action.SEEK, pos: 100 });
assert((await b.next('error')).code === 'owner_only_control', 'guest cannot seek');

a.send('control', { action: Action.SEEK, pos: 42.5 });
const sk = await b.next('playback');
await a.next('playback');
assert(sk.action === Action.SEEK && sk.playback.pos === 42.5 && sk.playback.playing, 'seek broadcast');

// ---------- Clearing the chat history ----------
b.send('clearHistory', {});
assert((await b.next('error')).code === 'owner_only_clear', 'guest cannot clear the history');
a.send('clearHistory', {});
const hc = await b.next('historyCleared');
await a.next('historyCleared');
assert(hc.by === aliceId, 'creator clears the history for everyone');
const peek = client('peek');
await peek.ready;
if (PASSWORD) {
  peek.send('auth', { token });
  await peek.next('auth');
}
peek.send('join', { room: ka.roomId, name: await ka.encrypt('name', 'P'), clientId: 'peek-client-0005' });
assert((await peek.next('joined')).history.length === 0, 'cleared history is gone from the server');
await a.next('users');
await a.next('system');
peek.close();
await a.next('users', 13000); // "left" after the reconnect grace period
await a.next('system', 1000);

// ---------- One-time invites ----------
b.send('createInvite', {});
assert((await b.next('error')).code === 'owner_only_invite', 'only the creator can make invites');

a.send('createInvite', {});
const inv = await a.next('invite');
assert(/^[A-Za-z0-9_-]{22}$/.test(inv.token) && inv.expiresAt > Date.now(), 'creator gets an invite token');

if (PASSWORD) {
  // Guest with the invite: no password, access limited to this room.
  const g = client('guest');
  await g.ready;
  g.send('auth', { invite: inv.token });
  const ga = await g.next('auth');
  assert(ga.ok && ga.room === ka.roomId && ga.token.startsWith('g.'), 'invite grants access to its room without password');
  g.send('join', { room: other.roomId, name: await other.encrypt('name', 'G'), clientId: 'guest-0004' });
  assert((await g.next('error')).code === 'room_only', 'invite guest cannot enter another room');
  g.send('join', { room: ka.roomId, name: await ka.encrypt('name', 'Гость'), clientId: 'guest-0004' });
  const gj = await g.next('joined');
  assert(!gj.you.owner && gj.users.length === 3, 'invite guest joins the room as a viewer');
  await a.next('users');
  await a.next('system');
  g.close();
  // "Left" is announced after the reconnect grace period (10 s).
  await a.next('users', 13000);
  await a.next('system', 1000);

  // The same link a second time: burnt.
  const h = client('reuse');
  await h.ready;
  h.send('auth', { invite: inv.token });
  const ha = await h.next('auth');
  assert(!ha.ok && ha.error === 'invite_invalid', 'invite works only once');

  // Reconnect / reload with the guest session token keeps access to that room only.
  h.send('auth', { token: ga.token });
  const hb = await h.next('auth');
  assert(hb.ok && hb.room === ka.roomId, 'guest session token survives reconnects');
  h.send('auth', { token: `${ga.token.slice(0, -2)}xx` });
  assert(!(await h.next('auth')).ok, 'tampered guest token rejected');
  h.close();
}

b.send('chat', { text: new Uint8Array(0) });
b.send('ping', { ct: 1 });
await b.next('pong');
assert(!(await a.next('chat', 200).then(() => true).catch(() => false)), 'empty chat blob ignored');

const wire = [...a.raw, ...b.raw];
const leaks = ['Alice', 'Bob', 'тайное', 'Секретный', 'SECRETFILEID', '🔥'].filter((s) => wire.some((m) => contains(m, s)));
assert(leaks.length === 0, `no plaintext on the wire${leaks.length ? ` (leaked: ${leaks})` : ''}`);

// ---------- Reconnects ----------
const quiet = (c, kind, ms = 700) => c.next(kind, ms).then(() => false).catch(() => true);
const bobJoin = async (c) => {
  if (PASSWORD) {
    c.send('auth', { token });
    await c.next('auth');
  }
  c.send('join', { room: kb.roomId, name: await kb.encrypt('name', 'Bob'), clientId: 'bob-client-0002' });
  return c.next('joined');
};

// Network switch: Bob reconnects while the server still holds his old (half-open) connection.
const bob2 = client('bob-2');
await bob2.ready;
const jb2 = await bobJoin(bob2);
const staleClosed = await Promise.race([b.closed.then(() => true), sleep(2000).then(() => false)]);
assert(jb2.you.id === bobId, 'reconnect keeps the same user id');
assert(staleClosed, 'new connection replaces (closes) the stale one');
await a.next('users');
assert(await quiet(a, 'system'), 'stale replacement is silent for the others');

// Connection drops, Bob is back within the grace period: no "left" / "joined".
bob2.close();
await sleep(1000);
const bob3 = client('bob-3');
await bob3.ready;
await bobJoin(bob3);
await a.next('users');
assert(await quiet(a, 'system', 11000), 'quick reconnect within 10 s is invisible to the others');

bob3.close();
const left = await a.next('users', 13000);
const bye = await a.next('system', 1000);
assert(left.users.length === 1 && bye.kind === SystemNotice_Kind.LEAVE && bye.userId === bobId, 'alice notified when bob really leaves');

a.close();

if (PASSWORD) {
  // One failure already counted above; four more reach the limit of five per minute.
  const z = client('z');
  await z.ready;
  for (let i = 0; i < 4; i++) {
    z.send('auth', { password: `guess-${i}` });
    await z.next('auth');
  }
  z.send('auth', { password: PASSWORD });
  const blocked = await z.next('auth');
  assert(!blocked.ok && blocked.error === 'too_many_attempts', 'brute force blocked after 5 failures');
  z.close();
}

console.log('\nall passed');
