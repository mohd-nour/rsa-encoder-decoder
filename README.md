<img src="docs/hero.webp" alt="Writing a message to Lina. Her key is a red figure drawn inside a circle, and 17 black lines jump across it as the message is locked">

# RSA Encoder & Decoder

Send a message that only one person can open. Every key draws its own figure, and you can watch the encryption move across it.

**[Open it in your browser](https://mohd-nour.github.io/rsa-encoder-decoder/)**. No account, no app and no server.

## How it works

<img src="docs/exchange.webp" alt="Three phones. Lina makes a key, Sam writes a message to it and signs it, and only Lina can open it">

1. **Lina makes a key** and sends the link to anyone, even in a group chat. The link can lock messages, but not open them.
2. **Sam opens the link and writes.** The message is locked again with every letter, and Sam copies a secret link to send back.
3. **Lina opens the secret link.** Her browser holds the only key that fits. Everyone else sees a number about 617 digits long.

## Every key draws its own figure

<img src="docs/figures.webp" alt="Six figures from six keys, each with a different shape">

The circle holds every number from 0 to *n*, the public part of the key. A thousand lines cross it, placed by the key's fingerprint, so another key draws another figure.

The black lines are the real calculation. RSA raises the message to a power, step by step, and each result has its own place on the circle. Locking takes 17 jumps. Opening takes about 3,000 and lands exactly where the message began.

## Know who wrote it

Anyone with your link can write to you, so messages can be signed. The first time Sam signs one, Lina calls Sam and they compare a 20-digit check number. From then on, Sam's messages say *From Sam*, and anyone else using that name gets a warning.

## Check number and backup code

| | Check number | Backup code |
|---|---|---|
| Looks like | `0704 0750 5381 8131 2015` | `K7QF-2M9X-R4TB-8WHN-C3PV-6JDE-Y5GA` |
| What it does | Shows a friend that the key is yours | Brings your key back |
| Who may see it | Anyone | Only you |

Your key stays in your browser, even after you close the tab or restart. You need the backup code if you clear the browser's cookies and site data, made the key in a private window, change to another browser or device, or use an iPhone or Safari and don't open the page for a week.

## Under the hood

The RSA is written by hand in plain JavaScript, with no libraries and no build step.

| File | What it does |
|---|---|
| [`js/rsa.js`](js/rsa.js) | Primes, keys, encryption, OAEP padding and PSS signatures |
| [`js/letter.js`](js/letter.js) | Ties a message to its writer and its reader |
| [`js/code.js`](js/code.js) | Turns a key into a 28-character code and back |
| [`js/figure.js`](js/figure.js) | Draws the figure and the jumps with WebGL |
| [`js/app.js`](js/app.js) | The page itself |

- Keys are 2,048 bits. One message holds up to 190 bytes, which is about 190 letters in English or 95 in Arabic.
- Keys and messages travel in the part of the link after `#`, which browsers never send to a server.
- The padding and signatures follow the same standard as the browser's own RSA, and the tests check that each accepts the other's work.

## Run it

Open `index.html` in a browser, or serve the folder:

```
npx serve
```

Run the tests with Node.js 20 or newer:

```
node --test
```

## History

This began as a university project: a page that made a key, turned text into a number and back again. The original code is in the [first commits](../../tree/3a09f68).

| Original university project | Remaster |
|:---:|:---:|
| <img src="docs/original.webp" alt="The original page in red, with Encryption on the left, Decryption on the right and waves at the bottom"> | <img src="docs/remaster.webp" alt="The remaster, with the message on the left and the key's figure on the right"> |

The remaster keeps the red, the 65537 and the RSA written by hand.

## Credits

The typeface is [Host Grotesk](https://github.com/Element-Type/HostGrotesk), under the [SIL Open Font License](fonts/OFL.txt).
