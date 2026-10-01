import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Action, decodeClient, encodeServer } from 'shared';

// uWebSockets.js v20.71.0 ships a broken ESM wrapper (imports a missing ./index.js),
// so load the CommonJS entry directly.
const uWS = createRequire(import.meta.url)('uWebSockets.js');

const PORT = Number(process.env.PORT) || 3001;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || '';

const MAX_NAME = 32;
const MAX_TEXT = 1000;
const MAX_HISTORY = 50;
const ROOM_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

/**
 * Room state lives only in memory.
 * playback: { src, title, playing, pos, at } — pos is seconds at server time `at` (ms).
 * members: Set of per-socket user data ({ id, name }); never holds the socket itself,
 * because touching a closed uWS socket throws.
 */
const rooms = new Map();

function getRoom(id) {
  let room = rooms.get(id);
  if (!room) {
    room = {
      id,
      topic: `room:${id}`,
      members: new Set(),
      history: [],
      playback: { src: '', title: '', playing: false, pos: 0, at: Date.now() },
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
  return [...room.members].map(({ id, name }) => ({ id, name }));
}

/** Turns a Google Drive link (or a direct https URL) into a streamable URL. */
function resolveSource(input) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'Пустая ссылка' };

  const driveId =
    raw.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/)?.[1] ||
    raw.match(/drive\.google\.com\/.*[?&]id=([a-zA-Z0-9_-]{10,})/)?.[1] ||
    (/^[a-zA-Z0-9_-]{25,}$/.test(raw) ? raw : null);

  if (driveId) {
    if (!GOOGLE_API_KEY) return { error: 'На сервере не задан GOOGLE_API_KEY' };
    return {
      src: `https://www.googleapis.com/drive/v3/files/${driveId}?alt=media&key=${GOOGLE_API_KEY}`,
      title: `Google Drive: ${driveId.slice(0, 8)}…`,
    };
  }

  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return { src: url.href, title: decodeURIComponent(url.pathname.split('/').pop() || url.host) };
  } catch {
    return { error: 'Не похоже на ссылку Google Drive или на прямую ссылку на видео' };
  }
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

  if (msg.case === 'join') {
    if (data.room) return;
    const roomId = msg.value.room;
    if (!ROOM_ID_RE.test(roomId)) return send(ws, 'error', { msg: 'Некорректный код комнаты' });

    const room = getRoom(roomId);
    data.room = room;
    data.id = randomUUID();
    data.name = msg.value.name.trim().slice(0, MAX_NAME) || 'Гость';
    room.members.add(data);
    ws.subscribe(room.topic);

    send(ws, 'joined', {
      you: { id: data.id, name: data.name },
      users: userList(room),
      history: room.history,
      playback: room.playback,
    });
    publishOthers(ws, room, 'users', { users: userList(room) });
    publishOthers(ws, room, 'system', { text: `${data.name} зашёл в комнату`, ts: Date.now() });
    return;
  }

  const room = data.room;
  if (!room) return;

  switch (msg.case) {
    case 'chat': {
      const text = msg.value.text.trim().slice(0, MAX_TEXT);
      if (!text) return;
      const entry = { from: data.id, name: data.name, text, ts: Date.now() };
      room.history.push(entry);
      if (room.history.length > MAX_HISTORY) room.history.shift();
      publish(room, 'chat', entry);
      return;
    }

    case 'source': {
      const resolved = resolveSource(msg.value.url);
      if (resolved.error) return send(ws, 'error', { msg: resolved.error });
      room.playback = { src: resolved.src, title: resolved.title, playing: false, pos: 0, at: Date.now() };
      publish(room, 'playback', { playback: room.playback, by: data.name, action: Action.SOURCE });
      return;
    }

    case 'control': {
      const { action, pos } = msg.value;
      if (action !== Action.PLAY && action !== Action.PAUSE && action !== Action.SEEK) return;
      const pb = room.playback;
      if (!pb.src) return;
      const now = Date.now();
      pb.pos = Number.isFinite(pos) && pos >= 0 ? pos : currentPos(pb, now);
      pb.at = now;
      if (action === Action.PLAY) pb.playing = true;
      if (action === Action.PAUSE) pb.playing = false;
      publish(room, 'playback', { playback: pb, by: data.name, action });
      return;
    }
  }
}

app.ws('/ws', {
  compression: uWS.DISABLED,
  maxPayloadLength: 16 * 1024,
  idleTimeout: 60,
  sendPingsAutomatically: true,

  open: () => {},

  message: (ws, message, isBinary) => {
    if (!isBinary) return;
    // `message` is only valid during this callback; decoding is synchronous, so that's fine.
    const msg = decodeClient(new Uint8Array(message));
    if (msg?.case) handleMessage(ws, msg);
  },

  close: (ws) => {
    const data = ws.getUserData();
    const room = data.room;
    if (!room) return;
    room.members.delete(data);
    // The closed socket is already unsubscribed, so app.publish reaches only the others.
    publish(room, 'users', { users: userList(room) });
    publish(room, 'system', { text: `${data.name} вышел`, ts: Date.now() });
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
  console.log(`Server: http://localhost:${PORT}  (ws: /ws, uWebSockets.js + protobuf)`);
  if (!GOOGLE_API_KEY) console.log('GOOGLE_API_KEY не задан — ссылки Drive работать не будут, прямые ссылки на mp4 работают.');
});
