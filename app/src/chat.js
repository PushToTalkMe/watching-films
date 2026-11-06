import { icon } from './icons.js';
import { QUICK_REACTIONS, isEmojiOnly } from './emoji.js';
import { getLocale, t } from './i18n.js';

const GROUP_WINDOW_MS = 3 * 60 * 1000;
const FRESH_MS = 8000; // how long a new message stays visible over the video in fullscreen
const LONG_PRESS_MS = 450;

// A fixed set of clearly distinct hues (red, orange, amber, green, teal, sky, blue, violet,
// purple, pink): picking any hue on the wheel often gives near-identical greens.
const AVATAR_HUES = [355, 22, 42, 140, 172, 198, 222, 258, 285, 322];

/** Stable avatar hue for a user id. */
export function avatarHue(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR_HUES[h % AVATAR_HUES.length];
}

export function initials(name) {
  return [...String(name).trim()][0]?.toUpperCase() || '?';
}

const MAX_REACTOR_AVATARS = 3;

/** Small stacked avatars of the people who reacted (instead of a bare count). */
function reactorAvatars(r) {
  const stack = document.createElement('span');
  stack.className = 'rx-avatars';
  stack.setAttribute('aria-hidden', 'true');
  r.userIds.slice(0, MAX_REACTOR_AVATARS).forEach((id, i) => {
    const a = document.createElement('span');
    a.className = 'rx-avatar';
    a.style.setProperty('--hue', avatarHue(id));
    a.textContent = initials(r.names[i] || '?');
    stack.append(a);
  });
  const rest = r.userIds.length - MAX_REACTOR_AVATARS;
  if (rest > 0) {
    const more = document.createElement('span');
    more.className = 'rx-more';
    more.textContent = `+${rest}`;
    stack.append(more);
  }
  return stack;
}

