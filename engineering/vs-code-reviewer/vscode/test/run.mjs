// Runs suite.js inside a real VS Code against a throwaway git repo, with a
// fake glab first on PATH, so the test never reaches GitLab.
//
//   bun test/run.mjs

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';

const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'code-review-guide-'));
const repo = join(root, 'repo');
const write = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const lines = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`).join('\n') + '\n';

mkdirSync(repo);
git('init', '-q', '-b', 'main');
git('config', 'user.email', 'test@example.com');
git('config', 'user.name', 'Test');
git('config', 'commit.gpgsign', 'false');
write('a.ts', lines('line ', 10));
write('gone.ts', 'bye\n');
write('old/styles.ts', lines('style ', 12));
write('README.md', 'unchanged\n');
git('add', '-A');
git('commit', '-q', '-m', 'base');
const base = git('rev-parse', 'HEAD');

// a.ts: line 3 rewritten and a line added after line 5. new.ts added,
// gone.ts deleted, and styles.ts moved with one line changed.
write('a.ts', lines('line ', 10).replace('line 3\n', 'line three\n').replace('line 5\n', 'line 5\nadded\n'));
write('new.ts', 'one\ntwo\n');
git('rm', '-q', 'gone.ts');
mkdirSync(join(repo, 'lib'));
git('mv', 'old/styles.ts', 'lib/styles.ts');
write('lib/styles.ts', lines('style ', 12).replace('style 6\n', 'style six\n'));
git('add', '-A');
git('commit', '-q', '-m', 'head');
const head = git('rev-parse', 'HEAD');

const html = join(root, 'overview.html');
writeFileSync(html, '<!doctype html><body><button type="button" data-file="a.ts">a.ts</button></body>');
const report = join(root, 'report.html');
writeFileSync(report, '<!doctype html><body><h1>Findings</h1></body>');
const sections = [
  { title: 'The `a` module', files: [{ file: 'a.ts', summary: 'Rewrites `line 3`.' }, { file: 'lib/styles.ts', summary: 'Moves the styles.' }] },
  { title: 'Not placed in a section', files: [{ file: 'new.ts', summary: '' }, { file: 'gone.ts', summary: '' }] },
];
const manifest = (name, fields) => {
  const path = join(root, `${name}.review.json`);
  writeFileSync(path, JSON.stringify({ repo, html, mr: null, base: null, sections, ...fields }));
  return path;
};

// A review folder as the skill saves one, for the Open Review dialog to choose.
const reviewFolder = join(root, '2026-11-07-a-branch');
mkdirSync(reviewFolder);
writeFileSync(join(reviewFolder, 'overview.review.json'), JSON.stringify({ repo, html, report, mr: null, base, sections }));

const statePath = join(root, 'glab-state.json');
const refs = { base_sha: base, start_sha: base, head_sha: head };
writeFileSync(
  statePath,
  JSON.stringify({
    mrs: {
      7: { iid: 7, web_url: 'https://gitlab.example.com/mr/7', diff_refs: refs },
      8: { iid: 8, web_url: 'https://gitlab.example.com/mr/8', diff_refs: { ...refs, head_sha: '0'.repeat(40) } },
    },
    drafts: [],
    published: [],
    nextId: 1,
    calls: [],
  }),
);
const bin = join(root, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'glab'), `#!/bin/sh\nexec "${process.execPath}" "${join(here, 'fake-glab.mjs')}" "$@"\n`);
chmodSync(join(bin, 'glab'), 0o755);
// Stands in for the user's login shell, which knows where glab is when VS Code's PATH does not.
const loginShell = join(root, 'login-shell');
writeFileSync(loginShell, `#!/bin/sh\necho "${join(bin, 'glab')}"\n`);
chmodSync(loginShell, 0o755);

// test-electron 2.5 expects the macOS binary to be called Electron. Newer VS
// Code builds call it Code.
const downloaded = await downloadAndUnzipVSCode('1.144.0');
const vscodeExecutablePath = existsSync(downloaded) ? downloaded : join(dirname(downloaded), 'Code');

try {
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: dirname(here),
    extensionTestsPath: join(here, 'suite.js'),
    launchArgs: [repo, '--disable-extensions', '--disable-workspace-trust', `--user-data-dir=${join(root, 'user-data')}`],
    extensionTestsEnv: {
      FAKE_GLAB_BIN: bin,
      FAKE_LOGIN_SHELL: loginShell,
      FAKE_GLAB_STATE: statePath,
      FIXTURE_REPO: repo,
      FIXTURE_BASE: base,
      FIXTURE_HEAD: head,
      MANIFEST_MR: manifest('mr', { mr: 7 }),
      MANIFEST_WORKING_TREE: manifest('working-tree', { base }),
      MANIFEST_MISSING_COMMIT: manifest('missing-commit', { mr: 8 }),
      MANIFEST_REPORT: manifest('report', { mr: 7 }),
      REPORT_HTML: report,
      REVIEW_FOLDER: reviewFolder,
    },
  });
  rmSync(root, { recursive: true, force: true });
} catch (error) {
  console.error(`Integration tests failed. Fixture kept at ${root}`);
  console.error(error);
  process.exit(1);
}
