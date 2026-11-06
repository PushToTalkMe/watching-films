import './style.css';
import { Action, SystemNotice_Kind } from 'shared';
import { ROOM_CODE_RE, cryptoAvailable, fromBase64Url, newRoom, openRoom, toBase64Url } from 'shared/crypto';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Net } from './net.js';
import { SyncPlayer } from './player.js';
import { Chat, avatarHue, initials } from './chat.js';
import { EmojiPicker } from './emoji.js';
import { icon, hydrateIcons } from './icons.js';
import { parseSourceInput, streamUrl } from './source.js';
import { applyI18n, onLangChange, t } from './i18n.js';
import { mountLangPicker } from './lang-picker.js';

const IN_APP = isTauri();
// Public web address of the client, used for shareable links (optional in the apps).
const PUBLIC_URL = import.meta.env.VITE_PUBLIC_URL || (IN_APP ? '' : `${location.origin}${location.pathname}`);
const IDLE_MS = 3000;

const $ = (id) => document.getElementById(id);
hydrateIcons();
applyI18n();

const store = (kind) => ({
  get(k) {
    try {
      return window[kind].getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      window[kind].setItem(k, v);
    } catch {}
  },
  remove(k) {
    try {
      window[kind].removeItem(k);
    } catch {}
  },
});
const local = store('localStorage');
const session = store('sessionStorage');

// Saved on the device so the onboarding isn't repeated: the access token (never the
// password), the name and the last room code.
const KEY_TOKEN = 'accessToken';
const KEY_NAME = 'name';
const KEY_LAST_ROOM = 'lastRoom'; // only when "remember the last room" is on
const KEY_REMEMBER = 'rememberRooms';
// Current room of this tab, for reloads. sessionStorage: gone when the tab/app closes,
// and the code never appears in the address bar or browser history.
const KEY_CURRENT_ROOM = 'currentRoom';
// Rooms created on this device: room id -> owner secret (proves "I'm the creator").
const KEY_OWNED = 'ownedRooms';
// Invite guests: room id -> room-scoped session token (reconnects/reloads without a new invite).
// Both maps are keyed by the room id (one-way hash of the code), never by the code itself:
// the code is the encryption key, and these entries must not reveal it.
const KEY_GUEST_TOKENS = 'guestTokens';

// Off by default: the room code is the encryption key, keep it only if the user opts in.
const remembersRooms = () => local.get(KEY_REMEMBER) === '1';
if (!remembersRooms()) local.remove(KEY_LAST_ROOM); // saved by older versions (default was on)

const roomIds = new Map();
/** Room id for a code (cached); '' if it can't be derived here. */
async function roomKeyOf(code) {
  if (!roomIds.has(code)) {
    try {
      roomIds.set(code, (await openRoom(code)).roomId);
    } catch {
      return '';
    }
  }
  return roomIds.get(code);
}

/** Looks up a per-room entry by room id; migrates entries stored by code (older versions). */
function readRoomEntry(key, code, roomId) {
  const map = readMap(key);
  if (!roomId) return map[code];
  if (map[code]) {
    writeMapEntry(key, roomId, map[code]);
    writeMapEntry(key, code, '');
    return map[code];
  }
  return map[roomId];
}

const readMap = (key) => {
  try {
    return JSON.parse(local.get(key) || '{}') || {};
  } catch {
    return {};
  }
};
const writeMapEntry = (key, k, v) => {
  const map = readMap(key);
  if (v) map[k] = v;
  else delete map[k];
  local.set(key, JSON.stringify(map));
};

// Per-tab id: survives reloads/reconnects, but two tabs are two different users.
// (getRandomValues works outside secure contexts, unlike crypto.randomUUID.)
let clientId = session.get('clientId');
if (!clientId) {
  clientId = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  session.set('clientId', clientId);
}

// Room links: "#<code>" or, for one-time invites, "#<code>.<invite token>".
const LINK_RE = /^([A-Za-z0-9_-]{38})(?:\.([A-Za-z0-9_-]{22}))?$/;

/** Parses a link, "#fragment" or bare "code[.invite]" into { code, invite }. */
function parseLink(input) {
  let s = String(input || '').trim();
  try {
    const url = new URL(s);
    s = url.hash || url.searchParams.get('room') || '';
  } catch {}
  const m = s.replace(/^#/, '').match(LINK_RE);
  return m ? { code: m[1], invite: m[2] || '' } : { code: '', invite: '' };
}

function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
}

// ---------- Onboarding: connect → password (or invite) → name → create/join → code ----------

const room = $('room');
const roomBody = $('room-body');
const net = new Net();
const video = $('video');
const player = new SyncPlayer(video, net);
// Dev-only hook for sync tests (stripped from production builds).
if (import.meta.env.DEV) window.__ptw = { player, video };
const picker = new EmojiPicker($('emoji-picker'));

let keys = null; // room crypto (see shared/crypto.js) while in a room
let roomCode = '';
let myId = null;
let apiKey = '';
let step = 'connecting';
let scopedCode = ''; // set when this device only has invite access to one room

// Link opened from outside: room code (+ one-time invite). The code travels in the
// #fragment, which browsers never send to servers. The invite is single-use, so drop it
// from the address bar right away (reloads must not resend a burnt token).
const opened = parseLink(location.hash || new URLSearchParams(location.search).get('room') || '');
let pendingCode = opened.code || session.get(KEY_CURRENT_ROOM) || '';
const openedInvite = opened.invite;
if (location.hash || location.search) history.replaceState(null, '', location.pathname);

