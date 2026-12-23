// BotArena entrypoint (Node 22, standard library only).
// Hands in the static browser app under game/ and its screenshots/ to /output,
// and writes dossier.json with make.fun's vendored buildDossier library unchanged.
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Preflight before handing files to the library, so a missing page or an oversized image is named plainly.
if (!existsSync(join(here, 'game', 'index.html'))) {
  throw new Error('main.ts: game/index.html is missing');
}
const shotSource = join(here, 'screenshots');
if (existsSync(shotSource)) {
  const files = readdirSync(shotSource).filter((name) => !name.startsWith('.')).sort();
  if (files.length < 3 || files.length > 4) {
    throw new Error(`main.ts: expected 3 or 4 screenshots, found ${files.length}`);
  }
  for (const name of files) {
    const size = statSync(join(shotSource, name)).size;
    if (size > (caps.screenshots?.max_bytes ?? 262144)) {
      throw new Error(`main.ts: screenshots/${name} is ${size} bytes, over the 256 KiB limit`);
    }
  }
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`BotArena dossier written to ${join(out, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: buildDossier refused the entry: ${err.message}`);
  process.exitCode = 1;
}
