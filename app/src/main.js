import './style.css';
import { Net } from './net.js';
import { SyncPlayer } from './player.js';
import { Action } from 'shared';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

const IN_APP = isTauri();
// Public web address of the client, used for shareable links (optional).
const PUBLIC_URL = import.meta.env.VITE_PUBLIC_URL || (IN_APP ? '' : `${location.origin}${location.pathname}`);

const $ = (id) => document.getElementById(id);

const storage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

function randomRoomId(len = 10) {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => abc[b % abc.length]).join('');
}

function parseRoomCode(input) {
  const s = input.trim();
  try {
    return new URL(s).searchParams.get('room') || '';
  } catch {
    return s;
  }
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
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

// ---------- Lobby ----------

const nameInput = $('name');
nameInput.value = storage.get('name') || '';

const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('room-code').value = urlRoom;

function enter(roomId) {
  const name = nameInput.value.trim();
  if (!name) {
    $('lobby-error').textContent = 'Введите имя';
    nameInput.focus();
    return;
  }
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(roomId)) {
    $('lobby-error').textContent = 'Некорректный код комнаты';
    return;
  }
  storage.set('name', name);
  history.replaceState(null, '', `?room=${roomId}`);
  startRoom(roomId, name);
}

$('create').onclick = () => enter(randomRoomId());
$('join').onclick = () => enter(parseRoomCode($('room-code').value));
$('room-code').addEventListener('keydown', (e) => e.key === 'Enter' && $('join').click());
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') ($('room-code').value ? $('join') : $('create')).click();
});

// ---------- Room ----------

const net = new Net();
const video = $('video');
const player = new SyncPlayer(video, net);
let myId = null;

function startRoom(roomId, name) {
  $('lobby').classList.add('hidden');
  $('room').classList.remove('hidden');
  $('room-id').textContent = roomId;
  net.connect({ room: roomId, name });
}

$('copy-link').textContent = PUBLIC_URL ? 'Копировать ссылку' : 'Копировать код';
$('copy-link').onclick = async () => {
  const code = $('room-id').textContent;
  const text = PUBLIC_URL ? `${PUBLIC_URL}?room=${code}` : code;
  try {
    await navigator.clipboard.writeText(text);
    toast(PUBLIC_URL ? 'Ссылка скопирована' : 'Код комнаты скопирован');
  } catch {
    prompt('Скопируйте:', text);
  }
};

net.addEventListener('status', ({ detail }) => {
  const el = $('conn');
  el.className = `conn ${detail}`;
  el.title = { online: 'Подключено', connecting: 'Подключение…', offline: 'Нет связи, переподключение…' }[detail];
});