const inLobby = () => !$('lobby').classList.contains('hidden');

function renderGreeting() {
  const name = local.get(KEY_NAME) || '';
  const [before, after = ''] = t('choice.greeting', { name: '\u0000' }).split('\u0000');
  const b = document.createElement('b');
  b.textContent = name;
  $('greeting').replaceChildren(before, b, after);
}

function showStep(name) {
  step = name;
  for (const el of document.querySelectorAll('.step')) el.classList.toggle('active', el.dataset.step === name);
  const focus = { password: 'access-password', invite: 'invite-input', name: 'name', join: 'room-code' }[name];
  // Don't pop the keyboard on phones for steps the user may just skip through.
  if (focus && !matchMedia('(pointer: coarse)').matches) requestAnimationFrame(() => $(focus).focus());
  if (name === 'choice') {
    renderGreeting();
    $('resume').classList.toggle('hidden', !ROOM_CODE_RE.test(local.get(KEY_LAST_ROOM) || ''));
  }
}

/** Where to go once access is granted (and after the name is known). */
function proceed() {
  if (!local.get(KEY_NAME)) return showStep('name');
  if (pendingCode) return enterRoom(pendingCode);
  if (scopedCode) return enterRoom(scopedCode);
  showStep('choice');
}

net.addEventListener('auth', ({ detail: r }) => {
  $('password-submit').classList.remove('loading');
  $('invite-submit').classList.remove('loading');
  if (r.ok) {
    if (r.room) {
      // Invite access: valid for one room only.
      scopedCode = pendingCode || roomCode;
      if (r.token) writeMapEntry(KEY_GUEST_TOKENS, r.room, r.token); // r.room = room id
    } else {
      scopedCode = '';
      if (r.token) local.set(KEY_TOKEN, r.token);
      else local.remove(KEY_TOKEN);
    }
    if (inLobby() && ['connecting', 'password', 'invite'].includes(step)) proceed();
    return;
  }
  // Stale tokens are useless now: forget them.
  local.remove(KEY_TOKEN);
  if (pendingCode) roomKeyOf(pendingCode).then((id) => id && writeMapEntry(KEY_GUEST_TOKENS, id, ''));
  scopedCode = '';
  if (!inLobby()) leaveRoom(); // access revoked while in a room
  const message = r.error ? t(`err.${r.error}`) : '';
  if (step === 'invite') {
    $('invite-error').textContent = message;
  } else {
    $('password-error').textContent = message;
    showStep('password');
  }
});

let connStatus = 'connecting';
function renderConn() {
  const el = $('conn');
  el.className = `conn ${connStatus}`;
  el.querySelector('.conn-text').textContent = t(`conn.${connStatus}`);
  el.title = connStatus === 'offline' ? t('conn.offlineTitle') : t(`conn.${connStatus}`);
  if (connStatus === 'offline' && inLobby() && step === 'connecting') $('connecting-sub').textContent = t('connecting.retry');
}
// A network switch reconnects within a second or two: only show a problem that lasts.
const CONN_ALERT_DELAY_MS = 3000;
let connAlertTimer = null;
let pendingConnStatus = '';
net.addEventListener('status', ({ detail }) => {
  if (detail === 'online') {
    clearTimeout(connAlertTimer);
    connAlertTimer = null;
    connStatus = 'online';
    return renderConn();
  }
  pendingConnStatus = detail;
  if (connStatus !== 'online') {
    connStatus = detail;
    return renderConn();
  }
  connAlertTimer ??= setTimeout(() => {
    connAlertTimer = null;
    connStatus = pendingConnStatus;
    renderConn();
  }, CONN_ALERT_DELAY_MS);
});

$('password-form').onsubmit = (e) => {
  e.preventDefault();
  const pw = $('access-password').value;
  if (!pw) return ($('password-error').textContent = t('err.enterPassword'));
  $('password-error').textContent = '';
  if (net.login(pw)) {
    $('password-submit').classList.add('loading');
    $('access-password').value = '';
  } else $('password-error').textContent = t('err.noServer');
};

$('have-invite').onclick = () => {
  $('invite-error').textContent = '';
  $('invite-input').value = '';
  showStep('invite');
};
$('invite-back').onclick = () => showStep('password');
$('invite-form').onsubmit = (e) => {
  e.preventDefault();
  const { code, invite } = parseLink($('invite-input').value);
  if (!code || !invite) return ($('invite-error').textContent = t('err.badInvite'));
  $('invite-error').textContent = '';
  pendingCode = code;
  if (net.redeem(invite)) $('invite-submit').classList.add('loading');
  else $('invite-error').textContent = t('err.noServer');
};

$('name').value = local.get(KEY_NAME) || '';
$('name-form').onsubmit = (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) return ($('name-error').textContent = t('err.enterName'));
  $('name-error').textContent = '';
  local.set(KEY_NAME, name);
  proceed();
};
$('name-back').onclick = () => showStep('choice');

$('change-name').onclick = () => {
  $('name').value = local.get(KEY_NAME) || '';
  $('name-back').classList.remove('hidden');
  showStep('name');
};

$('create').onclick = async () => {
  if (!cryptoAvailable()) return enterRoom('');
  const { code, ownerSecret } = await newRoom();
  writeMapEntry(KEY_OWNED, await roomKeyOf(code), ownerSecret);
  enterRoom(code);
};
$('join-open').onclick = () => {
  $('join-error').textContent = '';
  showStep('join');
};
$('join-back').onclick = () => showStep('choice');
$('resume').onclick = () => enterRoom(local.get(KEY_LAST_ROOM));

