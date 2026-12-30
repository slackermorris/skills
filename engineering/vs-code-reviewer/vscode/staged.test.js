const { expect, test } = require('bun:test');
const { stagingByPath } = require('./staged');

test('reads staged, partly staged and unstaged files from git status', () => {
  const status = ['M  a.ts', 'MM b.ts', ' M c.ts', 'A  lib/new.ts', 'D  old.ts', ' D gone.ts', '?? untracked.ts', ''].join('\0');

  expect([...stagingByPath(status)]).toEqual([
    ['a.ts', 'staged'],
    ['b.ts', 'partly'],
    ['c.ts', 'unstaged'],
    ['lib/new.ts', 'staged'],
    ['old.ts', 'staged'],
    ['gone.ts', 'unstaged'],
    ['untracked.ts', 'unstaged'],
  ]);
});

test('reads an empty status as no changed files', () => {
  expect(stagingByPath('').size).toBe(0);
});
