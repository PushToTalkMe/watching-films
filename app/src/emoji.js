import { icon } from './icons.js';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

const CATEGORIES = [
  {
    id: 'smileys',
    icon: 'smile',
    label: 'Смайлы',
    emojis:
      '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾 🙈 🙉 🙊',
  },
  {
    id: 'gestures',
    icon: 'hand',
    label: 'Жесты',
    emojis:
      '👍 👎 👏 🙌 👐 🤲 🤝 🙏 ✌️ 🤞 🫰 🤟 🤘 🤙 👌 🤌 🤏 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 💪 🫡 🫶 🙋 🙅 🙆 🤷 🤦 🙇 💁 🧠 👀 👁️ 👄 💋',
  },
  {
    id: 'hearts',
    icon: 'heart',
    label: 'Сердца',
    emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❤️‍🩹 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤',
  },
  {
    id: 'movie',
    icon: 'popcorn',
    label: 'Кино и еда',
    emojis:
      '🍿 🎬 🎥 📽️ 🎞️ 📺 🎭 🎟️ 🎫 🏆 🥇 🎮 🎧 🎵 🎶 🎤 🥤 🧃 ☕ 🍵 🍺 🍻 🥂 🍷 🍸 🍹 🍕 🍔 🍟 🌭 🌮 🌯 🍣 🍜 🍝 🥗 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 🍦 🍓 🍉 🍌 🍎 🥑',
  },
  {
    id: 'misc',
    icon: 'sparkles',
    label: 'Разное',
    emojis:
      '🔥 ✨ ⭐ 🌟 ⚡ ☀️ 🌙 🌈 ☁️ ❄️ 🌊 🎉 🎊 🎈 🎁 🎀 🪄 🔮 💎 👑 🚀 🛸 ⏰ ⏳ 📌 📍 🔔 🔕 📣 💡 🔑 🔒 🧸 🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🦄 🐝 🦋 🐢 🐍 🦖 🐙 🐬 🐳 🌹 🌸 🌻 🌵 🍀 ✅ ❌ ❓ ❗ ⚠️ 🆗 🆒 🆕 🔞',
  },
  {
    id: 'flags',
    icon: 'flag',
    label: 'Флаги',
    emojis: '🏳️ 🏴 🏁 🚩 🏳️‍🌈 🇷🇺 🇺🇦 🇧🇾 🇰🇿 🇺🇸 🇬🇧 🇩🇪 🇫🇷 🇮🇹 🇪🇸 🇯🇵 🇰🇷 🇨🇳 🇹🇷 🇬🇪 🇦🇲 🇺🇿',
  },
].map((c) => ({ ...c, emojis: c.emojis.split(' ') }));

const RECENT_KEY = 'recentEmojis';
const RECENT_MAX = 24;

function loadRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(e) {
  const list = [e, ...loadRecent().filter((x) => x !== e)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {}
}

/** True if the text consists only of 1–3 emoji (rendered larger, like messengers do). */
export function isEmojiOnly(text) {
  const t = text.replace(/\s/g, '');
  if (!t || t.length > 40) return false;
  if (!/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️)+$/u.test(t)) return false;
  if (/^[\d#*]+$/.test(t)) return false;
  const count = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(t)].length : t.length / 2;
  return count <= 3;
}

/**
 * Emoji picker popover. One instance is reused for both inserting emoji into the composer
 * and for picking an arbitrary reaction — the caller passes the handler on open().
 */
export class EmojiPicker {
  constructor(el) {
    this.el = el;
    this.onPick = null;
    this.el.innerHTML = `
      <div class="ep-tabs" role="tablist"></div>
      <div class="ep-body" tabindex="-1"></div>`;
    this.tabs = this.el.querySelector('.ep-tabs');
    this.body = this.el.querySelector('.ep-body');

    const allTabs = [{ id: 'recent', icon: 'clock', label: 'Недавние' }, ...CATEGORIES];
    this.tabs.innerHTML = allTabs
      .map((c) => `<button type="button" class="ep-tab" data-cat="${c.id}" role="tab" title="${c.label}" aria-label="${c.label}">${icon(c.icon, 18)}</button>`)
      .join('');

    this.tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.ep-tab');
      if (!btn) return;
      this.body.querySelector(`[data-section="${btn.dataset.cat}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });

    this.body.addEventListener('click', (e) => {
      const btn = e.target.closest('.ep-emoji');
      if (!btn) return;
      rememberEmoji(btn.textContent);
      this.onPick?.(btn.textContent);
    });

    // Highlight the tab of the section currently in view.
    this.body.addEventListener('scroll', () => this.#syncTab(), { passive: true });

    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    });
  }

  #render() {
    const recent = loadRecent();
    const sections = [
      { id: 'recent', label: 'Недавние', emojis: recent.length ? recent : QUICK_REACTIONS },
      ...CATEGORIES,
    ];
    this.body.innerHTML = sections
      .map(
        (s) => `
        <section class="ep-section" data-section="${s.id}">
          <h4>${s.label}</h4>
          <div class="ep-grid">${s.emojis.map((e) => `<button type="button" class="ep-emoji" aria-label="${e}">${e}</button>`).join('')}</div>
        </section>`,
      )
      .join('');
    this.body.scrollTop = 0;
    this.#syncTab();
  }

  #syncTab() {
    const top = this.body.scrollTop + 8;
    let current = 'recent';
    for (const s of this.body.querySelectorAll('.ep-section')) {
      if (s.offsetTop - this.body.offsetTop <= top) current = s.dataset.section;
    }
    for (const t of this.tabs.children) t.classList.toggle('active', t.dataset.cat === current);
  }

  get isOpen() {
    return !this.el.classList.contains('hidden');
  }

  open(onPick, mode = 'insert') {
    this.onPick = onPick;
    this.el.dataset.mode = mode;
    this.#render();
    this.el.classList.remove('hidden');
  }

  close() {
    this.el.classList.add('hidden');
    this.onPick = null;
  }
}