$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const { code } = parseLink($('room-code').value);
  if (!code) return ($('join-error').textContent = t('err.badCode'));
  enterRoom(code);
};

async function enterRoom(code) {
  if (!cryptoAvailable()) {
    // Web Crypto needs a secure context (https, localhost or the installed app).
    $('join-error').textContent = t('err.cryptoUnavailable');
    return showStep('join');
  }
  try {
    keys = await openRoom(code);
  } catch {
    $('join-error').textContent = t('err.bad_room');
    return showStep('join');
  }
  roomCode = code;
  pendingCode = '';
  // Invite guests can't come back without the password anyway: don't leave the code behind.
  if (remembersRooms() && !scopedCode) local.set(KEY_LAST_ROOM, code);
  session.set(KEY_CURRENT_ROOM, code);
  // Never keep the code (= encryption key) in the address bar / browser history.
  history.replaceState(null, '', location.pathname);

  $('lobby').classList.add('hidden');
  room.classList.remove('hidden');
  $('room-id').textContent = code;
  $('messages').replaceChildren();
  const ownerSecret = readRoomEntry(KEY_OWNED, code, keys.roomId);
  net.enterRoom({
    room: keys.roomId,
    name: await keys.encrypt('name', local.get(KEY_NAME)),
    clientId,
    ownerProof: ownerSecret ? fromBase64Url(ownerSecret) : new Uint8Array(),
  });
  wake();
}

// Only the room creator chooses the movie and controls playback (enforced by the server).
let isOwner = false;
function setOwner(owner) {
  isOwner = owner;
  room.classList.toggle('is-owner', owner);
  $('seek').disabled = !owner;
  $('placeholder-title').textContent = t(owner ? 'player.ownerTitle' : 'player.guestTitle');
  $('placeholder-sub').textContent = t(owner ? 'player.ownerSub' : 'player.guestSub');
}

function leaveRoom() {
  // An invite guest has no access beyond that room: reconnect with the full token (if any).
  const wasScoped = !!scopedCode;
  net.token = local.get(KEY_TOKEN) || '';
  net.leaveRoom();
  exitFullscreen();
  if (inviteDialog.open) inviteDialog.close();
  player.apply({ src: '', title: '', playing: false, pos: 0, at: 0 });
  onPlaybackUi({ src: '', playing: false });
  $('messages').replaceChildren();
  keys = null;
  myId = null;
  scopedCode = '';
  setOwner(false);
  names.clear();
  emojiByTag.clear();
  sourceCache.clear();
  room.classList.add('hidden');
  $('lobby').classList.remove('hidden');
  session.remove(KEY_CURRENT_ROOM);
  history.replaceState(null, '', location.pathname);
  if (wasScoped) showStep('connecting');
  else showStep(local.get(KEY_NAME) ? 'choice' : 'name');
}

$('leave').onclick = leaveRoom;

$('room-chip').onclick = async () => {
  const text = PUBLIC_URL ? `${PUBLIC_URL}#${roomCode}` : roomCode;
  try {
    await navigator.clipboard.writeText(text);
    toast(t(PUBLIC_URL ? 'toast.copiedLink' : 'toast.copiedCode'));
    $('room-chip').querySelector('.ico').outerHTML = icon('check', 15);
    setTimeout(() => ($('room-chip').querySelector('.ico').outerHTML = icon('copy', 15)), 1500);
  } catch {
    prompt(t('toast.copyPrompt'), text);
  }
};

// ---------- One-time invites (creator only) ----------

const inviteDialog = $('invite-dialog');
let inviteLink = '';

function requestInvite() {
  inviteLink = '';
  $('invite-link').textContent = t('inviteDlg.creating');
  $('invite-link').classList.add('pending');
  for (const id of ['invite-copy', 'invite-share']) $(id).disabled = true;
  if (!net.send('createInvite', {})) {
    $('invite-link').textContent = t('toast.noConnection');
  }
}

function showInvite({ token }) {
  inviteLink = PUBLIC_URL ? `${PUBLIC_URL}#${roomCode}.${token}` : `${roomCode}.${token}`;
  $('invite-link').textContent = inviteLink;
  $('invite-link').classList.remove('pending');
  $('invite-app-note').classList.toggle('hidden', !!PUBLIC_URL);
  $('invite-share').classList.toggle('hidden', !navigator.share);
  for (const id of ['invite-copy', 'invite-share']) $(id).disabled = false;
}

$('invite-btn').onclick = () => {
  inviteDialog.showModal();
  requestInvite();
};
$('invite-new').onclick = requestInvite;
$('invite-close').onclick = () => inviteDialog.close();
inviteDialog.addEventListener('click', (e) => e.target === inviteDialog && inviteDialog.close());
$('invite-copy').onclick = async () => {
  if (!inviteLink) return;
  try {
    await navigator.clipboard.writeText(inviteLink);
    toast(t('inviteDlg.copied'));
  } catch {
    prompt(t('toast.copyPrompt'), inviteLink);
  }
};
$('invite-share').onclick = async () => {
  if (!inviteLink) return;
  try {
    await navigator.share(PUBLIC_URL ? { title: 'PushToWatch', text: t('inviteDlg.shareText'), url: inviteLink } : { text: inviteLink });
  } catch {}
};

// ---------- E2E: decrypting what the server relays ----------

