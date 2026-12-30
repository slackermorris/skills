// Integration tests, run inside VS Code by run.mjs. Each test drives the
// extension through its commands and checks what VS Code shows and what the
// fake glab received.

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');
const vscode = require('vscode');

const env = process.env;
// VS Code replaces PATH with the login shell's, so the fake glab goes first here, in
// the extension host the extension shares.
process.env.PATH = `${env.FAKE_GLAB_BIN}:${process.env.PATH}`;
const repo = env.FIXTURE_REPO;
const base = env.FIXTURE_BASE;
const head = env.FIXTURE_HEAD;
const fileUri = (path) => vscode.Uri.file(join(repo, path));
const snapshot = (path, sha) => vscode.Uri.from({ scheme: 'code-review', path: `/${path}`, query: sha });
const glab = () => JSON.parse(readFileSync(env.FAKE_GLAB_STATE, 'utf8'));
const setGlab = (change) => writeFileSync(env.FAKE_GLAB_STATE, JSON.stringify({ ...glab(), ...change }));
const textOf = async (uri) => (await vscode.workspace.openTextDocument(uri)).getText();

// The extension's messages, captured so a test can assert on them and answer
// the modal confirmation.
let messages = [];
const answers = {};
for (const kind of ['showErrorMessage', 'showWarningMessage', 'showInformationMessage']) {
  vscode.window[kind] = async (message) => {
    messages.push({ kind, message });
    return answers[kind];
  };
}
const errors = () => messages.filter((m) => m.kind === 'showErrorMessage').map((m) => m.message);

const extensionApi = () => vscode.extensions.getExtension('jack-morris.code-review-guide').exports;
const ranges = async (uri) =>
  (await extensionApi().provideCommentingRanges(await vscode.workspace.openTextDocument(uri))).map((r) => [r.start.line + 1, r.end.line + 1]);

function thread(uri, line) {
  return { uri, range: new vscode.Range(line - 1, 0, line - 1, 0), comments: [], dispose() { this.disposed = true; } };
}
async function comment(uri, line, text) {
  const t = thread(uri, line);
  await vscode.commands.executeCommand('codeReview.addToReview', { thread: t, text });
  return t;
}
const position = (fields) => ({ position_type: 'text', base_sha: base, start_sha: base, head_sha: head, ...fields });

// A webview's tab reaches tabGroups after the command that opened it returns.
async function tabLabelled(label) {
  for (let tries = 0; tries < 50; tries++) {
    const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.label === label);
    if (tab) return tab;
    await new Promise((done) => setTimeout(done, 20));
  }
  return undefined;
}

async function openDiff(file) {
  await vscode.commands.executeCommand('codeReview.openDiff', file);
  const input = vscode.window.tabGroups.activeTabGroup.activeTab.input;
  assert.ok(input instanceof vscode.TabInputTextDiff, `${file} opened as a diff`);
  return input;
}

