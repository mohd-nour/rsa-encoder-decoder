// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { checkPrimeSync } = require('node:crypto');

const read = (file) => readFileSync(join(__dirname, '../js', file), 'utf8');
const { RSA, Letter, Code } = new Function(`${read('rsa.js')}; ${read('letter.js')}; ${read('code.js')}; return { RSA, Letter, Code };`)();
const keys = Promise.all([RSA.generate(), RSA.generate()]);
const lock = async (text, n) => RSA.encrypt(await RSA.encode(text), n);
const open = async (secret, { d, n }) => RSA.decode(RSA.decrypt(secret, d, n));

test('messages come back as they were written', async () => {
  const [key] = await keys;
  for (const text of ['Hello World', '', 'two\nlines', 'café', 'مرحبا يا صديقي', '🚀👩‍🚀', '0123', 'a'.repeat(190)]) {
    assert.equal(await open(await lock(text, key.n), key), text);
  }
});

test('a message that does not fit is refused', async () => {
  await assert.rejects(RSA.encode('a'.repeat(191)), RangeError);
  await assert.rejects(RSA.encode('م'.repeat(96)), RangeError);
});

test('the same message never gives the same secret twice', async () => {
  const [{ n }] = await keys;
  assert.notEqual(await lock('Hi', n), await lock('Hi', n));
});

test('another key, or a changed secret, does not open it', async () => {
  const [key, other] = await keys;
  const secret = await lock('Hi', key.n);
  await assert.rejects(open(secret, other));
  await assert.rejects(open(secret + 1n, key));
});