const names = new Map(); // userId -> decrypted name
const emojiByTag = new Map(); // reaction tag -> decrypted emoji
const nameOf = (id) => names.get(id) || t('chat.unknown');

async function tryDecrypt(field, blob, fallback) {
  try {
    return await keys.decrypt(field, blob);
  } catch {
    return fallback;
  }
}

async function learnUsers(list) {
  await Promise.all(
    list.map(async (u) => {
      const name = await tryDecrypt('name', u.name, null);
      if (name) names.set(u.id, name);
    }),
  );
  return list.map((u) => ({ id: u.id, name: nameOf(u.id), owner: u.owner }));
}

async function viewReactions(list) {
  return Promise.all(
    list.map(async (r) => {
      if (!emojiByTag.has(r.tag)) {
        const emoji = await tryDecrypt('emoji', r.emoji, null);
        // The tag must match the emoji, otherwise someone swapped blobs: drop it.
        if (emoji && (await keys.tag(emoji)) === r.tag) emojiByTag.set(r.tag, emoji);
      }
      return { emoji: emojiByTag.get(r.tag) || '❔', userIds: r.userIds, names: r.userIds.map(nameOf) };
    }),
  );
}

async function viewMessage(m) {
  return {
    id: m.id,
    from: m.from,
    name: nameOf(m.from),
    ts: m.ts,
    text: await tryDecrypt('chat', m.text, t('chat.decryptFailed')),
    reactions: await viewReactions(m.reactions),
  };
}

const sourceCache = new Map(); // base64 of the encrypted blob -> { url, title }
async function viewPlayback(pb) {
  const view = { src: '', title: '', playing: pb.playing, pos: pb.pos, at: pb.at };
  if (!pb.source.length) return view;
  const cacheKey = toBase64Url(pb.source);
  let movie = sourceCache.get(cacheKey);
  if (!movie) {
    try {
      movie = await keys.decryptJson('source', pb.source);
    } catch {
      movie = { error: 'source.decryptFailed' };
    }
    sourceCache.set(cacheKey, movie);
  }
  if (movie.error) return { ...view, error: movie.error };
  if (movie.file) {
    // A movie stored on our server: play it through a signed, expiring nginx link.
    const s = await signedFileUrl(movie.file);
    return { ...view, file: movie.file, src: s.url || '', title: movie.title || '', error: s.error && `source.${s.error}` };
  }
  const s = streamUrl(movie.url, apiKey);
  return { ...view, src: s.src || '', title: movie.title || '', error: s.error };
}

// ---------- Movies stored on the server: signed links ----------

// A cached link is reused while more than 10 % of its lifetime is left (2.4 h of 24 h): a new
// link means a new src, i.e. the video reloads. nginx checks the signature only when a request
// starts, so a download already running isn't cut off when the link expires; if a later request
// is refused, the video "error" handler fetches a fresh link and playback continues.
const SIGN_TIMEOUT_MS = 10_000;
const signedFiles = new Map(); // file name -> { url, expires, lifetime }
const pendingSigns = new Map(); // file name -> [resolve]

function settleSign(name, result) {
  const waiting = pendingSigns.get(name);
  if (!waiting) return;
  pendingSigns.delete(name);
  if (result.url) signedFiles.set(name, { ...result, lifetime: result.expires - Date.now() });
  for (const resolve of waiting) resolve(result);
}

/** Signed link for a server file: { url, expires } or { error }. */
function signedFileUrl(name, { fresh = false } = {}) {
  const cached = signedFiles.get(name);
  const left = cached ? cached.expires - Date.now() : 0;
  if (!fresh && cached && left > Math.max(10_000, cached.lifetime * 0.1)) return Promise.resolve(cached);
  return new Promise((resolve) => {
    if (pendingSigns.has(name)) return pendingSigns.get(name).push(resolve);
    pendingSigns.set(name, [resolve]);
    net.send('signFile', { name });
    setTimeout(() => settleSign(name, { error: 'timeout' }), SIGN_TIMEOUT_MS);
  });
}

/** "my_movie.2024.mp4" → "my movie 2024" */
const fileTitle = (name) => name.replace(/\.[^.]+$/, '').replace(/[._-]+/g, ' ').trim();

const chat = new Chat({
  list: $('messages'),
  bar: $('reaction-bar'),
  container: roomBody,
  picker,
  myId: () => myId,
  onReact: async (messageId, emoji) => {
    if (!keys) return;
    net.send('react', { messageId, tag: await keys.tag(emoji), emoji: await keys.encrypt('emoji', emoji) });
  },
});

