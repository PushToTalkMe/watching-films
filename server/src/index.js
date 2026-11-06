import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Action, SystemNotice_Kind, decodeClient, encodeServer } from 'shared';

// uWebSockets.js v20.71.0 ships a broken ESM wrapper (imports a missing ./index.js),
// so load the CommonJS entry directly.
const uWS = createRequire(import.meta.url)('uWebSockets.js');

const PORT = Number(process.env.PORT) || 3001;
// Interface to listen on. Behind a reverse proxy use 127.0.0.1; empty = all interfaces.
const HOST = process.env.HOST || '';
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || '';

// ---------- Movies stored on the server ----------
// Files live in FILES_DIR and are served by nginx at FILES_BASE_URL, only with a valid
// signature (ngx_http_secure_link_module, `secure_link_md5 "$secure_link_expires$uri SECRET"`).
// The server only lists files and signs links; the bytes go from nginx straight to viewers.
const FILES_DIR = process.env.FILES_DIR || '';
const FILES_BASE_URL = (process.env.FILES_BASE_URL || '').replace(/\/?$/, '/');
const FILES_SECRET = process.env.FILES_SECRET || '';
const FILES_LINK_TTL_S = (Number(process.env.FILES_LINK_TTL_H) || 24) * 3600;
const FILES_ENABLED = !!(FILES_DIR && process.env.FILES_BASE_URL && FILES_SECRET);
// Plain names only: no paths, no characters that need URL encoding (the signature covers the raw URI).
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(mp4|m4v|mov|webm)$/i;
const MAX_LISTED_FILES = 500;

async function listServerFiles() {
  const entries = await readdir(FILES_DIR, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || !FILE_NAME_RE.test(e.name)) continue;
    const s = await stat(path.join(FILES_DIR, e.name));
    files.push({ name: e.name, size: s.size, mtime: s.mtimeMs });
  }
  return files.sort((a, b) => b.mtime - a.mtime).slice(0, MAX_LISTED_FILES);
}

async function signServerFile(name) {
  if (!FILE_NAME_RE.test(name)) return { error: 'file_not_found' };
  try {
    if (!(await stat(path.join(FILES_DIR, name))).isFile()) return { error: 'file_not_found' };
  } catch {
    return { error: 'file_not_found' };
  }
  const expires = Math.floor(Date.now() / 1000) + FILES_LINK_TTL_S;
  const uri = new URL(FILES_BASE_URL).pathname + name;
  const sig = createHash('md5').update(`${expires}${uri} ${FILES_SECRET}`).digest('base64url');
  return { url: `${FILES_BASE_URL}${name}?e=${expires}&s=${sig}`, expires: expires * 1000 };
}
// App-wide access password. Empty = no password (development).
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || '';
// Where the real client IP comes from (used by the password brute-force limit):
//   ''           — the TCP peer (no proxy)
//   '1'          — X-Forwarded-For, behind nginx/Caddy
//   'cloudflare' — CF-Connecting-IP, behind Cloudflare (proxy or Tunnel)
const TRUST_PROXY = process.env.TRUST_PROXY || '';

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
  else if (++f.count === AUTH_MAX_FAILURES) {
    // Only offenders are logged; regular connections' IPs are never written anywhere.
    console.warn(`[auth] ${new Date().toISOString()} ${ip} blocked for ${AUTH_WINDOW_MS / 1000}s after ${AUTH_MAX_FAILURES} failed attempts`);
  }
}

// ---------- One-time invites ----------
// The room creator asks for an invite; the link carries the token next to the room code.
// Redeeming it grants access to that room only (no password) and burns the token.
// The guest then gets a room-scoped session token so reconnects/reloads keep working.
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const GUEST_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_INVITES_PER_ROOM = 50;
const invites = new Map(); // token -> { roomId, expiresAt }
// Derived from the password so guest sessions survive restarts and die with a password change.
const SESSION_SECRET = ACCESS_PASSWORD
  ? createHmac('sha256', ACCESS_PASSWORD).update('pushtowatch-guest-session-v1').digest()
  : randomBytes(32);

function createInvite(roomId) {
  const forRoom = [...invites.values()].filter((i) => i.roomId === roomId);
  if (forRoom.length >= MAX_INVITES_PER_ROOM) {
    const oldest = [...invites].find(([, i]) => i.roomId === roomId);
    invites.delete(oldest[0]);
  }
  const token = randomBytes(16).toString('base64url');
  const expiresAt = Date.now() + INVITE_TTL_MS;
  invites.set(token, { roomId, expiresAt });
  return { token, expiresAt };
}