test('the browser’s own RSA opens ours, and we open the browser’s', async () => {
  const kind = { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  const pair = await crypto.subtle.generateKey(kind, true, ['encrypt', 'decrypt']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const [n, d] = [jwk.n, jwk.d].map((text) => RSA.number(RSA.fromText(text)));
  const ours = RSA.bytes(await lock('from us', n));
  assert.equal(new TextDecoder().decode(await crypto.subtle.decrypt(kind, pair.privateKey, ours)), 'from us');
  const theirs = await crypto.subtle.encrypt(kind, pair.publicKey, new TextEncoder().encode('from them'));
  assert.equal(await open(RSA.number(new Uint8Array(theirs)), { n, d }), 'from them');
});

test('locking takes 17 steps, and opening ends where locking began', async () => {
  const [{ n, d }] = await keys;
  const message = await RSA.encode('Hi');
  const [there, back] = [[], []];
  const secret = RSA.encrypt(message, n, (value) => there.push(value));
  RSA.decrypt(secret, d, n, (value) => back.push(value));
  assert.equal(there.length - 1, 17);
  assert.ok(back.length > 2500 && back.length < 3700);
  assert.equal(back.at(-1), there[0]);
});

test('numbers survive the trip through a link', async () => {
  const [{ n }] = await keys;
  const text = RSA.toText(RSA.bytes(n));
  assert.match(text, /^[\w-]+$/);
  assert.equal(RSA.number(RSA.fromText(text)), n);
});

test('the browser’s own RSA accepts our signatures, and we accept the browser’s', async () => {
  const kind = { name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  const pair = await crypto.subtle.generateKey(kind, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const [n, d] = [jwk.n, jwk.d].map((text) => RSA.number(RSA.fromText(text)));
  const bytes = new TextEncoder().encode('signed');
  const pss = { name: 'RSA-PSS', saltLength: 32 };
  for (let i = 0; i < 8; i++) {
    assert.ok(await crypto.subtle.verify(pss, pair.publicKey, RSA.bytes(await RSA.sign(bytes, { n, d })), bytes));
    const theirs = RSA.number(new Uint8Array(await crypto.subtle.sign(pss, pair.privateKey, bytes)));
    assert.ok(await RSA.verify(bytes, theirs, n));
    assert.ok(!(await RSA.verify(new TextEncoder().encode('Signed'), theirs, n)));
    assert.ok(!(await RSA.verify(bytes, theirs + 1n, n)));
    assert.ok(!(await RSA.verify(bytes, theirs + n, n)));
  }
});

test('a letter opens only exactly as it was signed', async () => {
  const [lina, sam] = await keys;
  const omar = await RSA.generate();
  const from = { n: sam.n, name: 'Sam' };
  const secret = await Letter.lock('Door code is 4719', lina.n, sam.n);
  const seal = await Letter.sign(secret, lina.n, { ...sam, name: 'Sam' });
  const letter = { secret, from, seal };
  assert.equal(await Letter.open(letter, lina), 'Door code is 4719');

  const refused = (changed, key = lina) => assert.rejects(Letter.open({ ...letter, ...changed }, key));
  await refused({ from: { ...from, name: 'Omar' } }); // another name
  await refused({ secret: await Letter.lock('Door code is 0000', lina.n, sam.n) }); // another message
  await refused({ from: undefined, seal: undefined }); // the signature peeled off
  const claimed = { from: { n: omar.n, name: 'Omar' }, seal: await Letter.sign(secret, lina.n, { ...omar, name: 'Omar' }) };
  await refused(claimed); // Omar signs what Sam wrote
  await refused({ from, seal: claimed.seal }); // Omar signs as Sam
  await refused({}, omar); // sent on to someone else
});

test('an unsigned letter cannot be given a signature later', async () => {
  const [lina, sam] = await keys;
  const secret = await Letter.lock('Hi', lina.n);
  assert.equal(await Letter.open({ secret }, lina), 'Hi');
  const seal = await Letter.sign(secret, lina.n, { ...sam, name: 'Sam' });
  await assert.rejects(Letter.open({ secret, from: { n: sam.n, name: 'Sam' }, seal }, lina));
});

test('a backup code brings back exactly the same key', async () => {
  for (let i = 0; i < 5; i++) {
    const key = await RSA.generate();
    const code = await Code.write(key.seed);
    assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
    assert.deepEqual(await RSA.generate(await Code.read(code)), key);
    assert.deepEqual(await Code.read(code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')), key.seed);
  }
});

test('the browser’s own RSA takes our keys', async () => {
  const { n, d } = await RSA.generate();
  assert.equal(n.toString(2).length, 2048);
  const kind = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const jwk = { kty: 'RSA', e: 'AQAB', n: RSA.toText(RSA.bytes(n)) };
  const theirs = await crypto.subtle.encrypt(kind, await crypto.subtle.importKey('jwk', jwk, kind, false, ['encrypt']), new Uint8Array([72, 105]));
  assert.equal(await open(RSA.number(new Uint8Array(theirs)), { n, d }), 'Hi');
});

test('our primes are prime, and look-alikes are not', async () => {
  const seed = crypto.getRandomValues(new Uint8Array(16));
  for (const name of ['first prime', 'second prime']) {
    const start = await RSA.start(name, seed);
    const prime = await RSA.prime(start);
    assert.ok(checkPrimeSync(prime));
    for (let n = start; n < prime; n += 2n) assert.ok(!checkPrimeSync(n) || (n - 1n) % RSA.E === 0n);
  }
  for (const n of [2n ** 521n - 1n, 2n ** 607n - 1n]) assert.ok(RSA.isPrime(n));
  for (const n of [3215031751n, 3825123056546413051n, 2n ** 523n - 1n]) assert.ok(!RSA.isPrime(n));
});

test('a typo in a backup code is caught', async () => {
  const code = await Code.write(crypto.getRandomValues(new Uint8Array(16)));
  let missed = 0;
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '-') continue;
    for (const letter of Code.LETTERS) {
      if (letter === code[i]) continue;
      await Code.read(code.slice(0, i) + letter + code.slice(i + 1)).then(() => missed++, () => {});
    }
  }
  assert.ok(missed <= 5, `${missed} of 868 typos were missed`);
  await assert.rejects(Code.read(code.slice(0, -1)), /This has 27/);
  await assert.rejects(Code.read(code.replace(/.$/, '!')), /“!” is never/);
});

// Never change this one. If it fails, backup codes that people have saved no longer work.
test('an old backup code still brings back its key', async () => {
  const seed = Uint8Array.from({ length: 16 }, (_, i) => i * 17);
  assert.equal(await Code.write(seed), '008J-4CT4-ANK7-F24S-NAXW-SQFE-ZYP8');
  assert.equal(RSA.toText(await RSA.hash(RSA.bytes((await RSA.generate(seed)).n))), '-xmcVMdIiK1OqRFpYQ3MM2pSpXNlZMFui0sYU8GZALw');
});
