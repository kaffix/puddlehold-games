// Seat keys: a guest who reloads comes back to their own hero (SV-08). The tab keeps a random
// key (sessionStorage). A host only ever gets a key derived for its own room and keeps only a
// short tag of that, so whatever a host saw is worth nothing in another room.
export const KEY_RE = /^[0-9a-f]{32}$/;
export const TAG_RE = /^[0-9a-f]{24}$/;

const hex = (bytes, n) => [...new Uint8Array(bytes)].slice(0, n).map((x) => x.toString(16).padStart(2, '0')).join('');

export function newKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return hex(b, 16);
}

async function digest(text, cryptoObj) {
  return cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

// What the guest sends when joining `room`.
export async function roomKey(key, room, cryptoObj = globalThis.crypto) {
  if (typeof key !== 'string' || !KEY_RE.test(key) || typeof room !== 'string' || !room) return null;
  return hex(await digest(`survivor-seat:${room}:${key}`, cryptoObj), 16);
}

// What the host keeps of it.
export async function seatTag(rk, cryptoObj = globalThis.crypto) {
  if (typeof rk !== 'string' || !KEY_RE.test(rk)) return null;
  return hex(await digest(`survivor-tag:${rk}`, cryptoObj), 12);
}