net.addEventListener('message', ({ detail: { case: kind, value } }) => {
  switch (kind) {
    case 'joined':
      myId = value.you.id;
      $('messages').replaceChildren();
      value.history.forEach(addChat);
      renderUsers(value.users);
      onPlayback(value.playback);
      break;
    case 'users':
      renderUsers(value.users);
      break;
    case 'chat':
      addChat(value);
      break;
    case 'system':
      addSystem(value.text);
      break;
    case 'playback':
      onPlayback(value.playback);
      if (value.action === Action.SOURCE) addSystem(`${value.by} включил новый фильм`);
      break;
    case 'error':
      toast(value.msg);
      break;
  }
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

function onPlayback(pb) {
  player.apply(pb);
  updateWakeLock();
  $('placeholder').classList.toggle('hidden', !!pb.src);
  $('now-playing').textContent = pb.src ? `Сейчас: ${pb.title || ''}` : '';
  updatePlayButton();
}

// ---------- Users & chat ----------

function renderUsers(users) {
  $('user-count').textContent = `(${users.length})`;
  $('users').replaceChildren(
    ...users.map((u) => {
      const li = document.createElement('li');
      li.textContent = u.id === myId ? `${u.name} (вы)` : u.name;
      return li;
    }),
  );
}

function appendMessage(li) {
  const list = $('messages');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.append(li);
  if (atBottom) list.scrollTop = list.scrollHeight;
}

function addChat({ from, name, text, ts }) {
  const li = document.createElement('li');
  li.className = from === myId ? 'msg mine' : 'msg';
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = `${name} · ${new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const body = document.createElement('div');
  body.textContent = text;
  li.append(meta, body);
  appendMessage(li);
}

function addSystem(text) {
  const li = document.createElement('li');
  li.className = 'msg system';
  li.textContent = text;
  appendMessage(li);
}

$('chat-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;
  if (net.send('chat', { text })) input.value = '';
  else toast('Нет соединения');
};

$('source-form').onsubmit = (e) => {
  e.preventDefault();
  const url = $('source').value.trim();
  if (!url) return;
  net.send('source', { url });
  $('source').value = '';
};

// ---------- Controls (actions go through the server, the player follows room state) ----------

function updatePlayButton() {
  $('play').textContent = player.pb.playing ? '⏸' : '▶';
}

function togglePlay() {
  if (!player.pb.src) return;
  net.send('control', { action: player.pb.playing ? Action.PAUSE : Action.PLAY, pos: player.expected() });
}

$('play').onclick = togglePlay;
video.onclick = togglePlay;

$('unlock').onclick = () => {
  $('unlock').classList.add('hidden');
  player.unlock();
};
player.addEventListener('blocked', () => $('unlock').classList.remove('hidden'));

const seek = $('seek');
let seeking = false;
seek.addEventListener('input', () => {
  seeking = true;
  if (Number.isFinite(video.duration)) $('time').textContent = `${fmtTime((seek.value / 1000) * video.duration)} / ${fmtTime(video.duration)}`;
});
seek.addEventListener('change', () => {
  seeking = false;
  if (Number.isFinite(video.duration)) net.send('control', { action: Action.SEEK, pos: (seek.value / 1000) * video.duration });
});

video.addEventListener('timeupdate', () => {
  if (seeking || !Number.isFinite(video.duration)) return;
  seek.value = Math.round((video.currentTime / video.duration) * 1000);
  $('time').textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`;
});

video.addEventListener('waiting', () => $('buffering').classList.remove('hidden'));
video.addEventListener('playing', () => $('buffering').classList.add('hidden'));
video.addEventListener('canplay', () => $('buffering').classList.add('hidden'));
video.addEventListener('error', () => {
  if (player.pb.src) toast('Не удалось загрузить видео. Проверьте доступ к файлу и формат (MP4, H.264).');
});

const volume = $('volume');
volume.value = storage.get('volume') ?? 1;
video.volume = volume.value;
volume.addEventListener('input', () => {
  video.volume = volume.value;
  video.muted = false;
  storage.set('volume', volume.value);
  updateMute();
});
function updateMute() {
  $('mute').textContent = video.muted || video.volume === 0 ? '🔇' : '🔊';
}
$('mute').onclick = () => {
  video.muted = !video.muted;
  updateMute();
};

// In the app the HTML Fullscreen API only fills the window, so fullscreen the window itself
// and stretch the player over the page.
async function setAppFullscreen(on) {
  $('player').classList.toggle('maximized', on);
  try {
    await getCurrentWindow().setFullscreen(on);
  } catch {}
}

$('fullscreen').onclick = () => {
  if (IN_APP) return setAppFullscreen(!$('player').classList.contains('maximized'));
  const el = $('player');
  if (document.fullscreenElement) document.exitFullscreen();
  else (el.requestFullscreen?.() ?? video.webkitEnterFullscreen?.());
};

video.addEventListener('dblclick', () => $('fullscreen').click());

document.addEventListener('keydown', (e) => {
  if ($('room').classList.contains('hidden') || e.target.closest('input')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'f' || e.key === 'а') {
    $('fullscreen').click();
  } else if (e.key === 'Escape' && $('player').classList.contains('maximized')) {
    setAppFullscreen(false);
  }
});
