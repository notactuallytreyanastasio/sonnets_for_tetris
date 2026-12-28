// Runs the page's own inference code (model.js, unmodified) under Node.
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => {
  try { return fs.readFileSync(new URL(name, import.meta.url)); }
  catch (e) {
    if (e.code === 'ENOENT') throw Error(`daughter/${name} is missing. Run ./setup.sh first.`);
    throw e;
  }
};

export function load() {
  const meta = JSON.parse(read('metadata.json'));
  const w = read('weights.bin');
  const bytes = w.buffer.slice(w.byteOffset, w.byteOffset + w.length); // aligned copy

  // model.js is a Web Worker script: it sets self.onmessage and replies via self.postMessage.
  let receive = () => {};
  const self = { postMessage: m => receive(m) };
  const context = vm.createContext({ self });
  vm.runInContext(read('model.js').toString('utf8'), context, { filename: 'model.js' });
  const send = data => {
    let error;
    const handler = receive;
    receive = m => { if (m.error) error = m.error; else handler(m); };
    try { self.onmessage({ data }); } finally { receive = handler; }
    if (error) throw Error(error);
  };
  send({ meta, bytes });

  const vocab = Array.from(meta.page);
  return {
    meta,
    vocab,
    // Low-level access: model.context() has write(text), logProbs() and fork().
    model: vm.runInContext('model', context),
    unknown: text => [...new Set(Array.from(text).filter(c => !vocab.includes(c)))],
    // Same input rule and defaults as the page. Sample i uses seed + i.
    generate({ prompt = '', prefix = true, length = 80, temperature = 0.85, count = 1, seed = 0 } = {}) {
      const input = (prefix && !prompt.startsWith('~') ? '~' : '') + prompt || '~';
      const samples = Array(count).fill('');
      receive = m => { if (m.text !== undefined) samples[m.i] = m.text; };
      try { send({ input, length, temperature, count, seed }); } finally { receive = () => {}; }
      return samples.map((text, i) => ({ seed: (seed + i) >>> 0, text }));
    },
  };
}