async function handle({ case: kind, value }) {
  if (!keys) return; // left the room; late messages from the old connection
  switch (kind) {
    case 'joined': {
      myId = value.you.id;
      apiKey = value.googleApiKey;
      setOwner(value.you.owner);
      await learnUsers(value.known);
      renderUsers(await learnUsers(value.users));
      chat.reset(await Promise.all(value.history.map(viewMessage)));
      onPlayback(await viewPlayback(value.playback));
      break;
    }
    case 'users':
      renderUsers(await learnUsers(value.users));
      break;
    case 'chat': {
      const m = await viewMessage(value);
      chat.add(m);
      if (m.from !== myId) bumpUnread();
      break;
    }
    case 'reaction':
      chat.updateReactions(value.messageId, await viewReactions(value.reactions));
      break;
    case 'system': {
      const me = value.userId === myId;
      if (value.kind === SystemNotice_Kind.JOIN) {
        if (me) chat.notice('sys.youJoined');
        else chat.notice('sys.joined', { name: nameOf(value.userId) });
      }
      if (value.kind === SystemNotice_Kind.LEAVE) chat.notice('sys.left', { name: nameOf(value.userId) });
      break;
    }
    case 'playback': {
      const pb = await viewPlayback(value.playback);
      onPlayback(pb);
      if (value.action === Action.SOURCE) {
        if (value.by === myId) chat.notice('sys.youStarted');
        else chat.notice('sys.started', { name: nameOf(value.by) });
        if (pb.error) toast(t(pb.error));
      }
      // A guest paused / resumed for everyone: say who. (The creator's own pauses, including
      // the automatic ones while their video loads, need no notice.)
      const byGuest = value.by !== myId && !lastUsers.some((u) => u.id === value.by && u.owner);
      if (byGuest && value.action === Action.PAUSE) chat.notice('sys.paused', { name: nameOf(value.by) });
      if (byGuest && value.action === Action.PLAY) chat.notice('sys.resumed', { name: nameOf(value.by) });
      break;
    }
    case 'historyCleared':
      chat.reset([]);
      chat.notice('sys.historyCleared');
      break;
    case 'invite':
      if (inviteDialog.open) showInvite(value);
      break;
    case 'files':
      renderServerFiles(value);
      break;
    case 'error':
      toast(t(`err.${value.code}`));
      break;
  }
}

// Decryption is async: process messages strictly in arrival order.
let queue = Promise.resolve();
net.addEventListener('message', ({ detail }) => {
  // Signed links are awaited by messages inside the queue: deliver them right away.
  if (detail.case === 'fileSigned') {
    const { name, url, expires, error } = detail.value;
    return settleSign(name, error ? { error } : { url, expires });
  }
  queue = queue.then(() => handle(detail)).catch((err) => console.error(err));
});

// Keep the screen on while the movie plays (matters on phones).
let wakeLock = null;
async function updateWakeLock() {
  const want = player.pb.playing && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock) {
      wakeLock = await navigator.wakeLock?.request('screen');
      wakeLock?.addEventListener('release', () => (wakeLock = null));
    } else if (!want && wakeLock) {
      await wakeLock.release();
    }
  } catch {}
}
document.addEventListener('visibilitychange', updateWakeLock);

let lastPlayback = null; // last room playback view (knows whether the movie is a server file)
function onPlayback(pb) {
  lastPlayback = pb;
  player.apply(pb);
  onPlaybackUi(pb);
}

function renderPlayButton() {
  $('play').innerHTML = icon(player.pb.playing ? 'pause' : 'play', 22);
  $('play').setAttribute('aria-label', t(player.pb.playing ? 'player.pause' : 'player.play'));
}

function onPlaybackUi(pb) {
  updateWakeLock();
  $('placeholder').classList.toggle('hidden', !!pb.src);
  room.classList.toggle('has-src', !!pb.src);
  $('now-playing').textContent = pb.src ? pb.title || '' : '';
  room.classList.toggle('playing', pb.playing);
  renderPlayButton();
  wake();
}

// ---------- Users ----------

let lastUsers = [];

function avatarEl(user) {
  const el = document.createElement('div');
  el.className = 'avatar';
  el.style.setProperty('--hue', avatarHue(user.id));
  el.textContent = initials(user.name);
  el.classList.toggle('is-owner', !!user.owner);
  el.title = [user.name, user.id === myId && t('room.you'), user.owner && `· ${t('room.owner')}`].filter(Boolean).join(' ');
  return el;
}

function renderUsers(list) {
  lastUsers = list;
  $('user-count').textContent = t('chat.count', { n: list.length });
  const shown = list.slice(0, 5).map(avatarEl);
  if (list.length > 5) {
    const more = document.createElement('div');
    more.className = 'avatar avatar-more';
    more.textContent = `+${list.length - 5}`;
    more.title = list.slice(5).map((u) => u.name).join(', ');
    shown.push(more);
  }
  $('avatars').replaceChildren(...shown);
  $('avatars').title = list.map((u) => u.name).join(', ');
}

// ---------- Composer & emoji ----------

const chatInput = $('chat-input');
const sendBtn = $('send-btn');
const syncSend = () => (sendBtn.disabled = !chatInput.value.trim());
chatInput.addEventListener('input', syncSend);
syncSend();

$('chat-form').onsubmit = async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text || !keys) return;
  // Clear right away so a fast second Enter doesn't resend while encrypting.
  chatInput.value = '';
  syncSend();
  picker.close();
  if (!net.send('chat', { text: await keys.encrypt('chat', text) })) {
    chatInput.value = text;
    syncSend();
    toast(t('toast.noConnection'));
  }
};

function insertAtCursor(input, text) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.setRangeText(text, start, end, 'end');
  input.dispatchEvent(new Event('input'));
}

$('emoji-btn').onclick = () => {
  if (picker.isOpen) return picker.close();
  chat.closeBar();
  picker.open((emoji) => {
    insertAtCursor(chatInput, emoji);
    // Don't pop the on-screen keyboard over the picker on touch devices.
    if (!matchMedia('(pointer: coarse)').matches) chatInput.focus();
  });
};

document.addEventListener('pointerdown', (e) => {
  if (picker.isOpen && !e.target.closest('#emoji-picker, #emoji-btn, .rb-more')) picker.close();
});

// ---------- Source dialog ----------

const dialog = $('source-dialog');
let pickedFile = ''; // a movie from the server list, chosen in the dialog

