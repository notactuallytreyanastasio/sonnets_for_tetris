// Fetch (only if needed), verify and unpack the model. No npm dependencies.
//   index.html (original page) -> weights.bin + metadata.json + model.js
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const URL_ = 'https://cdn.openai.com/ctf-cdn/daughter-poetry-sampler/ee89db84-2c67-4b71-8e74-06f09fb077b5/index.html';
const SIZE = 3436677;
const PAGE_SHA = 'b64b573c6baa96f0747d6fc91ed2f5b1c61607dc2dd4b3ad92ce6932bc476982';
const WEIGHTS_SHA = 'c5eec640fe2d67322d0d941c1519bc04d019a273829678097e3fc5f20a696142';
const CHUNK = 65536, PARALLEL = 6, PASSES = 12;

// Optional argument: a different target directory (useful for testing a clean fetch).
const dir = path.resolve(process.argv[2] ?? path.dirname(fileURLToPath(import.meta.url)));
fs.mkdirSync(dir, { recursive: true });
const file = name => path.join(dir, name);
const sha = b => createHash('sha256').update(b).digest('hex');

// The CDN has been slow and dropped connections, so fetch small ranges, keep
// finished ones on disk, and retry. Re-running resumes where it stopped.
async function download() {
  const cache = file('.fetch-cache');
  fs.mkdirSync(cache, { recursive: true });
  const n = Math.ceil(SIZE / CHUNK);
  const len = k => Math.min(CHUNK, SIZE - k * CHUNK);
  const part = k => path.join(cache, String(k));
  const missing = () => [...Array(n).keys()].filter(
    k => !fs.existsSync(part(k)) || fs.statSync(part(k)).size !== len(k));
  let lastError;
  for (let pass = 1; pass <= PASSES && missing().length; pass++) {
    const todo = missing();
    console.log(`  pass ${pass}: ${todo.length}/${n} chunks left`);
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let k; (k = todo.shift()) !== undefined;) {
        try {
          const a = k * CHUNK;
          const r = await fetch(URL_, {
            headers: { Range: `bytes=${a}-${a + len(k) - 1}`, 'Accept-Encoding': 'identity' },
            signal: AbortSignal.timeout(60000),
          });
          if (r.status !== 206) { await r.body?.cancel(); throw Error(`HTTP ${r.status}`); }
          const b = Buffer.from(await r.arrayBuffer());
          if (b.length !== len(k)) throw Error('short read');
          fs.writeFileSync(part(k), b);
        } catch (e) { lastError = e.cause?.message ?? e.message; }
      }
    }));
  }
  if (missing().length) throw Error(`download incomplete (${lastError}). Run setup again to resume.`);
  const page = Buffer.concat([...Array(n).keys()].map(k => fs.readFileSync(part(k))));
  fs.rmSync(cache, { recursive: true });
  if (sha(page) !== PAGE_SHA) throw Error('downloaded page does not match the pinned SHA-256; the upstream file changed or was corrupted');
  fs.writeFileSync(file('index.html'), page);
  return page;
}

function between(text, start, end) {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw Error(`page layout changed: cannot find ${start}`);
  return text.slice(i + start.length, j);
}

try {
  let page;
  if (fs.existsSync(file('index.html'))) {
    page = fs.readFileSync(file('index.html'));
    if (sha(page) !== PAGE_SHA) throw Error(`${file('index.html')} does not match the pinned SHA-256. Move it away and run setup again to download a clean copy.`);
    console.log('page: present, checksum ok');
  } else {
    console.log('page: downloading 3.4 MB');
    page = await download();
    console.log('page: downloaded, checksum ok');
  }
  const html = page.toString('utf8');
  const meta = JSON.parse(between(html, 'const meta = ', ';\nconst packed'));
  const weights = Buffer.from(between(html, "const packed = '", "'"), 'base64');
  if (sha(weights) !== WEIGHTS_SHA) throw Error('decoded weights do not match the pinned SHA-256');
  fs.writeFileSync(file('weights.bin'), weights);
  fs.writeFileSync(file('metadata.json'), JSON.stringify(meta) + '\n');
  fs.writeFileSync(file('model.js'), between(html, '<script type="text/plain" id="worker">', '</script>'));
  console.log(`model: unpacked ${weights.length / 4} float32 values, checksum ok`);
} catch (e) {
  console.error('setup failed:', e.message);
  process.exit(1);
}
