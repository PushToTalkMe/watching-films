// Movie links are end-to-end encrypted, so the server can't resolve them anymore:
// clients turn a Google Drive link (or a direct https URL) into a streamable URL themselves.

const DRIVE_ID = '[a-zA-Z0-9_-]{10,}';

export function driveFileId(raw) {
  return (
    raw.match(new RegExp(`drive\\.google\\.com/file/d/(${DRIVE_ID})`))?.[1] ||
    raw.match(new RegExp(`drive\\.google\\.com/.*[?&]id=(${DRIVE_ID})`))?.[1] ||
    (/^[a-zA-Z0-9_-]{25,}$/.test(raw) ? raw : null)
  );
}

/**
 * Validates a user-entered link. Returns { url, title } to be encrypted and shared,
 * or { error }.
 */
export function parseSourceInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'Пустая ссылка' };
  const id = driveFileId(raw);
  if (id) return { url: raw, title: `Google Drive · ${id.slice(0, 8)}…` };
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return { url: url.href, title: decodeURIComponent(url.pathname.split('/').pop() || url.host) };
  } catch {
    return { error: 'Не похоже на ссылку Google Drive или на прямую ссылку на видео' };
  }
}

/** Turns a shared (decrypted) link into the URL the <video> element plays. */
export function streamUrl(url, apiKey) {
  const id = driveFileId(url);
  if (!id) return { src: url };
  if (!apiKey) return { error: 'На сервере не задан GOOGLE_API_KEY — ссылки Google Drive недоступны' };
  return { src: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(apiKey)}` };
}
