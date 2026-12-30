/*
 * RSA, by hand.
 *
 * A key is two big primes multiplied together. Anyone may know the product n, and use it to
 * lock a message: C = M^e mod n. Only someone who knows the primes can work out d, which
 * undoes it: M = C^d mod n.
 *
 * The browser supplies two things: random numbers and SHA-256.
 * Messages are padded with OAEP (RFC 8017), so the same message never gives the same secret
 * twice, and a damaged one is refused instead of turning into nonsense. Signatures use PSS,
 * from the same standard.
 */
class RSA {
  static BITS = 2048;
  static BYTES = RSA.BITS / 8;
  static HASH = 32;
  static SEED = 16;
  static E = 65537n; // fixed, as in nearly every key in use
  // What is left for the message once the padding has its share.
  static ROOM = RSA.BYTES - 2 * RSA.HASH - 2;
  // The odd primes below 2,000.
  static SMALL = Array.from({ length: 1998 }, (_, i) => i + 3).filter((n) => {
    for (let i = 2; i * i <= n; i++) if (n % i === 0) return false;
    return true;
  });

  /*
   * A key grows from 16 random bytes, and the same bytes always grow the same key. So nothing
   * from here to `inverse` may ever change, or old backup codes would bring back other keys.
   * `rest` runs between tests, so a page can keep moving.
   */
  static async generate(seed = crypto.getRandomValues(new Uint8Array(RSA.SEED)), rest) {
    const p = await RSA.prime(await RSA.start('first prime', seed), rest);
    const q = await RSA.prime(await RSA.start('second prime', seed), rest);
    return { seed, n: p * q, d: RSA.inverse(RSA.E, (p - 1n) * (q - 1n)) };
  }

  // Where to start looking: 1,024 bits, odd, and high enough for n to have all 2,048.
  static async start(name, seed) {
    const bytes = await RSA.stretch(new Uint8Array([...new TextEncoder().encode(name), ...seed]), RSA.BYTES / 2);
    bytes[0] |= 0xc0;
    bytes[bytes.length - 1] |= 1;
    return RSA.number(bytes);
  }

  // The first prime from there on that works with e.
  static async prime(start, rest = () => {}) {
    const left = RSA.SMALL.map((small) => Number(start % BigInt(small)));
    for (let step = 0; ; step += 2) {
      // Most numbers have a small divisor, and that takes no big sums to see.
      if (RSA.SMALL.some((small, i) => (left[i] + step) % small === 0)) continue;
      const number = start + BigInt(step);
      await rest();
      if (RSA.isPrime(number) && (number - 1n) % RSA.E !== 0n) return number;
    }
  }

  // Miller and Rabin's test. A number this size that is not prime has no real chance to pass 16.
  static isPrime(number) {
    const last = number - 1n;
    let [odd, twos] = [last, 0];
    while (!(odd & 1n)) [odd, twos] = [odd >> 1n, twos + 1];
    return RSA.SMALL.slice(0, 15).concat(2).every((base) => {
      let value = RSA.power(BigInt(base), odd, number);
      if (value === 1n || value === last) return true;
      for (let i = 1; i < twos; i++) {
        value = (value * value) % number;
        if (value === last) return true;
      }
      return false;
    });
  }

  // Euclid's algorithm: the number that undoes `value` when counting in circles of `size`.
  static inverse(value, size) {
    let [a, b, x, y] = [size, value, 0n, 1n];
    while (b) [a, b, x, y] = [b, a % b, y, x - (a / b) * y];
    return ((x % size) + size) % size;
  }

  // Encryption: C = M^e mod n
  static encrypt(message, n, visit) {
    return RSA.power(message, RSA.E, n, visit);
  }

  // Decryption: M = C^d mod n
  static decrypt(secret, d, n, visit) {
    return RSA.power(secret, d, n, visit);
  }

  /*
   * Square and multiply. Read the exponent bit by bit: square for every bit, and multiply once
   * more for every 1. That is 17 steps for e, and about 3,000 for d. `visit` sees each result.
   */
  static power(base, exponent, n, visit = () => {}) {
    let result = base % n;
    visit(result);
    for (const bit of exponent.toString(2).slice(1)) {
      result = (result * result) % n;
      visit(result);
      if (bit === '1') {
        result = (result * base) % n;
        visit(result);
      }
    }
    return result;
  }