const fmtTime = (ts) => new Date(ts).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export class Chat {
  /**
   * @param {object} o
   * @param {HTMLElement} o.list        <ul> with messages
   * @param {HTMLElement} o.bar         quick reaction bar element
   * @param {HTMLElement} o.container   positioned ancestor for the bar
   * @param {import('./emoji.js').EmojiPicker} o.picker
   * @param {(messageId: string, emoji: string) => void} o.onReact
   * @param {() => string} o.myId
   */
  constructor({ list, bar, container, picker, onReact, myId }) {
    Object.assign(this, { list, bar, container, picker, onReact, myId });
    this.barTarget = null;
    // Whether the list is "stuck" to the newest message. Kept across layout changes
    // (fullscreen, rotation, on-screen keyboard), which otherwise leave the scroll mid-list.
    this.stick = true;
    list.addEventListener('scroll', () => (this.stick = this.#nearBottom()), { passive: true });
    new ResizeObserver(() => this.stick && this.scrollToBottom()).observe(list);

    this.relabel();

    bar.addEventListener('click', (e) => {
      const id = this.barTarget;
      if (!id) return;
      const quick = e.target.closest('.rb-emoji');
      if (quick) {
        this.onReact(id, quick.dataset.emoji);
        this.closeBar();
      } else if (e.target.closest('.rb-more')) {
        this.closeBar();
        this.picker.open((emoji) => {
          this.onReact(id, emoji);
          this.picker.close();
        }, 'react');
      }
    });

    list.addEventListener('click', (e) => {
      const chip = e.target.closest('.rx');
      if (chip) {
        const id = chip.closest('.msg').dataset.id;
        if (chip.classList.contains('rx-add')) this.openBar(chip.closest('.msg'));
        else this.onReact(id, chip.dataset.emoji);
        return;
      }
      const btn = e.target.closest('.msg-react-btn');
      if (btn) this.openBar(btn.closest('.msg'));
    });

    list.addEventListener('dblclick', (e) => {
      const li = e.target.closest('.msg[data-id]');
      if (li && !e.target.closest('.rx')) {
        window.getSelection()?.removeAllRanges();
        this.onReact(li.dataset.id, '❤️');
      }
    });

    // Right click (desktop) or long press (touch) opens the reaction bar.
    list.addEventListener('contextmenu', (e) => {
      const li = e.target.closest('.msg[data-id]');
      if (!li) return;
      e.preventDefault();
      this.openBar(li);
    });
    this.#setupLongPress();

    document.addEventListener('pointerdown', (e) => {
      if (this.barTarget && !this.bar.contains(e.target) && !e.target.closest('.msg-react-btn, .rx-add')) this.closeBar();
    });
    list.addEventListener('scroll', () => this.closeBar(), { passive: true });
  }

  /** Re-renders language-dependent parts: reaction bar, notices, aria labels, times. */
  relabel() {
    for (const li of this.list.querySelectorAll('.sys[data-i18n-key]')) {
      li.textContent = t(li.dataset.i18nKey, JSON.parse(li.dataset.i18nParams || '{}'));
    }
    for (const b of this.list.querySelectorAll('.msg-react-btn')) b.setAttribute('aria-label', t('chat.react'));
    for (const b of this.list.querySelectorAll('.rx-add')) b.setAttribute('aria-label', t('chat.addReaction'));
    for (const li of this.list.querySelectorAll('.msg[data-ts]')) {
      const time = li.querySelector('.msg-time');
      if (time) time.textContent = fmtTime(Number(li.dataset.ts));
    }
    this.bar.innerHTML =
      QUICK_REACTIONS.map(
        (e) => `<button type="button" class="rb-emoji" data-emoji="${e}" aria-label="${t('chat.reactWith', { emoji: e })}">${e}</button>`,
      ).join('') + `<button type="button" class="rb-more" aria-label="${t('chat.moreReactions')}">${icon('smilePlus', 18)}</button>`;
  }

  #setupLongPress() {
    let timer = null;
    let start = null;
    const cancel = () => {
      clearTimeout(timer);
      timer = null;
    };
    this.list.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      const li = e.target.closest('.msg[data-id]');
      if (!li || e.target.closest('.rx')) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        navigator.vibrate?.(10);
        this.openBar(li);
      }, LONG_PRESS_MS);
    });
    this.list.addEventListener('pointermove', (e) => {
      if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
    });
    this.list.addEventListener('pointerup', cancel);
    this.list.addEventListener('pointercancel', cancel);
  }

  openBar(li) {
    this.barTarget = li.dataset.id;
    this.list.querySelectorAll('.msg.targeted').forEach((m) => m.classList.remove('targeted'));
    li.classList.add('targeted');
    this.bar.classList.remove('hidden');

    const c = this.container.getBoundingClientRect();
    const m = li.getBoundingClientRect();
    const bw = this.bar.offsetWidth;
    const bh = this.bar.offsetHeight;
    let left = m.right - c.left - bw - 8;
    left = Math.max(8, Math.min(left, c.width - bw - 8));
    let top = m.top - c.top - bh - 6;
    if (top < 8) top = m.bottom - c.top + 6;
    this.bar.style.left = `${left}px`;
    this.bar.style.top = `${top}px`;
  }

  closeBar() {
    if (!this.barTarget) return;
    this.barTarget = null;
    this.bar.classList.add('hidden');
    this.list.querySelectorAll('.msg.targeted').forEach((m) => m.classList.remove('targeted'));
  }

  reset(history) {
    this.list.replaceChildren();
    for (const m of history) this.add(m, { fresh: false });
    this.scrollToBottom();
  }

  scrollToBottom() {
    this.list.scrollTop = this.list.scrollHeight;
    this.stick = true;
  }

  #nearBottom() {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
  }

  #append(li, force) {
    this.list.append(li);
    if (force || this.stick) this.scrollToBottom();
  }

  #markFresh(li) {
    li.classList.add('fresh');
    setTimeout(() => li.classList.remove('fresh'), FRESH_MS);
  }

  add(msg, { fresh = true } = {}) {
    const mine = msg.from === this.myId();
    const prev = this.list.lastElementChild;
    const grouped =
      prev?.dataset.from === msg.from && msg.ts - Number(prev.dataset.ts) < GROUP_WINDOW_MS && prev.classList.contains('msg');

    const li = document.createElement('li');
    li.className = `msg${mine ? ' mine' : ''}${grouped ? ' grouped' : ''}`;
    li.dataset.id = msg.id;
    li.dataset.from = msg.from;
    li.dataset.ts = msg.ts;
    li.style.setProperty('--hue', avatarHue(msg.from));

    // Telegram-like layout: others on the left with avatar and name, mine on the right.
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = initials(msg.name);

    const emojiOnly = isEmojiOnly(msg.text);
    const bubble = document.createElement('div');
    bubble.className = `bubble${emojiOnly ? ' emoji-only' : ''}`;

    const name = document.createElement('div');
    name.className = 'msg-name';
    name.textContent = msg.name;

    const body = document.createElement('div');
    body.className = 'msg-text';
    body.textContent = msg.text;
    // Time floats into the bottom-right corner of the last text line.
    const time = document.createElement('time');
    time.className = 'msg-time';
    time.textContent = fmtTime(msg.ts);
    time.dateTime = new Date(msg.ts).toISOString();
    body.append(time);

    const reactions = document.createElement('div');
    reactions.className = 'reactions';

    bubble.append(name, body, reactions);

    const reactBtn = document.createElement('button');
    reactBtn.type = 'button';
    reactBtn.className = 'msg-react-btn';
    reactBtn.setAttribute('aria-label', t('chat.react'));
    reactBtn.innerHTML = icon('smilePlus', 16);

    li.append(avatar, bubble, reactBtn);
    this.#renderReactions(li, msg.reactions || []);
    if (fresh) this.#markFresh(li);
    this.#append(li, mine);
    return li;
  }

  /** System notice from an i18n key; re-translated by relabel() when the language changes. */
  notice(key, params = {}) {
    const li = document.createElement('li');
    li.className = 'sys';
    li.dataset.i18nKey = key;
    li.dataset.i18nParams = JSON.stringify(params);
    li.textContent = t(key, params);
    this.#markFresh(li);
    this.#append(li);
  }

  updateReactions(messageId, reactions) {
    const li = this.list.querySelector(`.msg[data-id="${CSS.escape(messageId)}"]`);
    if (!li) return;
    this.#renderReactions(li, reactions);
    if (this.stick) this.scrollToBottom();
  }

  #renderReactions(li, reactions) {
    const box = li.querySelector('.reactions');
    const me = this.myId();
    box.replaceChildren(
      ...reactions.map((r) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `rx${r.userIds.includes(me) ? ' mine' : ''}`;
        b.dataset.emoji = r.emoji;
        b.title = r.names.join(', ');
        b.setAttribute('aria-label', `${r.emoji} ${r.userIds.length}: ${r.names.join(', ')}`);
        b.setAttribute('aria-pressed', r.userIds.includes(me));
        const e = document.createElement('span');
        e.className = 'rx-emoji';
        e.textContent = r.emoji;
        b.append(e, reactorAvatars(r));
        return b;
      }),
    );
    if (reactions.length) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'rx rx-add';
      add.setAttribute('aria-label', t('chat.addReaction'));
      add.innerHTML = icon('smilePlus', 14);
      box.append(add);
    }
    li.classList.toggle('has-reactions', reactions.length > 0);
  }
}
