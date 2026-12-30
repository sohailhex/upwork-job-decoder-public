'use strict';
// Rules shared by the computer and the phone for keeping their saved data the same.
// The computer holds the main copy; the phone keeps the last 30 days.

const PHONE_DAYS = 30;
const DEFAULT_PORT = 47800;
const BATCH_BYTES = 1500000;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U: easy to type from a screen

const subtle = () => globalThis.crypto.subtle;
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const b64 = (u8) => Buffer.from(u8).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(String(s), 'base64'));
const utf8 = (s) => new TextEncoder().encode(s);

/** 16 random characters (80 bits), shown as XXXX-XXXX-XXXX-XXXX. */
function newCode() { return Array.from(random(16), (b) => ALPHABET[b & 31]).join('').replace(/(.{4})(?=.)/g, '$1-'); }
function normCode(code) {
  const c = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === 16 && [...c].every((x) => ALPHABET.includes(x)) ? c : '';
}

async function deriveKey(code) {
  const c = normCode(code);
  if (!c) throw new Error('The pairing code has 16 letters and numbers. Check it on the computer.');
  const base = await subtle().importKey('raw', utf8(c), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', salt: utf8('upwork-job-decoder-sync-v1'), iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Encrypt an object. `side` ('request' or 'reply') stops one being passed off as the other. */
async function seal(key, obj, side) {
  const iv = random(12);
  const data = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: utf8(side) }, key, utf8(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, iv: b64(iv), data: b64(new Uint8Array(data)) });
}
async function open(key, text, side) {
  const env = JSON.parse(text);
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(env.iv), additionalData: utf8(side) }, key, unb64(env.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

/** Home-network (private) IPv4 addresses only. */
function isHomeAddress(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || ''));
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return false;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}
/** "192.168.1.5" or "192.168.1.5:47800" -> "192.168.1.5:47800", or '' when it is not usable. */
function parseAddress(text) {
  const m = /^(?:http:\/\/)?([\d.]+)(?::(\d{1,5}))?\/?$/.exec(String(text || '').trim());
  if (!m || !isHomeAddress(m[1])) return '';
  const port = Number(m[2] || DEFAULT_PORT);
  return port > 0 && port < 65536 ? `${m[1]}:${port}` : '';
}

/** Learning-list marks: for each skill the latest change wins, including "un-mark". */
function mergeLearn(desk, deskGone, phone, phoneGone) {
  const learn = {}; const gone = {};
  for (const id of new Set([desk, deskGone, phone, phoneGone].flatMap((o) => Object.keys(o || {})))) {
    const d = (desk || {})[id]; const p = (phone || {})[id];
    const set = d && p ? ((p.updated || 0) > (d.updated || 0) ? p : d) : d || p;
    const removed = Math.max((deskGone || {})[id] || 0, (phoneGone || {})[id] || 0);
    if (set && (set.updated || 0) > removed) learn[id] = set; else if (removed) gone[id] = removed;
  }
  return { learn, gone };
}

/** Profile for proposals: the latest edit wins; if neither was dated, a filled-in one beats an empty one. */
function mergeProfile(desk, phone) {
  const filled = (x) => Object.values((x && x.profile) || {}).some((v) => String(v || '').trim());
  const at = (x) => (x && x.updated) || 0;
  if (at(phone) > at(desk)) return phone;
  if (at(desk) > at(phone)) return desk;
  return !filled(desk) && filled(phone) ? phone : desk;
}

/** Is this something we can safely store as a saved job? */
function validItem(a) { return !!a && typeof a === 'object' && /^[\w-]{1,80}$/.test(a.id || '') && typeof a.createdAt === 'string' && !!a.stages && typeof a.stages === 'object'; }

/** Split saved jobs into messages that are not too big. */
function batches(items, max = BATCH_BYTES) {
  const out = []; let cur = []; let size = 0;
  for (const it of items) {
    const n = JSON.stringify(it).length;
    if (cur.length && size + n > max) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

const cutoff = (now = Date.now()) => new Date(now - PHONE_DAYS * 86400000).toISOString();

module.exports = { PHONE_DAYS, DEFAULT_PORT, BATCH_BYTES, newCode, normCode, deriveKey, seal, open, isHomeAddress, parseAddress, mergeLearn, mergeProfile, validItem, batches, cutoff };
