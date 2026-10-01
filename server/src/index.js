import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { Action, SystemNotice_Kind, decodeClient, encodeServer } from 'shared';

// uWebSockets.js v20.71.0 ships a broken ESM wrapper (imports a missing ./index.js),
// so load the CommonJS entry directly.
const uWS = createRequire(import.meta.url)('uWebSockets.js');

const PORT = Number(process.env.PORT) || 3001;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || '';
// App-wide access password. Empty = no password (development).
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || '';
// Set when running behind a reverse proxy, so the client IP comes from X-Forwarded-For.
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

// Devices store this token instead of the password. Changing ACCESS_PASSWORD revokes all tokens.
const ACCESS_TOKEN = ACCESS_PASSWORD
  ? createHmac('sha256', ACCESS_PASSWORD).update('pushtowatch-access-v1').digest('base64url')
  : '';
const AUTH_MAX_FAILURES = 5;
const AUTH_WINDOW_MS = 60 * 1000;
const authFailures = new Map(); // ip -> { count, resetAt }

// Constant-time comparison (hashing first makes lengths equal).
function safeEqual(a, b) {
  const h = (s) => createHash('sha256').update(String(s)).digest();
  return timingSafeEqual(h(a), h(b));
}

function authBlocked(ip) {
  const f = authFailures.get(ip);
  if (!f) return false;
  if (Date.now() > f.resetAt) {
    authFailures.delete(ip);
    return false;
  }
  return f.count >= AUTH_MAX_FAILURES;
}

function authFailed(ip) {
  const f = authFailures.get(ip);
  if (!f || Date.now() > f.resetAt) authFailures.set(ip, { count: 1, resetAt: Date.now() + AUTH_WINDOW_MS });
  else f.count++;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of authFailures) if (now > f.resetAt) authFailures.delete(ip);
}, AUTH_WINDOW_MS);

// Content is end-to-end encrypted by clients: the server only sees opaque blobs and
// enforces size limits. Playback control stays plaintext (see proto/room.proto).
const MAX_NAME_BYTES = 256;
const MAX_TEXT_BYTES = 4096;
const MAX_SOURCE_BYTES = 2048;
const MAX_EMOJI_BYTES = 128;
const MAX_HISTORY = 50;
const MAX_KNOWN_USERS = 200;
const MAX_REACTIONS_PER_MESSAGE = 20;
// "<16-char id>.<16-char owner commitment>", see shared/crypto.js
const ROOM_ID_RE = /^[a-zA-Z0-9_-]{16}\.([a-zA-Z0-9_-]{16})$/;
const OWNER_SECRET_BYTES = 32;
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const TAG_RE = /^[a-zA-Z0-9_-]{16,64}$/;
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

const isBlob = (b, max) => b instanceof Uint8Array && b.length > 0 && b.length <= max;

/**
 * Room state lives only in memory.
 * playback: { source, playing, pos, at } — pos is seconds at server time `at` (ms).
 * members: Set of per-socket user data ({ id, name }); never holds the socket itself,
 * because touching a closed uWS socket throws.
 * known: Map userId -> encrypted name, so clients can name authors of old messages.
 */
const rooms = new Map();

function getRoom(id) {
  let room = rooms.get(id);
  if (!room) {
    room = {
      id,
      topic: `room:${id}`,
      members: new Set(),
      known: new Map(),
      history: [],
      playback: { source: new Uint8Array(), playing: false, pos: 0, at: Date.now() },
      cleanupTimer: null,
    };
    rooms.set(id, room);
  }
  clearTimeout(room.cleanupTimer);
  room.cleanupTimer = null;
  return room;
}

function currentPos(pb, now = Date.now()) {
  return pb.playing ? pb.pos + (now - pb.at) / 1000 : pb.pos;
}

function userList(room) {
  return [...room.members].map(({ id, name, owner }) => ({ id, name, owner }));
}

/**
 * The room creator proves ownership with the secret whose SHA-256 prefix is embedded in
 * the room id. Stateless: works after the room was cleaned up or the server restarted.
 */
function isOwnerProof(roomId, proof) {
  if (!(proof instanceof Uint8Array) || proof.length !== OWNER_SECRET_BYTES) return false;
  const commitment = Buffer.from(roomId.match(ROOM_ID_RE)[1], 'base64url');
  const digest = createHash('sha256').update(proof).digest().subarray(0, commitment.length);
  return timingSafeEqual(digest, commitment);
}