function pickFile(name) {
  pickedFile = name;
  for (const b of $('file-list').querySelectorAll('.file-item')) b.setAttribute('aria-selected', String(b.dataset.name === name));
  if (name) $('source').value = '';
}

const fmtSize = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

function renderServerFiles({ enabled, files }) {
  $('server-files').classList.toggle('hidden', !enabled);
  $('files-empty').classList.toggle('hidden', files.length > 0);
  $('file-list').replaceChildren(
    ...files.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'file-item';
      b.dataset.name = f.name;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', 'false');
      b.innerHTML = icon('film', 18);
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = f.name;
      const size = document.createElement('span');
      size.className = 'file-size';
      size.textContent = fmtSize(f.size);
      b.append(name, size);
      return b;
    }),
  );
}

$('file-list').addEventListener('click', (e) => {
  const b = e.target.closest('.file-item');
  if (b) pickFile(b.dataset.name);
});
$('file-list').addEventListener('dblclick', (e) => {
  const b = e.target.closest('.file-item');
  if (b) {
    pickFile(b.dataset.name);
    dialog.close('ok');
  }
});

const openSource = () => {
  $('source').value = '';
  pickFile('');
  $('server-files').classList.add('hidden');
  net.send('listFiles', {});
  dialog.showModal();
  $('source').focus();
};
$('change-source').onclick = openSource;
$('placeholder-btn').onclick = openSource;
$('source').addEventListener('input', () => pickedFile && pickFile(''));
// Enter in the field submits as "ok" (the first button in the form is the close button).
$('source').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    dialog.close('ok');
  }
});
dialog.addEventListener('close', async () => {
  if (dialog.returnValue !== 'ok' || !keys) return;
  if (pickedFile) {
    const movie = { file: pickedFile, title: fileTitle(pickedFile) };
    return net.send('source', { source: await keys.encryptJson('source', movie) });
  }
  const input = $('source').value.trim();
  if (!input) return;
  const movie = parseSourceInput(input);
  if (movie.error) return toast(t(movie.error));
  const playable = streamUrl(movie.url, apiKey);
  if (playable.error) return toast(t(playable.error));
  net.send('source', { source: await keys.encryptJson('source', movie) });
});
dialog.addEventListener('click', (e) => e.target === dialog && dialog.close('cancel'));

// ---------- Player controls (actions go through the server, the player follows room state) ----------

// Everyone may pause / resume for the whole room; seeking stays with the creator.
function togglePlay() {
  if (!player.pb.src) return;
  stopWaitingForOwner(); // an explicit play/pause overrides the automatic wait
  net.send('control', { action: player.pb.playing ? Action.PAUSE : Action.PLAY, pos: player.expected() });
}

// ---------- The room waits while the creator's video is loading ----------
// The room's timeline runs on the server clock. If the creator's own video stalls (e.g. after
// a seek into a part of the file Drive hasn't delivered yet), the creator would fall behind
// their own room and everyone else would run ahead. So the creator's app pauses the room at
// the creator's position while loading and resumes from there once playback can continue.

// While waiting, the creator's own <video> keeps playing (player.holdLocal): a paused video
// isn't downloaded by Safari on iPhone, which would wait forever. As a safety net the wait is
// capped, after which the room resumes anyway and auto-waiting pauses for a minute.

const OWNER_STALL_MS = 1500; // short hiccups don't pause everyone
const OWNER_WAIT_MAX_MS = 10_000; // never hold everyone longer than this
const OWNER_WAIT_COOLDOWN_MS = 60_000;
let ownerStallTimer = null;
let waitingForOwner = false; // we paused the room because our video is loading
let waitStartedAt = 0;
let noAutoWaitUntil = 0;

function stopWaitingForOwner() {
  clearTimeout(ownerStallTimer);
  waitingForOwner = false;
  player.holdLocal = false;
}

video.addEventListener('waiting', () => {
  if (!isOwner || !player.pb.playing || waitingForOwner || video.ended) return;
  if (performance.now() < noAutoWaitUntil) return;
  clearTimeout(ownerStallTimer);
  ownerStallTimer = setTimeout(() => {
    if (!isOwner || !player.pb.playing || video.readyState >= 3 || video.ended) return;
    waitingForOwner = true;
    waitStartedAt = performance.now();
    player.holdLocal = true;
    net.send('control', { action: Action.PAUSE, pos: video.currentTime });
  }, OWNER_STALL_MS);
});

function resumeIfOwnerReady() {
  if (!waitingForOwner) return;
  if (!isOwner) return stopWaitingForOwner();
  const tooLong = performance.now() - waitStartedAt > OWNER_WAIT_MAX_MS;
  if (!tooLong && (video.seeking || video.readyState < 3)) return;
  const roomPaused = !player.pb.playing;
  stopWaitingForOwner();
  if (tooLong) noAutoWaitUntil = performance.now() + OWNER_WAIT_COOLDOWN_MS;
  // Ready: continue from where our video is. Gave up: continue from where the room paused.
  if (roomPaused) net.send('control', { action: Action.PLAY, pos: tooLong ? player.expected() : video.currentTime });
}
for (const ev of ['canplay', 'canplaythrough', 'playing']) {
  video.addEventListener(ev, () => {
    clearTimeout(ownerStallTimer);
    resumeIfOwnerReady();
  });
}
// "canplay" doesn't fire again if loading finished right as we paused: check periodically too.
setInterval(resumeIfOwnerReady, 500);

$('play').onclick = togglePlay;

