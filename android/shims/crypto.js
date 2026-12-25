'use strict';
// SHA-1, only used to recognise a job post that was analysed before.
const { Buffer } = require('buffer');
function sha1(text) {
  const m = Buffer.from(text, 'utf8');
  const n = ((m.length + 8) >> 6) + 1;
  const w = new Int32Array(n * 16);
  for (let i = 0; i < m.length; i++) w[i >> 2] |= m[i] << (24 - (i % 4) * 8);
  w[m.length >> 2] |= 0x80 << (24 - (m.length % 4) * 8);
  w[n * 16 - 1] = m.length * 8;
  const H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const rot = (x, c) => (x << c) | (x >>> (32 - c));
  const s = new Int32Array(80);
  for (let o = 0; o < w.length; o += 16) {
    let [a, b, c, d, e] = H;
    for (let i = 0; i < 80; i++) {
      s[i] = i < 16 ? w[o + i] : rot(s[i - 3] ^ s[i - 8] ^ s[i - 14] ^ s[i - 16], 1);
      const f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const t = (rot(a, 5) + f + e + s[i]) | 0;
      e = d; d = c; c = rot(b, 30); b = a; a = t;
    }
    [a, b, c, d, e].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
module.exports = {
  sha1,
  createHash() { let data = ''; const o = { update(s) { data += s; return o; }, digest() { return sha1(data); } }; return o; },
};
