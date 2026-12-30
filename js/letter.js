/*
 * A letter: a locked message, and who it is from.
 *
 * Anyone can lock a message with a public key, so a secret alone does not say who wrote it.
 * A signature does. The writer signs with the private key only they have, and the reader
 * checks it with the writer's public one.
 *
 * It takes two ties to hold a letter together:
 *  - the signature covers the reader's key, the writer's key, the secret and the writer's name
 *  - the writer's key is the label of the padding inside the secret, so nobody can peel the
 *    signature off and pass the message on as unsigned, or as their own
 * What gets signed is the secret, never the message, so a signature gives nobody a way to
 * check a guess at what the message says.
 */
class Letter {
  static TITLE = 'RSA Encoder & Decoder, signed letter';

  // `to` is the reader's public key. `from` is the writer's, or nothing for an unsigned letter.
  static async lock(text, to, from, visit) {
    return RSA.encrypt(await RSA.encode(text, Letter.label(from)), to, visit);
  }

  static async sign(secret, to, writer) {
    return RSA.sign(Letter.statement(secret, to, writer), writer);
  }

  static async isSigned({ secret, from, seal }, to) {
    return RSA.verify(Letter.statement(secret, to, from), seal, from.n);
  }

  // The message, or an error if anything about the letter is not as it was sent.
  static async open(letter, key, visit) {
    if (letter.from && !(await Letter.isSigned(letter, key.n))) throw new Error('The signature is not right.');
    return RSA.decode(RSA.decrypt(letter.secret, key.d, key.n, visit), Letter.label(letter.from?.n));
  }

  static label(n) {
    return n ? RSA.bytes(n) : new Uint8Array();
  }

  // Every part but the last has a fixed length, so two different letters never read the same.
  static statement(secret, to, { n, name }) {
    const text = new TextEncoder();
    return new Uint8Array([
      ...text.encode(Letter.TITLE), ...RSA.bytes(to), ...RSA.bytes(n), ...RSA.bytes(secret), ...text.encode(name),
    ]);
  }
}