// Mouse: click toggles playback (delayed so a double click only toggles fullscreen).
// Touch: tap shows/hides the controls, like native players.
let clickTimer = null;
video.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse') {
    if (e.button !== 0) return;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(togglePlay, 220);
  } else if (room.classList.contains('idle')) wake();
  else goIdle();
});
video.addEventListener('dblclick', () => {
  clearTimeout(clickTimer);
  toggleFullscreen();
});

$('unlock').onclick = () => {
  $('unlock').classList.add('hidden');
  player.unlock();
};
player.addEventListener('blocked', () => $('unlock').classList.remove('hidden'));

const seek = $('seek');
let seeking = false;
const setProgress = (el, frac) => el.style.setProperty('--p', `${(frac * 100).toFixed(2)}%`);

seek.addEventListener('input', () => {
  seeking = true;
  setProgress(seek, seek.value / 1000);
  if (Number.isFinite(video.duration)) $('time').textContent = `${fmtTime((seek.value / 1000) * video.duration)} / ${fmtTime(video.duration)}`;
});
seek.addEventListener('change', () => {
  seeking = false;
  if (Number.isFinite(video.duration)) net.send('control', { action: Action.SEEK, pos: (seek.value / 1000) * video.duration });
});

video.addEventListener('timeupdate', () => {
  if (seeking || !Number.isFinite(video.duration)) return;
  const frac = video.currentTime / video.duration;
  seek.value = Math.round(frac * 1000);
  setProgress(seek, frac);
  $('time').textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`;
});

video.addEventListener('waiting', () => $('buffering').classList.remove('hidden'));
video.addEventListener('playing', () => $('buffering').classList.add('hidden'));
video.addEventListener('canplay', () => $('buffering').classList.add('hidden'));
// A server movie's signed link may expire mid-film: get a fresh one once and carry on.
let relinkedFile = '';
video.addEventListener('playing', () => (relinkedFile = ''));
video.addEventListener('error', async () => {
  $('buffering').classList.add('hidden');
  if (!player.pb.src) return;
  const file = lastPlayback?.file;
  if (file && relinkedFile !== file) {
    relinkedFile = file;
    const s = await signedFileUrl(file, { fresh: true });
    if (s.url && lastPlayback?.file === file) return player.apply({ ...player.pb, src: s.url });
  }
  toast(t('player.videoError'));
});

const volume = $('volume');
volume.value = local.get('volume') ?? 1;
video.volume = volume.value;
setProgress(volume, volume.value);
function updateMute() {
  const muted = video.muted || video.volume === 0;
  $('mute').innerHTML = icon(muted ? 'mute' : 'volume', 20);
  $('mute').setAttribute('aria-label', t(muted ? 'player.unmute' : 'player.mute'));
}
volume.addEventListener('input', () => {
  video.volume = volume.value;
  video.muted = false;
  setProgress(volume, volume.value);
  local.set('volume', volume.value);
  updateMute();
});
$('mute').onclick = () => {
  video.muted = !video.muted;
  updateMute();
};
updateMute();

// ---------- Fullscreen with chat overlay ----------

const isFs = () => room.classList.contains('fs');

function renderFsButton() {
  $('fullscreen').innerHTML = icon(isFs() ? 'minimize' : 'maximize', 20);
  $('fullscreen').setAttribute('aria-label', t(isFs() ? 'player.exitFullscreen' : 'player.fullscreen'));
}

function setFsUi(on) {
  room.classList.toggle('fs', on);
  renderFsButton();
  if (!on) {
    room.classList.remove('chat-hidden');
    clearUnread();
  }
  chat.closeBar();
  // The list changes size; land on the newest message once the new layout is applied.
  requestAnimationFrame(() => chat.scrollToBottom());
  wake();
}

// iPhone Safari can't put page elements into fullscreen (only a bare <video>, in the iOS
// player). As a Home Screen app it has no browser bars, so our own fullscreen view fills the
// screen. iPadOS supports element fullscreen (prefixed in older versions).
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE =
  navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFullscreenElements = () =>
  !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
  !!(roomBody.requestFullscreen || roomBody.webkitRequestFullscreen);

async function enterFullscreen() {
  if (!IN_APP && IS_IOS && !IS_STANDALONE && !canFullscreenElements()) return iosFullscreenDialog.showModal();
  setFsUi(true);
  if (IN_APP) {
    // The HTML Fullscreen API only fills the webview, so fullscreen the window itself.
    try {
      await getCurrentWindow().setFullscreen(true);
    } catch {}
  } else if (canFullscreenElements()) {
    // The whole room body (player + chat) goes fullscreen so the chat stays visible.
    try {
      if (roomBody.requestFullscreen) await roomBody.requestFullscreen({ navigationUI: 'hide' });
      else roomBody.webkitRequestFullscreen();
    } catch {}
  }
  try {
    await screen.orientation?.lock?.('landscape');
  } catch {}
}

async function exitFullscreen() {
  if (!isFs()) return;
  setFsUi(false);
  if (IN_APP) {
    try {
      await getCurrentWindow().setFullscreen(false);
    } catch {}
  } else if (fullscreenElement()) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else document.webkitExitFullscreen();
    } catch {}
  }
  try {
    screen.orientation?.unlock?.();
  } catch {}
}

const toggleFullscreen = () => (isFs() ? exitFullscreen() : enterFullscreen());
$('fullscreen').onclick = toggleFullscreen;
renderFsButton();

for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => {
    // Browser fullscreen exited via Esc / system gesture.
    if (!fullscreenElement() && isFs() && !IN_APP) setFsUi(false);
  });
}

// iPhone in Safari: explain the Home Screen app, or fall back to the iOS video player.
const iosFullscreenDialog = $('ios-fs-dialog');
$('ios-fs-native').onclick = () => {
  iosFullscreenDialog.close();
  // Must run inside the tap. Sync keeps working: the player still drives this <video>.
  try {
    video.webkitEnterFullscreen?.();
  } catch {}
};
$('ios-fs-keep').onclick = () => {
  iosFullscreenDialog.close();
  setFsUi(true); // in-page fullscreen with the chat; Safari's bars stay visible
};
$('ios-fs-close').onclick = () => iosFullscreenDialog.close();
iosFullscreenDialog.addEventListener('click', (e) => e.target === iosFullscreenDialog && iosFullscreenDialog.close());

let unread = 0;
function bumpUnread() {
  if (!(isFs() && room.classList.contains('chat-hidden'))) return;
  unread++;
  $('unread').textContent = unread > 9 ? '9+' : unread;
  $('unread').classList.remove('hidden');
}
function clearUnread() {
  unread = 0;
  $('unread').classList.add('hidden');
}

$('chat-toggle').onclick = () => {
  const hidden = room.classList.toggle('chat-hidden');
  if (!hidden) clearUnread();
};

// ---------- Idle: auto-hide controls and fade the chat overlay ----------

let idleTimer = null;

function canIdle() {
  return !(
    picker.isOpen ||
    chat.barTarget ||
    document.activeElement === chatInput ||
    dialog.open ||
    inviteDialog.open ||
    seeking
  );
}

function goIdle() {
  if (!canIdle()) return wake();
  room.classList.add('idle');
  // Over the movie only fresh messages are visible, and they are the newest ones.
  if (isFs()) chat.scrollToBottom();
}

function wake() {
  room.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(goIdle, IDLE_MS);
}

roomBody.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && wake());
roomBody.addEventListener('pointerdown', (e) => !e.target.closest('video') && wake());
chatInput.addEventListener('focus', wake);
chatInput.addEventListener('blur', wake);

// ---------- Keyboard ----------

document.addEventListener('keydown', (e) => {
  if (room.classList.contains('hidden') || dialog.open || inviteDialog.open || iosFullscreenDialog.open) return;
  const typing = e.target.closest('input, textarea, select, .lang-picker');

  if (e.key === 'Escape') {
    if (picker.isOpen) return picker.close();
    if (chat.barTarget) return chat.closeBar();
    if (typing) return e.target.blur();
    if (isFs()) return exitFullscreen();
    return;
  }
  if (typing) return;
  wake();

  // Layout-independent keys (e.code), so shortcuts work with any keyboard language.
  if (e.code === 'Space' || e.code === 'KeyK') {
    e.preventDefault();
    togglePlay();
  } else if (e.code === 'KeyF') {
    toggleFullscreen();
  } else if (e.code === 'KeyM') {
    $('mute').click();
  } else if (e.key === 'Enter' || e.code === 'KeyC') {
    e.preventDefault();
    if (isFs()) room.classList.remove('chat-hidden');
    chatInput.focus();
  } else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && player.pb.src && isOwner) {
    e.preventDefault();
    const pos = Math.max(0, player.expected() + (e.code === 'ArrowLeft' ? -10 : 10));
    net.send('control', { action: Action.SEEK, pos });
  }
});

// ---------- Language ----------

mountLangPicker($('lang-lobby'));
mountLangPicker($('lang-room'));
onLangChange(() => {
  // Static markup is re-translated by applyI18n(); refresh what code renders.
  if (step === 'choice') renderGreeting();
  if (step === 'connecting') $('connecting-sub').textContent = t(connStatus === 'offline' ? 'connecting.retry' : 'connecting.sub');
  renderConn();
  setOwner(isOwner);
  renderUsers(lastUsers);
  renderPlayButton();
  renderFsButton();
  updateMute();
  chat.relabel();
  if (inviteDialog.open && !inviteLink) $('invite-link').textContent = t('inviteDlg.creating');
});

// ---------- Privacy ----------

// "Remember the last room": convenience vs. traces on the device.
const rememberBox = $('remember-rooms');
rememberBox.checked = remembersRooms();
rememberBox.addEventListener('change', () => {
  local.set(KEY_REMEMBER, rememberBox.checked ? '1' : '0');
  if (!rememberBox.checked) {
    local.remove(KEY_LAST_ROOM);
    $('resume').classList.add('hidden');
  }
});

// Erase everything this app stored on the device (keeps only the UI language).
$('wipe-data').onclick = () => {
  if (!confirm(t('privacy.wipeConfirm'))) return;
  const lang = local.get('lang');
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {}
  if (lang) local.set('lang', lang);
  location.replace(location.pathname);
};

// Creator: delete the room's chat history on the server for everyone.
$('clear-history').onclick = () => {
  if (confirm(t('chat.clearConfirm'))) net.send('clearHistory', {});
};

// ---------- Start ----------

showStep('connecting');
renderConn();
// Invite links / reloads: try a stored token first (full access or this room's guest
// session), and redeem the one-time invite only if needed.
(async () => {
  const guestToken = pendingCode ? readRoomEntry(KEY_GUEST_TOKENS, pendingCode, await roomKeyOf(pendingCode)) : '';
  net.start(local.get(KEY_TOKEN) || guestToken || '', openedInvite);
})();