function remember(room, id, name) {
  room.known.delete(id);
  room.known.set(id, name);
  if (room.known.size > MAX_KNOWN_USERS) room.known.delete(room.known.keys().next().value);
}

// History entry: { id, from, text, ts, reactions: Map<tag, { emoji, users: Set<userId> }> }
function wireReactions(entry) {
  return [...entry.reactions].map(([tag, r]) => ({ tag, emoji: r.emoji, userIds: [...r.users] }));
}

function wireMessage(entry) {
  return { ...entry, reactions: wireReactions(entry) };
}

const app = uWS.App();

const send = (ws, kind, value) => ws.send(encodeServer(kind, value), true);
const publish = (room, kind, value) => app.publish(room.topic, encodeServer(kind, value), true);
// ws.publish skips the sender itself.
const publishOthers = (ws, room, kind, value) => ws.publish(room.topic, encodeServer(kind, value), true);

function handleMessage(ws, msg) {
  const data = ws.getUserData();

  // Clock sync is allowed before joining.
  if (msg.case === 'ping') {
    send(ws, 'pong', { ct: msg.value.ct, st: Date.now() });
    return;
  }

  if (msg.case === 'auth') {
    if (!ACCESS_PASSWORD) {
      data.authed = true;
      return send(ws, 'auth', { ok: true, required: false });
    }
    if (authBlocked(data.ip)) {
      return send(ws, 'auth', { ok: false, required: true, error: 'Слишком много попыток. Подождите минуту' });
    }
    const { password, token } = msg.value;
    if (!password && !token) return send(ws, 'auth', { ok: false, required: true });
    const ok = token ? safeEqual(token, ACCESS_TOKEN) : safeEqual(password, ACCESS_PASSWORD);
    if (ok) {
      data.authed = true;
      return send(ws, 'auth', { ok: true, required: true, token: ACCESS_TOKEN });
    }
    authFailed(data.ip);
    return send(ws, 'auth', { ok: false, required: true, error: password ? 'Неверный пароль' : '' });
  }

  if (msg.case === 'join') {
    if (data.room) return;
    if (!data.authed) return send(ws, 'error', { msg: 'Нужен пароль доступа' });
    const { room: roomId, name, clientId, ownerProof } = msg.value;
    if (!ROOM_ID_RE.test(roomId)) return send(ws, 'error', { msg: 'Некорректный код комнаты' });
    if (!isBlob(name, MAX_NAME_BYTES)) return send(ws, 'error', { msg: 'Некорректное имя' });

    const room = getRoom(roomId);
    const idTaken = [...room.members].some((m) => m.id === clientId);
    data.room = room;
    data.id = CLIENT_ID_RE.test(clientId) && !idTaken ? clientId : randomUUID();
    data.name = name;
    data.owner = isOwnerProof(roomId, ownerProof);
    room.members.add(data);
    remember(room, data.id, name);
    ws.subscribe(room.topic);

    send(ws, 'joined', {
      you: { id: data.id, name, owner: data.owner },
      users: userList(room),
      history: room.history.map(wireMessage),
      playback: room.playback,
      known: [...room.known].map(([id, n]) => ({ id, name: n })),
      googleApiKey: GOOGLE_API_KEY,
    });
    publishOthers(ws, room, 'users', { users: userList(room) });
    publishOthers(ws, room, 'system', { kind: SystemNotice_Kind.JOIN, userId: data.id, ts: Date.now() });
    return;
  }

  const room = data.room;
  if (!room) return;

  switch (msg.case) {
    case 'chat': {
      const { text } = msg.value;
      if (!isBlob(text, MAX_TEXT_BYTES)) return;
      const entry = { id: randomUUID(), from: data.id, text, ts: Date.now(), reactions: new Map() };
      room.history.push(entry);
      if (room.history.length > MAX_HISTORY) room.history.shift();
      publish(room, 'chat', wireMessage(entry));
      return;
    }

    case 'react': {
      const { messageId, tag, emoji } = msg.value;
      if (!TAG_RE.test(tag) || !isBlob(emoji, MAX_EMOJI_BYTES)) return;
      const entry = room.history.find((m) => m.id === messageId);
      if (!entry) return;
      let r = entry.reactions.get(tag);
      if (r?.users.has(data.id)) {
        r.users.delete(data.id);
        if (r.users.size === 0) entry.reactions.delete(tag);
      } else {
        if (!r) {
          if (entry.reactions.size >= MAX_REACTIONS_PER_MESSAGE) return;
          r = { emoji, users: new Set() };
          entry.reactions.set(tag, r);
        }
        r.users.add(data.id);
      }
      publish(room, 'reaction', { messageId, reactions: wireReactions(entry) });
      return;
    }

    case 'source': {
      if (!data.owner) return send(ws, 'error', { msg: 'Выбирать фильм может только создатель комнаты' });
      const { source } = msg.value;
      if (!isBlob(source, MAX_SOURCE_BYTES)) return send(ws, 'error', { msg: 'Некорректный источник' });
      room.playback = { source, playing: false, pos: 0, at: Date.now() };
      publish(room, 'playback', { playback: room.playback, by: data.id, action: Action.SOURCE });
      return;
    }

    case 'control': {
      if (!data.owner) return send(ws, 'error', { msg: 'Управлять просмотром может только создатель комнаты' });
      const { action, pos } = msg.value;
      if (action !== Action.PLAY && action !== Action.PAUSE && action !== Action.SEEK) return;
      const pb = room.playback;
      if (!pb.source.length) return;
      const now = Date.now();
      pb.pos = Number.isFinite(pos) && pos >= 0 ? pos : currentPos(pb, now);
      pb.at = now;
      if (action === Action.PLAY) pb.playing = true;
      if (action === Action.PAUSE) pb.playing = false;
      publish(room, 'playback', { playback: pb, by: data.id, action });
      return;
    }
  }
}

