/*
 * The page.
 *
 * The part of the address after # decides what it shows, and browsers never send that part to
 * a server. It is empty for your own key, holds a friend's key when you write to them, and
 * holds the secret when you open one, with the writer's key and signature if it is signed.
 * Your private key stays in this browser's storage, next to the keys of friends you know.
 */
(() => {
  const find = (selector) => document.querySelector(selector);
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const views = ['make', 'mine', 'write', 'open', 'closed'].map((id) => document.getElementById(id));

  /* ---------- Keys ---------- */

  const keys = {
    all() {
      return JSON.parse(localStorage.getItem('keys') || '[]').map((key) => ({
        ...key,
        n: RSA.number(RSA.fromText(key.n)),
        d: RSA.number(RSA.fromText(key.d)),
      }));
    },
    // Older keys stay, so older secrets still open.
    add({ name, seed, n, d }) {
      const text = RSA.toText(RSA.bytes(n));
      const saved = JSON.parse(localStorage.getItem('keys') || '[]').filter((key) => key.n !== text);
      saved.unshift({ name, seed: RSA.toText(seed), n: text, d: RSA.toText(RSA.bytes(d)) });
      localStorage.setItem('keys', JSON.stringify(saved));
    },
  };
  // The keys you have checked, and whose they are.
  const friends = {
    all() {
      return JSON.parse(localStorage.getItem('friends') || '[]').map(({ name, n }) => ({ name, n: RSA.number(RSA.fromText(n)) }));
    },
    // A friend has one key at a time, so a new one takes the place of the old.
    remember({ name, n }) {
      const others = JSON.parse(localStorage.getItem('friends') || '[]').filter((friend) => !sameName(friend.name, name));
      localStorage.setItem('friends', JSON.stringify([{ name, n: RSA.toText(RSA.bytes(n)) }, ...others]));
    },
  };
  const sameName = (a, b) => {
    const plain = (name) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
    return plain(a) === plain(b);
  };
  // Without the invisible characters that could turn the text around it into something else.
  const readable = (name) => name.replace(/[\p{Cc}\u200b-\u200f\u202a-\u202e\u2060-\u2069]/gu, '').trim() || 'a friend';

  const fingerprint = (n) => RSA.hash(RSA.bytes(n));
  const shortId = async (n) => RSA.toText((await fingerprint(n)).slice(0, 9));

  // Two people can read this to each other. Unlike a figure, a lookalike is out of reach.
  async function checkNumber(n) {
    const digits = RSA.number((await fingerprint(n)).slice(12)) % 10n ** 20n;
    return digits.toString().padStart(20, '0').match(/.{4}/g).join(' ');
  }

  const page = () => location.href.split('#')[0];
  const keyLink = ({ name, n }) => `#key=${RSA.toText(RSA.bytes(n))}&name=${encodeURIComponent(name)}`;

  /* ---------- The picture ---------- */

  const stage = find('#stage');
  const [chordCanvas, dialCanvas] = stage.querySelectorAll('canvas');
  const figure = new Figure(chordCanvas);
  const dial = dialCanvas.getContext('2d');
  // How many places there are around the circle is the key itself: too many to draw, so 108 stand in.
  const TICKS = 108;

  const scene = {
    shape: { times: 2, waves: 5, depth: 0.6, folds: 2, swing: 0, phase: 0, turn: 0 },
    from: null,
    to: null, // null while there is no key: the figure wanders
    morph: 1,
    places: null,
    head: 0,
    opening: false,
    clearing: 0, // after the last jump, the way there fades
  };
  let clock = 0;
  let last = 0;
  let awake = false;
  let everyFrame = null; // moves the walk along

  function wake() {
    if (awake) return;
    awake = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function frame(now) {
    const elapsed = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += elapsed;
    let moving = false;

    if (!scene.to) {
      // No key yet, so no figure of its own: it passes through all kinds of them.
      Object.assign(scene.shape, {
        times: 4.5 - 2.6 * Math.cos(clock * 0.09),
        waves: 5,
        depth: 0.62 + 0.3 * Math.sin(clock * 0.13),
        folds: 2,
        swing: 0.06 * Math.sin(clock * 0.21),
        phase: 0.5,
        turn: clock * 0.004,
      });
      moving = !calm.matches;
    } else if (scene.morph < 1) {
      scene.morph = calm.matches ? 1 : Math.min(1, scene.morph + elapsed / 1.7);
      const t = ease(ease(scene.morph));
      for (const part of Object.keys(scene.to)) scene.shape[part] = mix(scene.from[part], scene.to[part], t);
      if (scene.morph === 1) scene.shape = { ...scene.to };
      moving = true;
    }
    if (everyFrame) {
      if (everyFrame(elapsed)) moving = true;
      else everyFrame = null;
    }
    paint();
    awake = moving;
    if (moving) requestAnimationFrame(frame);
  }

  function paint() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(stage.clientWidth * ratio);
    const height = Math.round(stage.clientHeight * ratio);
    if (!width || !height) return;
    for (const canvas of [chordCanvas, dialCanvas]) {
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    }
    const radius = Math.min(width, height) / 2 - 30 * ratio;
    const [x, y] = [width / 2, height / 2];
    const { places, head, opening } = scene;
    const jumps = places ? places.length - 1 : 0;
    // While 3,000 jumps go by, only the latest are bold. The rest pile up faintly.
    const landed = opening && head >= jumps;
    figure.draw({
      x, y, radius,
      scale: ratio,
      shape: scene.shape,
      strength: opening ? mix(0.3, 0.42, scene.clearing) : 0.42,
      head,
      trail: opening ? 26 : 1e9,
      rest: opening ? 0.022 : 1,
      ink: opening ? 1 - scene.clearing : 1,
      thick: opening ? 1.6 : 2.2,
    });

    dial.clearRect(0, 0, width, height);
    dial.strokeStyle = dial.fillStyle = '#1C1C1C';
    dial.lineWidth = 1.5 * ratio;
    dial.beginPath();
    dial.arc(x, y, radius, 0, TAU);
    dial.stroke();
    for (let i = 0; i < TICKS; i++) {
      const long = i % 9 === 0;
      const [sin, cos] = [Math.sin((i / TICKS) * TAU), Math.cos((i / TICKS) * TAU)];
      dial.lineWidth = (long ? 2 : 1) * ratio;
      dial.beginPath();
      dial.moveTo(x + sin * (radius + 5 * ratio), y - cos * (radius + 5 * ratio));
      dial.lineTo(x + sin * (radius + (long ? 20 : 12) * ratio), y - cos * (radius + (long ? 20 : 12) * ratio));
      dial.stroke();
    }

    if (!places) return;
    const dot = (place, size, colour) => {
      dial.fillStyle = colour;
      dial.beginPath();
      dial.arc(x + Math.sin(place * TAU) * radius, y - Math.cos(place * TAU) * radius, size * ratio, 0, TAU);
      dial.fill();
    };
    const [message, secret] = ['#1C1C1C', '#E7344A'];
    if (!opening) for (let i = 1; i < Math.min(head, jumps); i++) dot(places[i], 4, message);
    dot(places[0], 10, opening ? secret : message);
    if (head >= jumps) dot(places[jumps], 10, opening ? message : secret);
    if (landed && scene.clearing < 1) {
      dial.globalAlpha = 1 - scene.clearing;
      dial.lineWidth = 2 * ratio;
      dial.strokeStyle = message;
      dial.beginPath();
      dial.arc(x + Math.sin(places[jumps] * TAU) * radius, y - Math.cos(places[jumps] * TAU) * radius, (10 + 60 * scene.clearing) * ratio, 0, TAU);
      dial.stroke();
      dial.globalAlpha = 1;
    }
  }

  // A key's figure, small, as the seal under a letter.
  let press = null;
  async function stamp(canvas, n) {
    const shape = shapeOf(await fingerprint(n));
    const size = 4 * 72; // drawn large, so the lines stay fine
    press ||= new Figure(Object.assign(document.createElement('canvas'), { width: size, height: size }));
    press.draw({ x: size / 2, y: size / 2, radius: size / 2 - 4, scale: 1.6, shape, strength: 0.3 });
    const ink = Object.assign(canvas, { width: size / 2, height: size / 2 }).getContext('2d');
    ink.imageSmoothingQuality = 'high';
    ink.drawImage(press.canvas, 0, 0, size / 2, size / 2);
    ink.strokeStyle = '#1C1C1C';
    ink.lineWidth = 2.5;
    ink.beginPath();
    ink.arc(size / 4, size / 4, size / 4 - 2, 0, TAU);
    ink.stroke();
  }

  async function showKey(key) {
    const shape = key && shapeOf(await fingerprint(key.n));
    if (shape && scene.to && Object.keys(shape).every((part) => shape[part] === scene.to[part])) return;
    scene.from = { ...scene.shape };
    scene.to = shape;
    scene.morph = 0;
    stage.setAttribute('aria-label', key ? `The figure of ${key.name}’s key` : 'A circle crossed by hundreds of red lines');
    wake();
  }

  function clearWalk() {
    Object.assign(scene, { places: null, head: 0, opening: false, clearing: 0 });
    figure.setWalk(null);
    everyFrame = null;
    wake();
  }

  // Every number on the way has its place on the circle, from 0 to n.
  const placeOf = (n) => (value) => Number((value << 32n) / n) / 2 ** 32;

  function setWalk(places, opening) {
    Object.assign(scene, { places, opening, head: 0, clearing: 0 });
    figure.setWalk(places);
  }

  /* ---------- Views ---------- */

  function show(id) {
    const changed = document.getElementById(id).hidden;
    for (const view of views) view.hidden = view.id !== id;
    if (changed) scrollTo(0, 0);
    return document.getElementById(id);
  }

  function corner(text, href) {
    const link = find('#corner');
    link.hidden = !text;
    link.textContent = text;
    link.href = href;
  }

  // A new name for a button, also when it still says “Copied”.
  function rename(button, text) {
    clearTimeout(button.timer);
    delete button.dataset.text;
    button.textContent = text;
  }

  async function copy(button, text, done) {
    const before = button.dataset.text || button.textContent;
    button.dataset.text = before;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = done;
    } catch {
      prompt('Copy this:', text);
    }
    clearTimeout(button.timer);
    button.timer = setTimeout(() => (button.textContent = before), 2500);
  }

  let visit = 0; // grows with every change of address, so slow work for an old one is dropped
  let friend = null;
  let locked = null; // the lock on what is written now
  let link = null; // makes the link to it, once

  let waiting = null; // a letter that came before its key

  // Make a new key, or bring one back.
  function showMake(restore) {
    const view = show('make');
    view.querySelector('h1').textContent = restore ? 'Bring back your key' : 'Make your key';
    view.querySelector('p').textContent = restore
      ? 'Your name and your backup code are all it takes. Your old messages will open again.'
      : 'It draws a figure that no other key draws. With your link, anyone can write you a message that only you can open.';
    find('#code-part').hidden = !restore;
    find('#code').required = restore;
    find('#code').value = '';
    view.querySelector('.problem').textContent = '';
    view.querySelector('button').textContent = restore ? 'Bring it back' : 'Make my key';
    find('#switch').textContent = restore ? 'Make a new key' : 'I have a backup code';
    find('#switch').setAttribute('href', restore ? '#new' : '#restore');
    corner(keys.all().length ? 'Back to my key' : '', '#');
    clearWalk();
    showKey(null);
  }

  function showMine(key) {
    const view = show('mine');
    view.querySelector('h1').textContent = `${key.name}’s key`;
    view.querySelector('.problem').textContent = '';
    find('#try').href = keyLink(key);
    find('#backup').open = false;
    find('#backup').hidden = !key.seed;
    find('#backup-code').textContent = '';
    checkNumber(key.n).then((number) => (find('#own-number span').textContent = number));
    corner('New key', '#new');
    clearWalk();
    showKey(key);
  }

  const isOwn = ({ n }) => keys.all().some((key) => key.n === n);

  function showWrite(key) {
    friend = key;
    const own = isOwn(key);
    const view = show('write');
    view.querySelector('h1').textContent = own ? 'Write to yourself' : `Write to ${key.name}`;
    const stranger = !own && friends.all().some((other) => sameName(other.name, key.name) && other.n !== key.n);
    find('#whose').classList.toggle('problem', stranger);
    find('#whose').textContent = own
      ? 'This is what a friend sees with your link. Only you can open what you write here.'
      : stranger
      ? `This is not the key you know as ${key.name}’s. Call ${key.name} before you write anything here.`
      : `This figure is ${key.name}’s key. Only ${key.name} can open what you write here.`;
    corner(keys.all().length ? 'My key' : 'Make a key', '#');
    find('#message').value = '';
    find('#sign').checked = true;
    showSigning();
    find('#message').focus({ preventScroll: true });
    clearWalk();
    showKey(key);
    locked = lock();
  }

  // With a key of your own you can sign. Without one, your name is enough to make it.
  function showSigning() {
    const [mine] = keys.all();
    // A message to yourself opens right here. A link to it would be no use to a friend.
    rename(find('#copy-secret'), isOwn(friend) ? 'Open it' : 'Copy secret link');
    find('#sign-up').hidden = !!mine;
    find('#sign-row').hidden = !mine;
    find('#sign-up label').textContent = `Sign it, so ${friend.name} knows who wrote it`;
    if (!mine) return;
    find('#sign-row span').textContent = `Sign as ${mine.name}`;
    stamp(find('#sign-row canvas'), mine.n);
  }

  const signer = () => (find('#sign').checked ? keys.all()[0] : undefined);

  function showClosed(title, text, elsewhere = false) {
    const view = show('closed');
    view.querySelector('h1').textContent = title;
    view.querySelector('p').textContent = text;
    const [mine] = keys.all();
    find('#home').textContent = mine ? 'Go to my key' : 'Make a key';
    find('#home').hidden = elsewhere && !mine;
    find('#elsewhere').hidden = !elsewhere;
    find('#elsewhere p').textContent = mine
      ? 'Send them your link and ask them to write it again. What they lock with it opens here.'
      : 'Make a key and send them your link. What they lock with it opens here.';
    rename(find('#answer'), mine ? 'Copy my link' : 'Make a key');
    corner('', '#');
    clearWalk();
  }

  // Lock what is written, again after every letter.
  let turn = 0;
  async function lock() {
    const mine = ++turn;
    const box = find('#message');
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`;
    const left = RSA.ROOM - new TextEncoder().encode(box.value).length;
    const room = find('#room');
    room.classList.toggle('over', left < 0);
    room.textContent = left < 0 ? 'Too long for one key. Make it shorter.' : left < 40 ? `Room for ${left} more` : '';
    find('#copy-secret').disabled = !box.value || left < 0;
    if (!box.value || left < 0) {
      find('#secret').textContent = '';
      clearWalk();
      return;
    }
    const { n } = friend;
    const from = signer();
    const id = await shortId(n);
    const places = [];
    const place = placeOf(n);
    const secret = await Letter.lock(box.value, n, from?.n, (value) => places.push(place(value)));
    if (mine !== turn) return;
    find('#write h2').textContent = from ? 'What anyone else sees, besides your name' : 'What anyone else sees';
    find('#secret').textContent = secret;
    let made = null;
    link = () => (made ||= linkTo(secret, n, id, from));
    // Signing takes a moment, so it waits until the jumps are over and you stop typing.
    setTimeout(() => mine === turn && link(), 800);
    setWalk(places, false);
    const jumps = places.length - 1;
    everyFrame = (elapsed) => {
      scene.head = calm.matches ? jumps : Math.min(jumps, scene.head + (elapsed * jumps) / 0.7);
      return scene.head < jumps;
    };
    wake();
  }

  async function linkTo(secret, to, id, from) {
    const plain = `${page()}#secret=${RSA.toText(RSA.bytes(secret))}&for=${id}`;
    if (!from) return plain;
    const seal = await Letter.sign(secret, to, from);
    return `${plain}&from=${RSA.toText(RSA.bytes(from.n))}&name=${encodeURIComponent(from.name)}&seal=${RSA.toText(RSA.bytes(seal))}`;
  }

  // Who wrote it. The name in a letter is only a claim until you have checked the key once.
  async function showFrom(from) {
    const box = find('#from');
    const [title, text, number, button] = ['h2', 'p', '.number', 'button'].map((part) => box.querySelector(part));
    const say = (what, why, alarm = false) => {
      title.textContent = what;
      text.textContent = why;
      box.classList.toggle('alarm', alarm);
    };
    const seal = box.querySelector('canvas');
    number.hidden = button.hidden = true;
    seal.hidden = !from;
    box.hidden = false;
    if (!from) return say('Not signed', 'Anyone who has your link could have written this.');
    stamp(seal, from.n);
    if (keys.all().some(({ n }) => n === from.n)) return say('From you', 'Signed with your own key.');
    const known = friends.all().find(({ n }) => n === from.n);
    if (known) return say(`From ${known.name}`, `Signed with the key you know as ${known.name}’s.`);

    const claimed = readable(from.name.slice(0, 40));
    const other = friends.all().find((friend) => sameName(friend.name, claimed));
    const name = other ? other.name : claimed;
    if (other) {
      say(`Not the ${name} you know`, `This is another key. Someone is pretending, or ${name} made a new one. Call ${name} and compare check numbers.`, true);
    } else {
      say(`Says it’s from ${name}`, `You haven’t seen this key before. Call ${name} and compare check numbers.`);
    }
    number.textContent = await checkNumber(from.n);
    number.hidden = button.hidden = false;
    button.onclick = () => {
      friends.remember({ name, n: from.n });
      showFrom(from);
    };
  }

  async function open(letter, key, now) {
    const places = [];
    const place = placeOf(key.n);
    const text = await Letter.open(letter, key, (value) => places.push(place(value)));
    if (now !== visit) return;
    const jumps = places.length - 1;
    const count = (value) => value.toLocaleString('en');
    show('open');
    corner('', '#');
    find('#opened').textContent = '';
    find('#after').textContent = '';
    find('#from').hidden = true;
    find('#count').textContent = 'Opening';
    await showKey(key);
    setWalk(places, true);
    let t = 0;
    let shown = false;
    everyFrame = (elapsed) => {
      if (scene.morph < 1) return true;
      t = calm.matches ? 9 : t + elapsed;
      // Slow for the first jumps, a blur in the middle, slow again for the last.
      const s = clamp(t / 6.5);
      scene.head = jumps * (s < 0.5 ? 16 * s ** 5 : 1 - 16 * (1 - s) ** 5);
      if (s === 1) scene.head = jumps;
      if (!shown) find('#count').textContent = `Jump ${count(Math.ceil(scene.head))} of ${count(jumps)}`;
      scene.clearing = clamp((t - 6.5) / 1.4);
      if (s === 1 && !shown) {
        shown = true;
        const opened = find('#opened');
        opened.classList.toggle('long', text.length > 60);
        opened.textContent = text;
        find('#count').textContent = `For ${key.name}`;
        showFrom(letter.from);
        find('#after').textContent = `It took 17 jumps to lock and ${count(jumps)} to open.`;
      }
      return t < 7.9;
    };
    wake();
  }

  /* ---------- Addresses ---------- */

  function readN(text) {
    const n = RSA.number(RSA.fromText(text));
    if (n.toString(2).length !== RSA.BITS || n % 2n === 0n) throw new Error('Not a key.');
    return n;
  }

  function readKey(address) {
    const n = readN(address.get('key'));
    return { n, name: readable((address.get('name') || '').slice(0, 40)) };
  }

  function readLetter(address) {
    const number = (part) => RSA.number(RSA.fromText(address.get(part)));
    const letter = { secret: number('secret') };
    if (!address.has('from')) return letter;
    return { ...letter, from: { n: readN(address.get('from')), name: address.get('name') || '' }, seal: number('seal') };
  }

  async function follow() {
    const now = ++visit;
    turn++;
    waiting = location.hash === '#restore' ? waiting : null;
    const address = new URLSearchParams(location.hash.slice(1));
    const [mine] = keys.all();
    if (address.has('secret')) {
      let letter;
      try {
        letter = readLetter(address);
      } catch {
        return showClosed('This link is broken', 'A piece of it is missing. Ask for it again.');
      }
      for (const key of keys.all()) {
        if ((await shortId(key.n)) !== address.get('for')) continue;
        return open(letter, key, now).catch(() => showClosed('This link is broken', 'It was changed on the way here. Ask for it again.'));
      }
      if (now !== visit) return;
      waiting = location.hash;
      showClosed('Locked for another key', 'This browser doesn’t have the key that opens it.', true);
      return showKey(null);
    }
    if (address.has('key')) {
      try {
        return showWrite(readKey(address));
      } catch {
        return showClosed('This link is broken', 'A piece of it is missing. Ask your friend to send it again.');
      }
    }
    if (location.hash === '#restore') return showMake(true);
    if (mine && location.hash !== '#new') return showMine(mine);
    showMake(false);
  }

  /* ---------- Controls ---------- */

  // Finding the primes takes a moment. The page gets a turn after each try, so it keeps moving.
  const breathe = () => (document.hidden ? undefined : new Promise((done) => setTimeout(done)));

  async function makeKey(name, button, seed) {
    button.disabled = true;
    try {
      const key = await RSA.generate(seed, breathe);
      keys.add({ name: readable(name), ...key });
      return key;
    } finally {
      button.disabled = false;
    }
  }

  find('#make form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = find('#owner').value.trim();
    if (!name) return;
    const problem = find('#make .problem');
    problem.textContent = '';
    let seed;
    if (location.hash === '#restore') {
      try {
        seed = await Code.read(find('#code').value);
      } catch (error) {
        problem.textContent = error.message;
        return;
      }
    }
    const { n } = await makeKey(name, find('#make button'), seed);
    find('#owner').value = find('#code').value = '';
    // If a letter was waiting for this key, go on to it.
    const letter = waiting && new URLSearchParams(waiting.slice(1)).get('for') === (await shortId(n)) ? waiting : '';
    if (location.hash) history.pushState(null, '', page() + letter);
    follow();
  });

  const copyKey = ({ currentTarget }) => copy(currentTarget, page() + keyLink(keys.all()[0]), 'Copied');
  find('#copy-key').addEventListener('click', copyKey);
  find('#answer').addEventListener('click', (event) => {
    if (keys.all().length) return copyKey(event);
    history.pushState(null, '', page());
    follow();
  });

  // The code is only on the page while this is open, so a picture of your figure never shows it.
  find('#backup').addEventListener('toggle', async ({ currentTarget }) => {
    const [mine] = keys.all();
    find('#backup-code').textContent = currentTarget.open && mine?.seed ? await Code.write(RSA.fromText(mine.seed)) : '';
  });
  find('#copy-code').addEventListener('click', ({ currentTarget }) => copy(currentTarget, find('#backup-code').textContent, 'Copied'));

  find('#copy-secret').addEventListener('click', async ({ currentTarget }) => {
    await locked;
    if (isOwn(friend)) location.hash = (await link()).split('#')[1];
    else copy(currentTarget, await link(), 'Copied');
  });
  for (const part of ['#message', '#sign']) find(part).addEventListener('input', () => (locked = lock()));

  find('#sign-up').addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = find('#signer');
    if (!field.value.trim()) return;
    await makeKey(field.value, find('#sign-up button'));
    field.value = '';
    corner('My key', '#');
    showSigning();
    locked = lock();
  });

  // A whole link, or only the digits.
  find('#mine form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = find('#paste');
    const text = field.value.trim();
    const address = text.match(/#(secret=.+)$/);
    find('#mine .problem').textContent = '';
    if (address) {
      field.value = '';
      location.hash = address[1];
      return;
    }
    if (/^\d+$/.test(text)) {
      for (const key of keys.all()) {
        try {
          await open({ secret: BigInt(text) }, key, visit);
          field.value = '';
          return;
        } catch {
          // Not this key. Try the next one.
        }
      }
      find('#mine .problem').textContent = 'None of your keys opens these digits. If the message is signed, paste the whole link.';
      return;
    }
    find('#mine .problem').textContent = 'That isn’t a secret. Paste the whole link.';
  });

  // A link to where you already are, such as after opening pasted digits, still goes there.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    const hash = link.getAttribute('href').slice(1);
    history.pushState(null, '', hash ? `#${hash}` : page());
    follow();
  });

  addEventListener('hashchange', follow);
  addEventListener('resize', wake);
  follow();
})();
