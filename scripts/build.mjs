import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Script } from 'node:vm';

const root = new URL('../', import.meta.url);
const require = createRequire(import.meta.url);
const staging = new URL('dist-build/', root);
const output = new URL('dist/', root);
const turndownDir = dirname(require.resolve('turndown/package.json'));
const gfmDir = dirname(require.resolve('turndown-plugin-gfm/package.json'));
const [turndown, gfm, selection, turndownLicense, gfmLicense] = await Promise.all([
  readFile(join(turndownDir, 'dist/turndown.js'), 'utf8'),
  readFile(join(gfmDir, 'dist/turndown-plugin-gfm.js'), 'utf8'),
  readFile(new URL('selection.js', staging), 'utf8'),
  readFile(join(turndownDir, 'LICENSE'), 'utf8'),
  readFile(join(gfmDir, 'LICENSE'), 'utf8'),
]);

// Chrome injects a classic script and returns the IIFE's completion value.
const bundle = `(() => {
'use strict';
${turndown}
${gfm}
${selection}
return captureSelection();
})();
`;
new Script(bundle, { filename: 'selection.js' });

await rm(output, { recursive: true, force: true });
await mkdir(output);
await Promise.all([
  cp(new URL('static/', root), output, { recursive: true }),
  ...['background.js', 'options.js', 'settings.js', 'storage.js', 'error.js'].map((file) =>
    cp(new URL(file, staging), new URL(file, output)),
  ),
  writeFile(new URL('selection.js', output), bundle),
  writeFile(new URL('third-party-licenses.txt', output), `Turndown\n${turndownLicense}\nTurndown GFM\n${gfmLicense}`),
]);
await rm(staging, { recursive: true, force: true });
