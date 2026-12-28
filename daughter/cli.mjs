import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { load } from './lib.mjs';

const HELP = `Usage: ./poem [options] [opening line]

Continues an opening line in Traditional Chinese. With no opening, starts a new poem.

  -t, --temp N      temperature, 0.1 to 1.6 (default 0.85; lower is more repetitive)
  -n, --length N    new characters per sample, 1 to 4096 (default 80)
  -c, --count N     number of samples, 1 to 100 (default 1)
  -s, --seed N      first seed, 0 to 4294967295 (default random; sample i uses seed+i)
      --no-prefix   do not add "~" (the new-poem marker) before the opening
      --json        print JSON instead of text
      --vocab       print the characters the model knows
      --info        print the model configuration
  -h, --help        show this help

Examples:
  ./poem 今夜的月
  ./poem -c 3 -s 42 -n 48 春風又來
`;

function number(name, value, min, max, integer = true) {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
    throw Error(`--${name} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`);
  return n;
}

try {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      temp: { type: 'string', short: 't', default: '0.85' },
      length: { type: 'string', short: 'n', default: '80' },
      count: { type: 'string', short: 'c', default: '1' },
      seed: { type: 'string', short: 's' },
      'no-prefix': { type: 'boolean' },
      json: { type: 'boolean' }, vocab: { type: 'boolean' }, info: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (v.help) { process.stdout.write(HELP); process.exit(0); }

  const settings = {
    prompt: positionals.join(' '),
    prefix: !v['no-prefix'],
    temperature: number('temp', v.temp, 0.1, 1.6, false),
    length: number('length', v.length, 1, 4096),
    count: number('count', v.count, 1, 100),
    seed: v.seed === undefined ? randomInt(2 ** 32) : number('seed', v.seed, 0, 2 ** 32 - 1),
  };
  const daughter = load();
  if (v.vocab) {
    console.log(daughter.vocab.filter(c => c !== '\n').join(''));
  } else if (v.info) {
    console.log(JSON.stringify({ config: daughter.meta.c, weights: daughter.meta.weights }, null, 2));
  } else {
    const unknown = daughter.unknown(settings.prompt);
    if (unknown.length) console.error(`warning: not in the vocabulary, read as "unknown": ${unknown.join(' ')}`);
    const samples = daughter.generate(settings);
    if (v.json) console.log(JSON.stringify({ ...settings, unknown, samples }, null, 2));
    else for (const s of samples) console.log(`--- seed ${s.seed}\n${settings.prompt}${s.text}\n`);
  }
} catch (e) {
  console.error(`poem: ${e.message}`);
  process.exit(1);
}
