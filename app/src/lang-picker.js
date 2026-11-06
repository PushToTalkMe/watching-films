// Language dropdown styled like the rest of the app (a native <select> opens an OS-styled list).
// Accessible: button + listbox, arrow keys / Home / End, Enter or Space to pick, Esc / Tab to close.
import { LANGUAGES, getLang, onLangChange, setLang, t } from './i18n.js';
import { icon } from './icons.js';

let openPicker = null; // only one menu open at a time

export function mountLangPicker(root) {
  const id = root.id || `lang-${Math.random().toString(36).slice(2)}`;
  root.innerHTML = `
    <button type="button" class="lang-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-menu">
      ${icon('globe', 15)}<span class="lang-current"></span>${icon('chevronDown', 14, 'lang-chevron')}
    </button>
    <ul class="lang-menu" id="${id}-menu" role="listbox" tabindex="-1" hidden>
      ${Object.entries(LANGUAGES)
        .map(
          ([code, { label }]) =>
            `<li role="option" class="lang-option" data-lang="${code}" lang="${code}" tabindex="-1">
               <span>${label}</span>${icon('check', 15, 'lang-check')}
             </li>`,
        )
        .join('')}
    </ul>`;

  const btn = root.querySelector('.lang-btn');
  const menu = root.querySelector('.lang-menu');
  const options = [...menu.querySelectorAll('.lang-option')];

  function sync() {
    const code = getLang();
    root.querySelector('.lang-current').textContent = LANGUAGES[code].label;
    btn.setAttribute('aria-label', `${t('lang.label')}: ${LANGUAGES[code].label}`);
    menu.setAttribute('aria-label', t('lang.label'));
    for (const o of options) o.setAttribute('aria-selected', String(o.dataset.lang === code));
  }

  function open() {
    if (openPicker && openPicker !== close) openPicker();
    openPicker = close;
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    root.classList.add('open');
    (options.find((o) => o.dataset.lang === getLang()) || options[0]).focus();
  }

  function close({ focusButton = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    root.classList.remove('open');
    if (openPicker === close) openPicker = null;
    if (focusButton) btn.focus();
  }

  function pick(code) {
    setLang(code);
    close({ focusButton: true });
  }

  btn.addEventListener('click', () => (menu.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open();
    }
  });

  menu.addEventListener('click', (e) => {
    const o = e.target.closest('.lang-option');
    if (o) pick(o.dataset.lang);
  });

  menu.addEventListener('keydown', (e) => {
    const i = options.indexOf(document.activeElement);
    const focus = (n) => options[(n + options.length) % options.length].focus();
    if (e.key === 'ArrowDown') focus(i + 1);
    else if (e.key === 'ArrowUp') focus(i - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(options.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      if (i >= 0) pick(options[i].dataset.lang);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      close({ focusButton: true });
    } else if (e.key === 'Tab') close();
    else return;
    e.preventDefault();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!root.contains(e.target)) close();
  });

  sync();
  onLangChange(sync);
}