/** Burns the invite and returns its room id, or null. */
function redeemInvite(token) {
  const inv = invites.get(token);
  if (!inv) return null;
  invites.delete(token);
  return Date.now() <= inv.expiresAt ? inv.roomId : null;
}

const sign = (payload) => createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');

function guestSessionToken(roomId) {
  const payload = Buffer.from(JSON.stringify({ r: roomId, e: Date.now() + GUEST_SESSION_TTL_MS })).toString('base64url');
  return `g.${payload}.${sign(payload)}`;
}

/** Returns the room id a guest session token is valid for, or null. */
function verifyGuestSession(token) {
  const [prefix, payload, mac] = String(token).split('.');
  if (prefix !== 'g' || !payload || !mac || !safeEqual(mac, sign(payload))) return null;
  try {
    const { r, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof r === 'string' && Date.now() <= e ? r : null;
  } catch {
    return null;
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of authFailures) if (now > f.resetAt) authFailures.delete(ip);
  for (const [t, i] of invites) if (now > i.expiresAt) invites.delete(t);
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

// ---------- Connection liveness ----------
// uWS heartbeat: after IDLE_TIMEOUT_S without incoming data it pings the client itself,
// and closes the connection if the silence lasts another IDLE_TIMEOUT_S. Live clients ping
// every 10 s at the app level (browsers don't expose protocol pings to JS) and reconnect on
// their own when answers stop.
const IDLE_TIMEOUT_S = 24;
// A dropped connection (Wi-Fi ↔ LTE switch) usually comes back within seconds: wait before
// announcing "X left", so a blip is invisible to the others.
const RECONNECT_GRACE_MS = 10_000;

/** Public user id = hash of the per-client secret: ids seen by others can't be claimed. */
function publicId(secret) {
  return createHash('sha256').update(`pushtowatch-client|${secret}`).digest('base64url').slice(0, 16);
}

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
      pendingLeaves: new Map(), // userId -> timer, see RECONNECT_GRACE_MS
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
    const { password, token, invite } = msg.value;
    const grant = (scope, issued) => {
      data.authed = true;
      data.scope = scope; // '' = full access, otherwise the only room allowed
      send(ws, 'auth', { ok: true, required: !!ACCESS_PASSWORD, token: issued, room: scope });
    };
    const deny = (error = '') => send(ws, 'auth', { ok: false, required: true, error });

    if (!ACCESS_PASSWORD) return grant('', '');
    if (token && safeEqual(token, ACCESS_TOKEN)) return grant('', ACCESS_TOKEN);
    const guestRoom = token ? verifyGuestSession(token) : null;
    if (guestRoom) return grant(guestRoom, token);

    if (invite || password) {
      if (authBlocked(data.ip)) return deny('too_many_attempts');
      if (invite) {
        const roomId = redeemInvite(invite);
        if (roomId) return grant(roomId, guestSessionToken(roomId));
        authFailed(data.ip);
        return deny('invite_invalid');
      }
      if (safeEqual(password, ACCESS_PASSWORD)) return grant('', ACCESS_TOKEN);
      authFailed(data.ip);
      return deny('wrong_password');
    }
    return deny();
  }

  if (msg.case === 'join') {
    if (data.room) return;
    if (!data.authed) return send(ws, 'error', { code: 'auth_required' });
    const { room: roomId, name, clientId, ownerProof } = msg.value;
    if (!ROOM_ID_RE.test(roomId)) return send(ws, 'error', { code: 'bad_room' });
    if (data.scope && data.scope !== roomId) return send(ws, 'error', { code: 'room_only' });
    if (!isBlob(name, MAX_NAME_BYTES)) return send(ws, 'error', { code: 'bad_name' });

    const room = getRoom(roomId);
    data.id = CLIENT_ID_RE.test(clientId) ? publicId(clientId) : randomUUID();
    // The same client reconnected before the server noticed its old connection died
    // (half-open TCP after a network switch): the new connection replaces the old one.
    const stale = [...room.members].find((m) => m.id === data.id);
    if (stale) {
      room.members.delete(stale);
      stale.replaced = true;
      try {
        stale.ws?.end(4000, 'replaced');
      } catch {}
    }
    // Back within the grace period: no "left"/"joined" notices for the others.
    const pending = room.pendingLeaves.get(data.id);
    if (pending) {
      clearTimeout(pending);
      room.pendingLeaves.delete(data.id);
    }
    const returning = !!stale || !!pending;

    data.room = room;
    data.ws = ws;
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
    if (!returning) publishOthers(ws, room, 'system', { kind: SystemNotice_Kind.JOIN, userId: data.id, ts: Date.now() });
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

    case 'listFiles': {
      if (!data.owner) return send(ws, 'error', { code: 'owner_only_source' });
      if (!FILES_ENABLED) return send(ws, 'files', { enabled: false, files: [] });
      listServerFiles()
        .then((files) => data.ws && send(ws, 'files', { enabled: true, files }))
        .catch((err) => {
          console.error('[files] cannot list FILES_DIR:', err.message);
          if (data.ws) send(ws, 'files', { enabled: true, files: [] });
        });
      return;
    }

    case 'signFile': {
      // Any member of the room may get a link: everyone needs one to watch.
      const { name } = msg.value;
      if (!FILES_ENABLED) return send(ws, 'fileSigned', { name, error: 'files_disabled' });
      signServerFile(name).then((r) => data.ws && send(ws, 'fileSigned', { name, ...r }));
      return;
    }

    case 'clearHistory': {
      if (!data.owner) return send(ws, 'error', { code: 'owner_only_clear' });
      room.history = [];
      publish(room, 'historyCleared', { by: data.id });
      return;
    }

    case 'createInvite': {
      if (!data.owner) return send(ws, 'error', { code: 'owner_only_invite' });
      send(ws, 'invite', createInvite(room.id));
      return;
    }

    case 'source': {
      if (!data.owner) return send(ws, 'error', { code: 'owner_only_source' });
      const { source } = msg.value;
      if (!isBlob(source, MAX_SOURCE_BYTES)) return send(ws, 'error', { code: 'bad_source' });
      room.playback = { source, playing: false, pos: 0, at: Date.now() };
      publish(room, 'playback', { playback: room.playback, by: data.id, action: Action.SOURCE });
      return;
    }

    case 'control': {
      const { action, pos } = msg.value;
      if (action !== Action.PLAY && action !== Action.PAUSE && action !== Action.SEEK) return;
      // Anyone may pause / resume for everyone; seeking stays with the room creator.
      if (action === Action.SEEK && !data.owner) return send(ws, 'error', { code: 'owner_only_control' });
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
  idleTimeout: IDLE_TIMEOUT_S,
  sendPingsAutomatically: true,

  upgrade: (res, req, context) => {
    const forwarded =
      TRUST_PROXY === 'cloudflare'
        ? req.getHeader('cf-connecting-ip').trim()
        : TRUST_PROXY
          ? req.getHeader('x-forwarded-for').split(',')[0].trim()
          : '';
    const ip = forwarded || Buffer.from(res.getRemoteAddressAsText()).toString();
    res.upgrade(
      { ip, authed: !ACCESS_PASSWORD, scope: '' },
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
    data.ws = null; // a closed uWS socket must never be touched again
    const room = data.room;
    if (!room || data.replaced) return; // replaced by a reconnect: nothing to announce
    room.members.delete(data);
    // Announce the departure only if the user doesn't come back within the grace period.
    room.pendingLeaves.set(
      data.id,
      setTimeout(() => {
        room.pendingLeaves.delete(data.id);
        if ([...room.members].some((m) => m.id === data.id)) return;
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
      }, RECONNECT_GRACE_MS),
    );
  },
});

app.get('/health', (res) => {
  res.writeHeader('content-type', 'application/json').end(JSON.stringify({ ok: true, rooms: rooms.size }));
});

app.any('/*', (res) => {
  res.writeStatus('404 Not Found').end();
});

const onListen = (token) => {
  if (!token) {
    console.error(`Не удалось занять ${HOST || '*'}:${PORT}`);
    process.exit(1);
  }
  console.log(`Server: http://${HOST || 'localhost'}:${PORT}  (ws: /ws, uWebSockets.js + protobuf, E2E content)`);
  if (!GOOGLE_API_KEY) console.log('GOOGLE_API_KEY не задан — ссылки Drive работать не будут, прямые ссылки на mp4 работают.');
  if (!ACCESS_PASSWORD) console.log('ACCESS_PASSWORD не задан — вход без пароля (только для разработки).');
  console.log(
    FILES_ENABLED
      ? `Фильмы с сервера: ${FILES_DIR} → ${FILES_BASE_URL} (ссылки на ${FILES_LINK_TTL_S / 3600} ч)`
      : 'Фильмы с сервера выключены (нужны FILES_DIR, FILES_BASE_URL, FILES_SECRET).',
  );
};

if (HOST) app.listen(HOST, PORT, onListen);
else app.listen(PORT, onListen);
