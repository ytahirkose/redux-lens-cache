// Syncs agent/trust docs from the repo root into lib/ (the published package) and
// generates llms-full.txt (= llms.txt + docs/GUIDE.md) for both locations.
// Usage: pnpm docs:sync
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lib = join(root, 'lib');
const mirrored = [
  'README.md',
  'CHANGELOG.md',
  'AGENTS.md',
  'SECURITY.md',
  'llms.txt',
  'skills/react-lens-cache/SKILL.md'
];

for (const file of mirrored) {
  await mkdir(dirname(join(lib, file)), { recursive: true });
  await copyFile(join(root, file), join(lib, file));
}

const llms = await readFile(join(root, 'llms.txt'), 'utf8');
const guide = await readFile(join(root, 'docs/GUIDE.md'), 'utf8');
const full = `${llms.trimEnd()}\n\n---\n\n<!-- Full guide (docs/GUIDE.md) -->\n\n${guide.trimEnd()}\n`;
await writeFile(join(root, 'llms-full.txt'), full);
await writeFile(join(lib, 'llms-full.txt'), full);
console.log(`synced ${mirrored.length} files and llms-full.txt into lib/`);
