// Installs this extension when VS Code has a different version, then restarts
// VS Code's extension host through the running extension so the new code loads.
// Run it after changing the extension, so the new version loads without the command palette.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dir;
const { publisher, name, version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const id = `${publisher}.${name}`;

const installed = execFileSync('code', ['--list-extensions', '--show-versions'], { encoding: 'utf8' })
  .split('\n')
  .find((line) => line.toLowerCase().startsWith(`${id.toLowerCase()}@`));

if (installed === `${id}@${version}`) {
  console.log(`${id}@${version} is installed`);
} else {
  execFileSync('bun', ['run', 'install-extension'], { cwd: here, stdio: 'inherit' });
  // 0.1.0, the only version before the /restart handler, would treat the URI as a
  // review to open and show an error. After replacing it, reload the window once by hand.
  const previous = installed?.split('@')[1];
  if (previous && previous !== '0.1.0') execFileSync('open', [`vscode://${id}/restart`]);
  console.log(`installed ${id}@${version}${previous ? `, replacing ${previous}` : ''}`);
  if (previous === '0.1.0') console.log('reload the VS Code window once to load it');
}