  // Text to a padded number, ready to encrypt. Only the same label opens it again.
  static async encode(text, label = new Uint8Array()) {
    const message = new TextEncoder().encode(text);
    if (message.length > RSA.ROOM) throw new RangeError('The message is too long.');
    // hash of the label, zeros, a 1 that marks the start, the message
    const block = new Uint8Array(RSA.BYTES - RSA.HASH - 1);
    block.set(await RSA.hash(label));
    block[block.length - message.length - 1] = 1;
    block.set(message, block.length - message.length);
    // Hide the block with a random seed, then hide the seed with the block.
    const seed = crypto.getRandomValues(new Uint8Array(RSA.HASH));
    RSA.mix(block, await RSA.stretch(seed, block.length));
    RSA.mix(seed, await RSA.stretch(block, seed.length));
    const padded = new Uint8Array(RSA.BYTES);
    padded.set(seed, 1);
    padded.set(block, 1 + RSA.HASH);
    return RSA.number(padded);
  }

  // The number back to text. Throws if the key was not the right one.
  static async decode(number, label = new Uint8Array()) {
    const padded = RSA.bytes(number);
    const seed = padded.slice(1, 1 + RSA.HASH);
    const block = padded.slice(1 + RSA.HASH);
    RSA.mix(seed, await RSA.stretch(block, seed.length));
    RSA.mix(block, await RSA.stretch(seed, block.length));
    const expected = await RSA.hash(label);
    const start = block.indexOf(1, RSA.HASH);
    const sound =
      padded[0] === 0 &&
      expected.every((byte, i) => byte === block[i]) &&
      start > 0 &&
      block.subarray(RSA.HASH, start).every((byte) => byte === 0);
    if (!sound) throw new Error('This key does not open this message.');
    return new TextDecoder().decode(block.subarray(start + 1));
  }

  /*
   * Signing is the same lock turned around: S = H^d mod n, which only the owner of d can make,
   * and H = S^e mod n, which anyone can check. H is a hash of what is signed, padded with PSS.
   */
  static async sign(bytes, { n, d }) {
    const salt = crypto.getRandomValues(new Uint8Array(RSA.HASH));
    const print = await RSA.print(bytes, salt);
    // zeros, a 1 that marks the start, the salt
    const block = new Uint8Array(RSA.BYTES - RSA.HASH - 1);
    block[block.length - RSA.HASH - 1] = 1;
    block.set(salt, block.length - RSA.HASH);
    RSA.mix(block, await RSA.stretch(print, block.length));
    block[0] &= 0x7f; // so the number is smaller than n
    return RSA.power(RSA.number(new Uint8Array([...block, ...print, 0xbc])), d, n);
  }

  static async verify(bytes, signature, n) {
    if (signature >= n) return false;
    const padded = RSA.bytes(RSA.power(signature, RSA.E, n));
    const block = padded.slice(0, RSA.BYTES - RSA.HASH - 1);
    const print = padded.slice(block.length, -1);
    if (padded.at(-1) !== 0xbc || block[0] & 0x80) return false;
    RSA.mix(block, await RSA.stretch(print, block.length));
    block[0] &= 0x7f;
    const start = block.length - RSA.HASH - 1;
    if (block[start] !== 1 || block.subarray(0, start).some((byte) => byte !== 0)) return false;
    const expected = await RSA.print(bytes, block.subarray(start + 1));
    return expected.every((byte, i) => byte === print[i]);
  }

  static async print(bytes, salt) {
    return RSA.hash(new Uint8Array([...new Uint8Array(8), ...(await RSA.hash(bytes)), ...salt]));
  }

  static async hash(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  }

  // As many bytes as needed from a short seed (MGF1).
  static async stretch(seed, length) {
    const out = new Uint8Array(Math.ceil(length / RSA.HASH) * RSA.HASH);
    for (let i = 0; i * RSA.HASH < length; i++) {
      out.set(await RSA.hash(new Uint8Array([...seed, i >> 24, i >> 16, i >> 8, i])), i * RSA.HASH);
    }
    return out.subarray(0, length);
  }

  static mix(target, mask) {
    for (let i = 0; i < target.length; i++) target[i] ^= mask[i];
  }

  static number(bytes) {
    return BigInt(`0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('') || 0}`);
  }

  static bytes(number, length = RSA.BYTES) {
    const hex = number.toString(16).padStart(length * 2, '0');
    return Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
  }

  // Bytes as text that is safe inside a link, and back.
  static toText(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  }

  static fromText(text) {
    return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));
  }
}
