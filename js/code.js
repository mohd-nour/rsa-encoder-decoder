/*
 * The backup code.
 *
 * A key is hundreds of digits long, but it grows from 16 random bytes, and the same bytes
 * always grow the same key. The code is those bytes in 28 characters: 26 for the bytes, with
 * two bits to spare, and the rest to catch a typo.
 *
 * The letters are Crockford's base 32. It has no I, L, O or U, so nothing looks like 1 or 0.
 */
class Code {
  static LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  static LENGTH = 28;

  static async write(seed) {
    let number = (RSA.number(seed) << 12n) | (await Code.check(seed));
    let text = '';
    for (let i = 0; i < Code.LENGTH; i++) {
      text = Code.LETTERS[Number(number & 31n)] + text;
      number >>= 5n;
    }
    return text.match(/.{4}/g).join('-');
  }

  // Back to the 16 bytes. Small letters, spaces and lookalikes are fine, a typo is not.
  static async read(text) {
    const letters = text.toUpperCase().replace(/[\s\p{Pd}]/gu, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (letters.length !== Code.LENGTH) {
      throw new Error(`A backup code has ${Code.LENGTH} letters and numbers. This has ${letters.length}.`);
    }
    let number = 0n;
    for (const letter of letters) {
      const value = Code.LETTERS.indexOf(letter);
      if (value < 0) throw new Error(`“${letter}” is never part of a backup code. Check it again.`);
      number = (number << 5n) | BigInt(value);
    }
    const seed = RSA.bytes(number >> 12n, RSA.SEED);
    if (seed.length !== RSA.SEED || (number & 0xfffn) !== (await Code.check(seed))) {
      throw new Error('There is a typo in this code. Check it again.');
    }
    return seed;
  }

  static async check(seed) {
    const [a, b] = await RSA.hash(new Uint8Array([...new TextEncoder().encode('backup code'), ...seed]));
    return BigInt((a << 4) | (b >> 4));
  }
}