app.ws('/ws', {
  compression: uWS.DISABLED,
  maxPayloadLength: 16 * 1024,
  idleTimeout: 60,
  sendPingsAutomatically: true,

  upgrade: (res, req, context) => {
    const forwarded = TRUST_PROXY ? req.getHeader('x-forwarded-for').split(',')[0].trim() : '';
    const ip = forwarded || Buffer.from(res.getRemoteAddressAsText()).toString();
    res.upgrade(
      { ip, authed: !ACCESS_PASSWORD },
      req.getHeader('sec-websocket-key'),
      req.getHeader('sec-websocket-protocol'),
      req.getHeader('sec-websocket-extensions'),
      context,
    );
  },

  open: () => {},

  message: (ws, message, isBinary) => {
    if (!isBinary) return;
    // `message` is only valid during this callback, and decoded `bytes` fields are views
    // into it. They get stored (names, texts, sources), so decode from a copy.
    const msg = decodeClient(new Uint8Array(message.slice(0)));
    if (msg?.case) handleMessage(ws, msg);
  },

  close: (ws) => {
    const data = ws.getUserData();
    const room = data.room;
    if (!room) return;
    room.members.delete(data);
    // The closed socket is already unsubscribed, so app.publish reaches only the others.
    publish(room, 'users', { users: userList(room) });
    publish(room, 'system', { kind: SystemNotice_Kind.LEAVE, userId: data.id, ts: Date.now() });
    if (room.members.size === 0) {
      // Pause so the room doesn't "keep playing" while nobody is watching.
      room.playback.pos = currentPos(room.playback);
      room.playback.playing = false;
      room.playback.at = Date.now();
      room.cleanupTimer = setTimeout(() => rooms.delete(room.id), EMPTY_ROOM_TTL_MS);
    }
  },
});

app.get('/health', (res) => {
  res.writeHeader('content-type', 'application/json').end(JSON.stringify({ ok: true, rooms: rooms.size }));
});

app.any('/*', (res) => {
  res.writeStatus('404 Not Found').end();
});

app.listen(PORT, (token) => {
  if (!token) {
    console.error(`Не удалось занять порт ${PORT}`);
    process.exit(1);
  }
  console.log(`Server: http://localhost:${PORT}  (ws: /ws, uWebSockets.js + protobuf, E2E content)`);
  if (!GOOGLE_API_KEY) console.log('GOOGLE_API_KEY не задан — ссылки Drive работать не будут, прямые ссылки на mp4 работают.');
  if (!ACCESS_PASSWORD) console.log('ACCESS_PASSWORD не задан — вход без пароля (только для разработки).');
});
