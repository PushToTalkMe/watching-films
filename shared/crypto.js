// End-to-end encryption for room content (Web Crypto: browsers, Tauri webviews, Node 20+).
//
// Room code = 16 random bytes (128-bit secret) as base64url, 22 chars. It is shared only
// between participants (inside the invite link's #fragment, never sent to the server).
// From it, HKDF-SHA256 derives:
//   - roomId  — what the server sees; one-way, reveals nothing about the key
//   - aesKey  — AES-256-GCM for all content
//   - tagKey  — HMAC-SHA256 for opaque reaction tags (server groups equal emoji blindly)
//
// Ciphertext format: [version=1][12-byte random IV][AES-GCM ciphertext + 16-byte tag].
// Plaintext is padded to 32-byte blocks to hide exact lengths, and every value is bound
// to its room and field through AES-GCM additional data, so the server can't move a blob
// from one field to another (e.g. a name into a chat message).

const VERSION = 1;
const IV_BYTES = 12;
const PAD_BLOCK = 32;
const SALT = 'pushtowatch/e2e/v1';

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: true });

export const ROOM_CODE_RE = /^[A-Za-z0-9_-]{22}$/;

export function toBase64Url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** True where Web Crypto is available (needs a secure context: https, localhost or the app). */
export function cryptoAvailable() {
  return !!globalThis.crypto?.subtle;
}

export function newRoomCode() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

function pad(bytes) {
  const out = new Uint8Array(Math.ceil((bytes.length + 1) / PAD_BLOCK) * PAD_BLOCK);
  out.set(bytes);
  out[bytes.length] = 0x80; // ISO/IEC 7816-4 padding
  return out;
}

function unpad(bytes) {
  let i = bytes.length - 1;
  while (i >= 0 && bytes[i] === 0) i--;
  if (i < 0 || bytes[i] !== 0x80) throw new Error('bad padding');
  return bytes.subarray(0, i);
}

/**
 * Derives the room keys from a room code.
 * @returns {Promise<{roomId: string, encrypt: Function, decrypt: Function, encryptJson: Function, decryptJson: Function, tag: Function}>}
 */
export async function openRoom(code) {
  if (!ROOM_CODE_RE.test(code)) throw new Error('Некорректный код комнаты');
  const secret = fromBase64Url(code);
  const ikm = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(SALT), info: te.encode(info) });

  const roomId = toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(hkdf('room-id'), ikm, 96)));
  const aesKey = await crypto.subtle.deriveKey(hkdf('aes-256-gcm'), ikm, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const tagKey = await crypto.subtle.deriveKey(
    hkdf('reaction-tag'),
    ikm,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );

  const aad = (field) => te.encode(`${roomId}|${field}`);

  /** Encrypts a string for the given field ('name', 'chat', 'source', 'emoji'). */
  async function encrypt(field, text) {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(field) }, aesKey, pad(te.encode(text))),
    );
    const out = new Uint8Array(1 + IV_BYTES + ct.length);
    out[0] = VERSION;
    out.set(iv, 1);
    out.set(ct, 1 + IV_BYTES);
    return out;
  }

  /** Decrypts a blob produced by encrypt() for the same field. Throws if tampered with. */
  async function decrypt(field, blob) {
    if (!(blob instanceof Uint8Array) || blob.length < 1 + IV_BYTES + 16 || blob[0] !== VERSION) {
      throw new Error('bad ciphertext');
    }
    const iv = blob.subarray(1, 1 + IV_BYTES);
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad(field) },
      aesKey,
      blob.subarray(1 + IV_BYTES),
    );
    return td.decode(unpad(new Uint8Array(pt)));
  }

  return {
    roomId,
    encrypt,
    decrypt,
    encryptJson: (field, obj) => encrypt(field, JSON.stringify(obj)),
    decryptJson: async (field, blob) => JSON.parse(await decrypt(field, blob)),
    /** Deterministic opaque tag for a value (same emoji → same tag within the room). */
    async tag(value) {
      const mac = new Uint8Array(await crypto.subtle.sign('HMAC', tagKey, te.encode(value)));
      return toBase64Url(mac.subarray(0, 16));
    },
  };
}