const tests = {
  // Runs first, before the extension has looked for glab.
  async 'finds glab through the login shell when PATH lacks it'() {
    const { PATH, SHELL } = process.env;
    process.env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
    process.env.SHELL = env.FAKE_LOGIN_SHELL;
    try {
      await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_MR);
    } finally {
      process.env.PATH = PATH;
      process.env.SHELL = SHELL;
    }
    assert.deepEqual(errors(), []);
    assert.ok(glab().calls.length > 0);
  },

  async 'opens a merge request review in a webview and the tree'() {
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_MR);
    assert.deepEqual(errors(), []);
    const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview);
    assert.match(tab.input.viewType, /codeReview\.guide/);
    assert.equal(tab.label, 'Overview · !7');

    const { tree } = extensionApi();
    const sections = tree.getChildren();
    assert.deepEqual(sections.map((s) => tree.getTreeItem(s).label), ['The a module', 'Not placed in a section']);
    const files = tree.getChildren(sections[0]).map((f) => tree.getTreeItem(f));
    assert.equal(files[1].description, 'lib');
    assert.equal(files[0].tooltip, 'Rewrites line 3.');
    assert.deepEqual(files[0].command.arguments, ['a.ts']);
    assert.equal(tree.getTreeItem(tree.getChildren(sections[1])[0]).tooltip, 'new.ts');
  },

  async 'opens each kind of file as a diff of the merge request commits'() {
    const modified = await openDiff('a.ts');
    assert.equal(modified.original.toString(), snapshot('a.ts', base).toString());
    assert.equal(modified.modified.toString(), fileUri('a.ts').toString());
    assert.match(await textOf(modified.original), /^line 3$/m);

    const added = await openDiff('new.ts');
    assert.equal(await textOf(added.original), '');
    assert.equal(added.modified.fsPath, join(repo, 'new.ts'));

    const deleted = await openDiff('gone.ts');
    assert.equal(await textOf(deleted.original), 'bye\n');
    assert.equal(await textOf(deleted.modified), '');

    const renamed = await openDiff('lib/styles.ts');
    assert.equal(renamed.original.path, '/old/styles.ts');
    assert.equal(renamed.modified.fsPath, join(repo, 'lib/styles.ts'));
    assert.deepEqual(errors(), []);
  },

  async 'opens a diff at a finding line, selected on the new side'() {
    await vscode.commands.executeCommand('codeReview.openDiff', 'a.ts', 6);
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor.document.uri.toString(), fileUri('a.ts').toString());
    assert.equal(editor.selection.active.line, 5);
    assert.deepEqual(errors(), []);
  },

  async 'offers comments only on lines the diff shows'() {
    assert.deepEqual(await ranges(fileUri('a.ts')), [[1, 9]]);
    assert.deepEqual(await ranges(snapshot('a.ts', base)), [[1, 8]]);
    assert.deepEqual(await ranges(fileUri('new.ts')), [[1, 2]]);
    assert.deepEqual(await ranges(snapshot('gone.ts', base)), [[1, 1]]);
    assert.deepEqual(await ranges(fileUri('README.md')), []);
    assert.deepEqual(await ranges(snapshot('new.ts', '')), []);
  },

  async 'offers no comments on a file edited since the merge request head'() {
    const document = await vscode.workspace.openTextDocument(fileUri('a.ts'));
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 0), 'edited\n');
    await vscode.workspace.applyEdit(edit);
    assert.deepEqual(await ranges(fileUri('a.ts')), []);
    const undo = new vscode.WorkspaceEdit();
    undo.delete(document.uri, new vscode.Range(0, 0, 1, 0));
    await vscode.workspace.applyEdit(undo);
    await document.save();
    assert.deepEqual(await ranges(fileUri('a.ts')), [[1, 9]]);
  },

  async 'shows a read-only snapshot when the file on disk differs from the head'() {
    const path = join(repo, 'a.ts');
    const original = readFileSync(path, 'utf8');
    writeFileSync(path, `${original}more\n`);
    try {
      const diff = await openDiff('a.ts');
      assert.equal(diff.modified.toString(), snapshot('a.ts', head).toString());
      assert.deepEqual(await ranges(diff.modified), [[1, 9]]);
    } finally {
      writeFileSync(path, original);
      // Later tests comment on a.ts, so wait for VS Code to reload it from disk.
      for (let tries = 0; (await textOf(fileUri('a.ts'))) !== original; tries++) {
        assert.ok(tries < 50, 'VS Code reloaded a.ts');
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  },

  async 'saves comments as GitLab drafts anchored to the right lines'() {
    const added = await comment(fileUri('a.ts'), 6, 'Why add this?');
    const removed = await comment(snapshot('a.ts', base), 3, 'Removed line');
    const context = await comment(fileUri('a.ts'), 1, 'Context line');
    await comment(fileUri('lib/styles.ts'), 6, 'Renamed file');
    await comment(snapshot('gone.ts', base), 1, 'Deleted file');
    await comment(fileUri('new.ts'), 2, 'Added file');

    assert.deepEqual(errors(), []);
    const posts = glab().calls.filter((c) => c.method === 'POST');
    for (const post of posts) assert.deepEqual(post.args, ['--header', 'Content-Type: application/json', '--input', '-']);
    assert.deepEqual(
      glab().drafts.map((d) => [d.note, d.position]),
      [
        ['Why add this?', position({ old_path: 'a.ts', new_path: 'a.ts', new_line: 6 })],
        ['Removed line', position({ old_path: 'a.ts', new_path: 'a.ts', old_line: 3 })],
        ['Context line', position({ old_path: 'a.ts', new_path: 'a.ts', old_line: 1, new_line: 1 })],
        ['Renamed file', position({ old_path: 'old/styles.ts', new_path: 'lib/styles.ts', new_line: 6 })],
        ['Deleted file', position({ old_path: 'gone.ts', new_path: 'gone.ts', old_line: 1 })],
        ['Added file', position({ old_path: 'new.ts', new_path: 'new.ts', new_line: 2 })],
      ],
    );
    for (const t of [added, removed, context]) {
      assert.equal(t.comments[0].contextValue, 'draft');
      assert.equal(t.canReply, false);
      assert.equal(t.label, 'Draft on !7');
    }
    assert.equal(added.comments[0].body.value, 'Why add this?');
  },

  async 'refuses a line outside the diff without calling GitLab'() {
    const before = glab().calls.length;
    await comment(fileUri('a.ts'), 10, 'Outside');
    assert.equal(glab().calls.length, before);
    assert.match(errors().at(-1), /line 10 is not one of them/);
    messages = [];
  },

  async 'keeps the text of a comment GitLab refuses'() {
    const refused = await comment(fileUri('a.ts'), 2, 'REFUSE me');
    assert.match(errors().at(-1), /GitLab did not save the comment: .*position is invalid/);
    assert.equal(refused.comments.at(-1).body, 'REFUSE me');
    assert.equal(refused.comments.at(-1).author.name, 'Not saved to GitLab');
    messages = [];
  },

  async 'deletes a draft from GitLab and its thread'() {
    const t = await comment(fileUri('a.ts'), 7, 'Delete me');
    const id = t.comments[0].draftId;
    await vscode.commands.executeCommand('codeReview.deleteDraft', t.comments[0]);
    assert.equal(t.disposed, true);
    assert.ok(!glab().drafts.some((d) => d.id === id));
    assert.deepEqual(errors(), []);
  },

  async 'edits a draft on GitLab, and cancelling an edit keeps the saved text'() {
    const t = await comment(fileUri('a.ts'), 7, 'First wording');
    const id = t.comments[0].draftId;
    await vscode.commands.executeCommand('codeReview.editDraft', t.comments[0]);
    assert.equal(t.comments[0].mode, vscode.CommentMode.Editing);
    assert.equal(t.comments[0].contextValue, 'editingDraft');

    await vscode.commands.executeCommand('codeReview.saveDraft', { ...t.comments[0], body: 'Second wording' });
    assert.equal(glab().drafts.find((d) => d.id === id).note, 'Second wording');
    assert.equal(t.comments[0].mode, vscode.CommentMode.Preview);
    assert.equal(t.comments[0].body.value, 'Second wording');

    await vscode.commands.executeCommand('codeReview.editDraft', t.comments[0]);
    await vscode.commands.executeCommand('codeReview.cancelDraftEdit', { ...t.comments[0], body: 'Discarded' });
    assert.equal(t.comments[0].mode, vscode.CommentMode.Preview);
    assert.equal(t.comments[0].body.value, 'Second wording');
    assert.equal(glab().drafts.find((d) => d.id === id).note, 'Second wording');
    assert.deepEqual(errors(), []);
  },

  async 'keeps an edit GitLab refuses open with its text'() {
    const t = await comment(fileUri('a.ts'), 7, 'Kept wording');
    const id = t.comments[0].draftId;
    await vscode.commands.executeCommand('codeReview.editDraft', t.comments[0]);
    await vscode.commands.executeCommand('codeReview.saveDraft', { ...t.comments[0], body: 'REFUSE this' });
    assert.match(errors().at(-1), /^GitLab did not save the edit: .*note is invalid/);
    assert.equal(t.comments[0].mode, vscode.CommentMode.Editing);
    assert.equal(t.comments[0].body, 'REFUSE this');
    assert.equal(glab().drafts.find((d) => d.id === id).note, 'Kept wording');
    messages = [];
  },

  async 'reloads drafts on reopening and counts the ones it cannot place'() {
    const stale = { id: 99, note: 'Older version', position: position({ head_sha: 'f'.repeat(40), old_path: 'a.ts', new_path: 'a.ts', new_line: 1 }) };
    const general = { id: 98, note: 'General', position: null };
    setGlab({ drafts: [...glab().drafts, stale, general] });
    messages = [];
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_MR);
    assert.deepEqual(errors(), []);
    assert.match(messages.at(-1).message, /^2 of your draft comments on !7 are not on this diff's lines/);
  },

  async 'publishes every draft after confirmation'() {
    const t = await comment(fileUri('a.ts'), 4, 'Last one');
    const count = glab().drafts.length;
    messages = [];
    answers.showWarningMessage = undefined;
    await vscode.commands.executeCommand('codeReview.submitReview');
    assert.equal(glab().drafts.length, count, 'dismissing the confirmation publishes nothing');

    answers.showWarningMessage = 'Publish';
    await vscode.commands.executeCommand('codeReview.submitReview');
    assert.deepEqual(errors(), []);
    assert.equal(glab().drafts.length, 0);
    assert.equal(glab().published.length, count);
    assert.equal(messages.at(-1).message, `Published ${count} draft comments to !7.`);
    assert.equal(t.label, 'Published on !7');
    assert.equal(t.comments[0].contextValue, 'published');

    await vscode.commands.executeCommand('codeReview.submitReview');
    assert.equal(messages.at(-1).message, 'You have no draft comments on !7.');
  },

  async 'opens a working-tree review without GitLab'() {
    const before = glab().calls.length;
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_WORKING_TREE);
    assert.deepEqual(errors(), []);
    assert.equal(glab().calls.length, before);
    const diff = await openDiff('a.ts');
    assert.equal(diff.modified.toString(), fileUri('a.ts').toString());
    assert.deepEqual(await ranges(fileUri('a.ts')), []);
    const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview);
    assert.equal(tab.label, 'Overview');
  },

  async 'adds the findings report to the open review without reloading it'() {
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_REPORT);
    await vscode.commands.executeCommand('codeReview.showReport');
    assert.equal(messages.at(-1).message, 'This review has no findings report yet.');

    const manifest = JSON.parse(readFileSync(env.MANIFEST_REPORT, 'utf8'));
    writeFileSync(env.MANIFEST_REPORT, JSON.stringify({ ...manifest, report: env.REPORT_HTML }));
    const before = glab().calls.length;
    await vscode.commands.executeCommand('codeReview.showReport', env.MANIFEST_REPORT);
    assert.deepEqual(errors(), []);
    assert.equal(glab().calls.length, before);
    const tab = await tabLabelled('Findings · !7');
    assert.ok(tab, 'the report opened in a tab');
    assert.match(tab.input.viewType, /codeReview\.report/);
  },

  async 'reopens both tabs after they are closed'() {
    const webviewTabs = () =>
      vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview);
    await vscode.window.tabGroups.close(webviewTabs());
    assert.deepEqual(webviewTabs(), []);

    await vscode.commands.executeCommand('codeReview.showTabs');
    let labels = [];
    for (let tries = 0; labels.length < 2 && tries < 50; tries++) {
      await new Promise((done) => setTimeout(done, 20));
      labels = webviewTabs().map((t) => t.label);
    }
    assert.deepEqual(labels.sort(), ['Findings · !7', 'Overview · !7']);
  },

  async 'closes the review, its tabs and its tree'() {
    await vscode.commands.executeCommand('codeReview.close');
    const webviewTabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview);
    assert.deepEqual(webviewTabs, []);
    assert.deepEqual(extensionApi().tree.getChildren(), []);
    assert.deepEqual(await ranges(fileUri('a.ts')), []);

    await vscode.commands.executeCommand('codeReview.showGuide');
    assert.equal(messages.at(-1).message, 'Open a review first, with "Code Review: Open Review…".');
  },

    async 'opens the review folder chosen in the Open Review dialog'() {
    const { showOpenDialog } = vscode.window;
    let options;
    vscode.window.showOpenDialog = async (given) => {
      options = given;
      return [vscode.Uri.file(env.REVIEW_FOLDER)];
    };
    try {
      await vscode.commands.executeCommand('codeReview.open');
    } finally {
      vscode.window.showOpenDialog = showOpenDialog;
    }
    assert.equal(options.canSelectFolders, true);
    // The fixture repo has no folder of its own there, so the dialog falls back to agent-plans.
    const plans = join(homedir(), 'Desktop', 'agent-plans');
    assert.equal(options.defaultUri?.fsPath, existsSync(plans) ? plans : undefined);
    assert.deepEqual(errors(), []);
    assert.ok(await tabLabelled('Overview'), 'the overview opened in a tab');
    assert.ok(await tabLabelled('Findings'), 'the report opened in a tab');
    let active;
    for (let tries = 0; active !== 'Overview' && tries < 50; tries++) {
      await new Promise((done) => setTimeout(done, 20));
      active = vscode.window.tabGroups.activeTabGroup.activeTab?.label;
    }
    assert.equal(active, 'Overview');
  },

  async 'ticks the files whose changes are staged'() {
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_MR);
    const { tree } = extensionApi();
    const sections = () => tree.getChildren().map((s) => tree.getTreeItem(s));
    assert.deepEqual(sections().map((s) => s.description), [undefined, undefined], 'no progress while the commits are committed');

    const git = (...args) => execFileSync('git', args, { cwd: repo });
    git('reset', '-q', base);
    try {
      git('add', '--', 'a.ts', 'lib/styles.ts', 'old/styles.ts');
      let descriptions = [];
      for (let tries = 0; descriptions[0] !== '2/2 reviewed' && tries < 100; tries++) {
        await new Promise((done) => setTimeout(done, 50));
        descriptions = sections().map((s) => s.description);
      }
      assert.deepEqual(descriptions, ['2/2 reviewed', '0/2 reviewed']);
      const [moduleSection, unplaced] = tree.getChildren();
      assert.equal(tree.getTreeItem(tree.getChildren(moduleSection)[0]).iconPath.id, 'pass-filled');
      assert.equal(tree.getTreeItem(tree.getChildren(unplaced)[0]).iconPath.id, 'circle-large-outline');
    } finally {
      // Puts the branch back on the head commit. The working tree already matches it.
      git('reset', '-q', head);
    }
  },

  async 'says which commit is missing from the clone'() {
    await vscode.commands.executeCommand('codeReview.open', env.MANIFEST_MISSING_COMMIT);
    assert.match(errors().at(-1), /Could not open the review: commit 00000000 of !8 is not in this clone/);
  },
};

async function run() {
  const failures = [];
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`  ✓ ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`  ✗ ${name}\n${error.stack}`);
    }
  }
  console.log(`${Object.keys(tests).length - failures.length} passed, ${failures.length} failed`);
  if (failures.length > 0) throw new Error(`${failures.length} integration test(s) failed`);
}

module.exports = { run };
