// After changing the extension, bump the version in package.json and run
// `bun run ensure-installed`. Reviews do not check, so VS Code keeps the old copy until then.
//
// Shows the vs-code-reviewer skill's guided review in VS Code. The overview and
// guide open in a webview, each file opens in the native diff editor, and line
// comments go to the merge request as GitLab draft notes, or to the pull request
// as a pending GitHub review, until the review is submitted.
//
// The skill opens a review with
//   vscode://jack-morris.code-review-guide/open?manifest=<path to .review.json>
// where render-report.mjs writes the manifest next to the guide page. The
// findings report is written later, so the skill adds it to the manifest and opens it with
//   vscode://jack-morris.code-review-guide/report?manifest=<same path>

const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { homedir } = require('node:os');
const { basename, dirname, join, relative } = require('node:path');
const { lineRuns, linePosition, parseDiff } = require('./diff');
const { stagingByPath } = require('./staged');

// Read-only file contents at a commit: code-review:/<path>?<sha>. No sha means
// an empty file, the missing side of an added or deleted file.
const SCHEME = 'code-review';

let review;
let panel;
let reportPanel;
let controller;
let tree;
let statusItem;
let indexWatcher;
const threads = new Set();

function run(command, args, cwd, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd, maxBuffer: 256 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const failure = new Error(stderr.trim() || error.message);
      failure.code = error.code;
      reject(failure);
    });
    child.stdin.end(input);
  });
}

// VS Code opened from the Dock or a link can start with a bare PATH that lacks
// Homebrew's bin, so ask the login shell where the CLI is.
const cliPaths = new Map();
async function runCli(name, args, repo, input) {
  try {
    return await run(cliPaths.get(name) ?? name, args, repo, input);
  } catch (error) {
    if (error.code !== 'ENOENT' || cliPaths.has(name)) throw error;
  }
  const found = await run(process.env.SHELL || '/bin/zsh', ['-lc', `command -v ${name}`], repo).catch(() => '');
  if (!found.trim()) throw new Error(`${name} is not installed or not on your login shell's PATH. Install it with brew install ${name}, then run ${name} auth login.`);
  cliPaths.set(name, found.trim());
  return run(found.trim(), args, repo, input);
}

// glab resolves :id from the repo's remote and authenticates from its keychain,
// so the extension never handles a token.
async function gitlab(repo, method, endpoint, body) {
  const args = ['api', '--method', method, `projects/:id/merge_requests/${endpoint}`];
  if (body) args.push('--header', 'Content-Type: application/json', '--input', '-');
  const output = await runCli('glab', args, repo, body ? JSON.stringify(body) : '');
  return output.trim() ? JSON.parse(output) : null;
}

// gh fills in {owner} and {repo} from the repo's remote, and likewise keeps the token.
async function github(repo, method, endpoint, body) {
  const args = ['api', '--method', method, endpoint];
  if (body) args.push('--input', '-');
  const output = await runCli('gh', args, repo, body ? JSON.stringify(body) : '');
  const data = output.trim() ? JSON.parse(output) : null;
  if (data?.errors) throw new Error(data.errors.map((error) => error.message).join('; '));
  return data;
}

// GitLab keeps each draft note on its own. A draft carries the side and line it
// sits on, so the extension can place it on the diff.
async function gitlabHost(repo, iid) {
  const data = await gitlab(repo, 'GET', String(iid));
  const refs = data.diff_refs;
  const mergeRequest = (method, endpoint, body) => gitlab(repo, method, `${iid}${endpoint}`, body);
  return {
    name: 'GitLab',
    ref: `!${iid}`,
    url: data.web_url,
    base: refs.base_sha,
    head: refs.head_sha,
    async listDrafts() {
      const drafts = await mergeRequest('GET', '/draft_notes?per_page=100');
      return drafts.map(({ id, note, position }) => ({
        id,
        note,
        side: position?.new_line != null ? 'new' : 'old',
        oldPath: position?.old_path,
        newPath: position?.new_path,
        line: position?.new_line ?? position?.old_line,
        headSha: position?.head_sha,
      }));
    },
    async addDraft(file, side, line, note) {
      const { base_sha, start_sha, head_sha } = refs;
      const position = { position_type: 'text', base_sha, start_sha, head_sha, ...linePosition(file, side, line) };
      const draft = await mergeRequest('POST', '/draft_notes', { note, position });
      return { id: draft.id, note: draft.note };
    },
    updateDraft: (id, note) => mergeRequest('PUT', `/draft_notes/${id}`, { note }),
    deleteDraft: (id) => mergeRequest('DELETE', `/draft_notes/${id}`),
    publish: () => mergeRequest('POST', '/draft_notes/bulk_publish'),
  };
}

// GitHub holds drafts as the comments of your one pending review on the pull
// request. REST cannot add a comment to a pending review, so edits go through GraphQL.
async function githubHost(repo, number) {
  const pull = `repos/{owner}/{repo}/pulls/${number}`;
  const data = await github(repo, 'GET', pull);
  const head = data.head.sha;
  await requireCommits(repo, [data.base.sha, head], `#${number}`);
  // GitHub diffs a pull request against the merge base, and anchors comments to that diff.
  const base = (await run('git', ['merge-base', data.base.sha, head], repo)).trim();
  const graphql = (query, variables) => github(repo, 'POST', 'graphql', { query, variables });
  const pendingReview = async () =>
    (await github(repo, 'GET', `${pull}/reviews?per_page=100`)).find((r) => r.state === 'PENDING') ?? null;

  return {
    name: 'GitHub',
    ref: `#${number}`,
    url: data.html_url,
    base,
    head,
    async listDrafts() {
      const pending = await pendingReview();
      if (!pending) return [];
      const comments = await github(repo, 'GET', `${pull}/reviews/${pending.id}/comments?per_page=100`);
      return comments.map((comment) => ({
        id: comment.node_id,
        note: comment.body,
        side: comment.side === 'LEFT' ? 'old' : 'new',
        oldPath: review.files.get(comment.path)?.oldPath ?? comment.path,
        newPath: comment.path,
        line: comment.line ?? comment.original_line,
        headSha: comment.commit_id,
      }));
    },
    async addDraft(file, side, line, body) {
      let reviewId = (await pendingReview())?.node_id;
      if (!reviewId) {
        const created = await graphql(
          'mutation($pr: ID!, $commit: GitObjectID!) { addPullRequestReview(input: {pullRequestId: $pr, commitOID: $commit}) { pullRequestReview { id } } }',
          { pr: data.node_id, commit: head },
        );
        reviewId = created.data.addPullRequestReview.pullRequestReview.id;
      }
      const added = await graphql(
        'mutation($review: ID!, $path: String!, $line: Int!, $side: DiffSide!, $body: String!) { addPullRequestReviewThread(input: {pullRequestReviewId: $review, path: $path, line: $line, side: $side, body: $body}) { thread { comments(first: 1) { nodes { id body } } } } }',
        { review: reviewId, path: file.newPath ?? file.oldPath, line, side: side === 'new' ? 'RIGHT' : 'LEFT', body },
      );
      const comment = added.data.addPullRequestReviewThread.thread.comments.nodes[0];
      return { id: comment.id, note: comment.body };
    },
    updateDraft: (id, body) =>
      graphql(
        'mutation($id: ID!, $body: String!) { updatePullRequestReviewComment(input: {pullRequestReviewCommentId: $id, body: $body}) { clientMutationId } }',
        { id, body },
      ),
    deleteDraft: (id) =>
      graphql('mutation($id: ID!) { deletePullRequestReviewComment(input: {id: $id}) { clientMutationId } }', { id }),
    async publish() {
      const pending = await pendingReview();
      await github(repo, 'POST', `${pull}/reviews/${pending.id}/events`, { event: 'COMMENT' });
    },
  };
}

async function requireCommits(repo, shas, ref) {
  for (const sha of shas) {
    try {
      await run('git', ['cat-file', '-e', `${sha}^{commit}`], repo);
    } catch {
      throw new Error(`commit ${sha.slice(0, 8)} of ${ref} is not in this clone. Run git fetch, then open the review again.`);
    }
  }
}

async function openReview(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const repo = manifest.repo;
  let host = null;
  let base = manifest.base;
  let head = null;

  // Comments anchor to the merge request's diff, so its commits, not the
  // working tree, define what the diffs show.
  if (manifest.mr) {
    host = await gitlabHost(repo, manifest.mr);
    await requireCommits(repo, [host.base, host.head], host.ref);
  } else if (manifest.pr) {
    host = await githubHost(repo, manifest.pr);
  }
  if (host) {
    base = host.base;
    head = host.head;
  }

  const diff = await run(
    'git',
    ['diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '-M', '-U3', base, ...(head ? [head] : [])],
    repo,
  );
  const files = parseDiff(diff);
  const all = [...files.values()];

  for (const thread of threads) thread.dispose();
  threads.clear();
  panel?.dispose();
  reportPanel?.dispose();
  review = {
    manifestPath,
    manifest,
    repo,
    base,
    head,
    host,
    files,
    byOld: new Map(all.filter((file) => file.oldPath).map((file) => [file.oldPath, file])),
    byNew: new Map(all.filter((file) => file.newPath).map((file) => [file.newPath, file])),
    headTexts: new Map(),
    staging: new Map(),
    tracksStaging: false,
  };
  await watchStaging().catch(sayStagingFailed);
  await vscode.commands.executeCommand('setContext', 'codeReview.isOpen', true);
  await vscode.commands.executeCommand('setContext', 'codeReview.hasMergeRequest', Boolean(host));
  await vscode.commands.executeCommand('setContext', 'codeReview.hasReport', Boolean(manifest.report));
  tree.refresh();
  statusItem.text = host ? `$(book) Review · ${host.ref}` : '$(book) Review';
  statusItem.show();
  showReviewTabs();
  if (host) {
    await loadDrafts().catch((error) =>
      vscode.window.showErrorMessage(`Could not load your draft comments on ${host.ref}: ${error.message}`),
    );
  }
}

// The skill unstages the commits under review, and the user stages each file
// once they have reviewed it. Watching the index lets the tree tick a file as
// soon as it is staged.
async function watchStaging() {
  indexWatcher?.dispose();
  const gitDir = (await run('git', ['rev-parse', '--absolute-git-dir'], review.repo)).trim();
  indexWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(gitDir), 'index'));
  const refresh = () => refreshStaging().catch(sayStagingFailed);
  indexWatcher.onDidChange(refresh);
  indexWatcher.onDidCreate(refresh);
  indexWatcher.onDidDelete(refresh);
  await refreshStaging();
}

async function refreshStaging() {
  const current = review;
  if (!current) return;
  // --no-optional-locks stops status rewriting the index, which would set off the watcher again.
  const status = await run(
    'git',
    ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'],
    current.repo,
  );
  if (review !== current) return;
  current.staging = stagingByPath(status);
  // Progress shows only once the commits are unstaged, when git status lists the guide's files.
  current.tracksStaging = current.manifest.sections.some((section) =>
    section.files.some(({ file }) => current.staging.has(file)),
  );
  tree.refresh();
}

const sayStagingFailed = (error) =>
  vscode.window.showErrorMessage(`Could not read which files are staged: ${error.message}`);

// A file git status no longer lists has nothing left to review, for example
// because the user committed it again.
const isReviewed = (file) => (review.staging.get(file) ?? 'staged') === 'staged';

// A guide file missing from the diff is an untracked file in a working-tree review.
const fileFor = (key) =>
  review.files.get(key) ?? { oldPath: null, newPath: key, oldLines: new Map(), newLines: new Map() };

const snapshot = (path, sha) => vscode.Uri.from({ scheme: SCHEME, path: `/${path}`, query: sha });

async function headText(path) {
  if (!review.headTexts.has(path)) {
    review.headTexts.set(path, await run('git', ['show', `${review.head}:${path}`], review.repo));
  }
  return review.headTexts.get(path);
}

const leftUri = (file) => snapshot(file.oldPath ?? file.newPath, file.oldPath ? review.base : '');

// The file on disk when it matches the merge request's head, so the language
// server and Claude Code see a real path. Otherwise a read-only snapshot, so a
// comment never lands on a line that has moved since.
async function rightUri(file) {
  if (!file.newPath) return snapshot(file.oldPath, '');
  const onDisk = vscode.Uri.file(join(review.repo, file.newPath));
  if (!review.head) return onDisk;
  let text;
  try {
    text = readFileSync(onDisk.fsPath, 'utf8');
  } catch {
    return snapshot(file.newPath, review.head);
  }
  return text === (await headText(file.newPath)) ? onDisk : snapshot(file.newPath, review.head);
}

function provideTextDocumentContent(uri) {
  if (!review || !uri.query) return '';
  return run('git', ['show', `${uri.query}:${uri.path.slice(1)}`], review.repo);
}

// Which file and side of the merge request's diff a document shows, or null
// when it cannot take a comment.
async function commentTarget(document) {
  if (!review?.host) return null;
  const { uri } = document;
  if (uri.scheme === SCHEME) {
    const path = uri.path.slice(1);
    if (uri.query === review.base && review.byOld.has(path)) return { file: review.byOld.get(path), side: 'old' };
    if (uri.query === review.head && review.byNew.has(path)) return { file: review.byNew.get(path), side: 'new' };
    return null;
  }
  if (uri.scheme !== 'file') return null;
  const file = review.byNew.get(relative(review.repo, uri.fsPath));
  if (!file || document.getText() !== (await headText(file.newPath))) return null;
  return { file, side: 'new' };
}

async function provideCommentingRanges(document) {
  const target = await commentTarget(document);
  if (!target) return [];
  const lines = target.side === 'new' ? target.file.newLines : target.file.oldLines;
  return lineRuns(lines.keys()).map(([first, last]) => new vscode.Range(first - 1, 0, last - 1, 0));
}

function showDraft(thread, draft) {
  thread.comments = [
    {
      body: new vscode.MarkdownString(draft.note),
      mode: vscode.CommentMode.Preview,
      author: { name: 'Draft' },
      contextValue: 'draft',
      draftId: draft.id,
      note: draft.note,
      thread,
    },
  ];
  thread.label = `Draft on ${review.host.ref}`;
  thread.canReply = false;
  threads.add(thread);
}

async function addToReview({ thread, text }) {
  threads.add(thread);
  const { host } = review;
  const target = await commentTarget(await vscode.workspace.openTextDocument(thread.uri));
  const line = thread.range ? thread.range.end.line + 1 : 0;
  if (!target || !linePosition(target.file, target.side, line)) {
    vscode.window.showErrorMessage(`${host.name} takes comments only on lines its diff shows, and line ${line} is not one of them.`);
    return;
  }
  try {
    showDraft(thread, await host.addDraft(target.file, target.side, line, text));
  } catch (error) {
    // Keep the text in the thread, so a refused comment is not lost.
    thread.comments = [
      ...thread.comments,
      { body: text, mode: vscode.CommentMode.Preview, author: { name: `Not saved to ${host.name}` } },
    ];
    vscode.window.showErrorMessage(`${host.name} did not save the comment: ${error.message}`);
  }
}

async function deleteDraft(comment) {
  try {
    await review.host.deleteDraft(comment.draftId);
    comment.thread.dispose();
    threads.delete(comment.thread);
  } catch (error) {
    vscode.window.showErrorMessage(`${review.host.name} did not delete the draft: ${error.message}`);
  }
}

// Swaps the draft in its thread for a copy in the given mode, which is how VS
// Code learns that a comment changed.
function setDraftMode(comment, mode, body) {
  comment.thread.comments = comment.thread.comments.map((shown) =>
    shown.draftId === comment.draftId
      ? { ...shown, mode, body, contextValue: mode === vscode.CommentMode.Editing ? 'editingDraft' : 'draft' }
      : shown,
  );
}

function editDraft(comment) {
  setDraftMode(comment, vscode.CommentMode.Editing, comment.note);
}

// VS Code puts the edited text in the comment's body before calling Save.
async function saveDraft(comment) {
  const note = typeof comment.body === 'string' ? comment.body : comment.body.value;
  try {
    await review.host.updateDraft(comment.draftId, note);
    showDraft(comment.thread, { id: comment.draftId, note });
  } catch (error) {
    // Stays in edit mode with the new text, so a refused edit is not lost.
    setDraftMode(comment, vscode.CommentMode.Editing, note);
    vscode.window.showErrorMessage(`${review.host.name} did not save the edit: ${error.message}`);
  }
}

function cancelDraftEdit(comment) {
  setDraftMode(comment, vscode.CommentMode.Preview, new vscode.MarkdownString(comment.note));
}

// Shows the drafts already on the merge request, so reopening a review keeps them.
async function loadDrafts() {
  const drafts = await review.host.listDrafts();
  let elsewhere = 0;
  for (const draft of drafts) {
    const onNew = draft.side === 'new';
    const file = onNew ? review.byNew.get(draft.newPath) : review.byOld.get(draft.oldPath);
    if (draft.line == null || draft.headSha !== review.head || !file) {
      elsewhere += 1;
      continue;
    }
    const line = draft.line - 1;
    const uri = onNew ? await rightUri(file) : leftUri(file);
    showDraft(controller.createCommentThread(uri, new vscode.Range(line, 0, line, 0), []), draft);
  }
  if (elsewhere > 0) {
    vscode.window.showInformationMessage(
      `${elsewhere} of your draft comments on ${review.host.ref} are not on this diff's lines. Submitting the review publishes them too.`,
    );
  }
}

async function submitReview() {
  if (!review?.host) return;
  const { host } = review;
  try {
    const drafts = await host.listDrafts();
    if (drafts.length === 0) {
      vscode.window.showInformationMessage(`You have no draft comments on ${host.ref}.`);
      return;
    }
    const count = drafts.length === 1 ? '1 draft comment' : `${drafts.length} draft comments`;
    const choice = await vscode.window.showWarningMessage(
      `Publish ${count} to ${host.ref}?`,
      { modal: true, detail: `This includes any drafts you started in ${host.name}.` },
      'Publish',
    );
    if (choice !== 'Publish') return;
    await host.publish();
    for (const thread of threads) {
      if (!thread.comments.some((comment) => comment.contextValue === 'draft')) continue;
      thread.label = `Published on ${host.ref}`;
      thread.comments = thread.comments.map((comment) => ({ ...comment, contextValue: 'published', author: { name: 'Published' } }));
    }
    const open = await vscode.window.showInformationMessage(`Published ${count} to ${host.ref}.`, `Open in ${host.name}`);
    if (open) vscode.env.openExternal(vscode.Uri.parse(host.url));
  } catch (error) {
    vscode.window.showErrorMessage(`${host.name} did not publish the review: ${error.message}`);
  }
}

function showGuide() {
  if (!review) {
    vscode.window.showInformationMessage('Open a review first, with "Code Review: Open Review…".');
    return;
  }
  if (panel) {
    panel.reveal();
    return;
  }
  panel = vscode.window.createWebviewPanel(
    'codeReview.guide',
    review.host ? `Overview · ${review.host.ref}` : 'Overview',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  panel.webview.html = readFileSync(review.manifest.html, 'utf8');
  panel.webview.onDidReceiveMessage((message) => openDiff(message.openDiff, message.line));
  panel.onDidDispose(() => {
    panel = undefined;
  });
}

// The report takes no comments. Its only script is the button on each finding,
// which opens that finding's diff at its line, where the user comments.
function showReport() {
  if (!review?.manifest.report) {
    vscode.window.showInformationMessage('This review has no findings report yet.');
    return;
  }
  if (reportPanel) {
    reportPanel.reveal();
    return;
  }
  reportPanel = vscode.window.createWebviewPanel(
    'codeReview.report',
    review.host ? `Findings · ${review.host.ref}` : 'Findings',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  reportPanel.webview.html = readFileSync(review.manifest.report, 'utf8');
  reportPanel.webview.onDidReceiveMessage((message) => openDiff(message.openDiff, message.line));
  reportPanel.onDidDispose(() => {
    reportPanel = undefined;
  });
}

function showReviewTabs() {
  showGuide();
  if (!review?.manifest.report) return;
  showReport();
  // The overview is read first, so it stays in front.
  panel?.reveal();
}

// Drafts live on the merge request, so closing drops only their threads here.
async function closeReview() {
  for (const thread of threads) thread.dispose();
  threads.clear();
  panel?.dispose();
  reportPanel?.dispose();
  indexWatcher?.dispose();
  indexWatcher = undefined;
  review = undefined;
  await vscode.commands.executeCommand('setContext', 'codeReview.isOpen', false);
  await vscode.commands.executeCommand('setContext', 'codeReview.hasMergeRequest', false);
  await vscode.commands.executeCommand('setContext', 'codeReview.hasReport', false);
  tree.refresh();
  statusItem.hide();
}

// Keeps the open review, and its draft comments, when the report is for it.
async function openReport(manifestPath) {
  if (review?.manifestPath !== manifestPath) {
    await openReview(manifestPath);
  } else {
    review.manifest.report = JSON.parse(readFileSync(manifestPath, 'utf8')).report;
    reportPanel?.dispose();
    await vscode.commands.executeCommand('setContext', 'codeReview.hasReport', Boolean(review.manifest.report));
  }
  showReport();
}

// A line, from a finding, is a line of the file after the change, so it
// selects that line on the right side, ready for a comment.
async function openDiff(key, line) {
  const file = fileFor(key);
  const versions = `${review.base.slice(0, 8)} ↔ ${review.head ? review.head.slice(0, 8) : 'working tree'}`;
  const at = Number.isInteger(line) && line > 0 && file.newPath ? new vscode.Range(line - 1, 0, line - 1, 0) : undefined;
  try {
    await vscode.commands.executeCommand('vscode.diff', leftUri(file), await rightUri(file), `${key} (${versions})`, {
      viewColumn: vscode.ViewColumn.Two,
      preview: true,
      ...(at && { selection: at }),
    });
  } catch (error) {
    vscode.window.showErrorMessage(`Could not open the diff of ${key}: ${error.message}`);
  }
}

// The skill saves each review under ~/Desktop/agent-plans/<repo>/reviews/, so
// start the dialog in the closest of those folders that exists.
async function reviewsFolder() {
  const plans = join(homedir(), 'Desktop', 'agent-plans');
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const root = folder ? (await run('git', ['rev-parse', '--show-toplevel'], folder).catch(() => '')).trim() : '';
  const candidates = root ? [join(plans, basename(root), 'reviews'), join(plans, basename(root)), plans] : [plans];
  const found = candidates.find((path) => existsSync(path));
  return found ? vscode.Uri.file(found) : undefined;
}

async function pickReview(manifestPath) {
  if (typeof manifestPath === 'string') return openReviewOrSay(manifestPath);
  const picked = await vscode.window.showOpenDialog({
    defaultUri: await reviewsFolder(),
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Open Review',
    title: 'Choose a review folder',
  });
  if (picked) await openReviewOrSay(join(picked[0].fsPath, 'overview.review.json'));
}

async function openReviewOrSay(manifestPath) {
  try {
    await openReview(manifestPath);
  } catch (error) {
    vscode.window.showErrorMessage(`Could not open the review: ${error.message}`);
  }
}

async function showReportOrSay(manifestPath) {
  if (typeof manifestPath !== 'string') return showReport();
  try {
    await openReport(manifestPath);
  } catch (error) {
    vscode.window.showErrorMessage(`Could not open the findings report: ${error.message}`);
  }
}

// Sections, then the files in each, in the order the guide reads them.
class GuideTree {
  constructor() {
    this.changed = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changed.event;
  }

  refresh() {
    this.changed.fire();
  }

  getChildren(section) {
    if (!review) return [];
    return section ? section.files : review.manifest.sections;
  }

  getTreeItem(element) {
    if ('files' in element) {
      const section = new vscode.TreeItem(element.title.replaceAll('`', ''), vscode.TreeItemCollapsibleState.Expanded);
      if (review.tracksStaging) {
        const reviewed = element.files.filter(({ file }) => isReviewed(file)).length;
        section.description = `${reviewed}/${element.files.length} reviewed`;
      }
      return section;
    }
    const item = new vscode.TreeItem(vscode.Uri.file(join(review.repo, element.file)));
    item.description = dirname(element.file);
    item.tooltip = element.summary.replaceAll('`', '') || element.file;
    item.command = { command: 'codeReview.openDiff', title: 'Open Diff', arguments: [element.file] };
    if (review.tracksStaging) {
      item.iconPath = isReviewed(element.file)
        ? new vscode.ThemeIcon('pass-filled', new vscode.ThemeColor('testing.iconPassed'))
        : new vscode.ThemeIcon('circle-large-outline');
      if (review.staging.get(element.file) === 'partly') item.description += ' · partly staged';
    }
    return item;
  }
}

function activate(context) {
  controller = vscode.comments.createCommentController('code-review', 'Code review');
  controller.commentingRangeProvider = { provideCommentingRanges };
  controller.options = {
    prompt: 'Comment on the merge request',
    placeHolder: 'Saved as a draft until you submit the review',
  };
  tree = new GuideTree();
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  statusItem.command = 'codeReview.showTabs';
  statusItem.tooltip = 'Show the review and its findings report';

  context.subscriptions.push(
    controller,
    statusItem,
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, { provideTextDocumentContent }),
    vscode.window.registerTreeDataProvider('codeReview.guide', tree),
    // An edit to a staged file leaves the index alone, so saves refresh the ticks too.
    vscode.workspace.onDidSaveTextDocument(() => refreshStaging().catch(sayStagingFailed)),
    vscode.window.registerUriHandler({
      handleUri: (uri) => {
        // ensure-installed.mjs asks for a restart after installing a new version,
        // so the new code runs without a trip to the command palette.
        if (uri.path === '/restart') return vscode.commands.executeCommand('workbench.action.restartExtensionHost');
        const manifestPath = new URLSearchParams(uri.query).get('manifest');
        return uri.path === '/report' ? showReportOrSay(manifestPath) : openReviewOrSay(manifestPath);
      },
    }),
    vscode.commands.registerCommand('codeReview.open', pickReview),
    vscode.commands.registerCommand('codeReview.showGuide', showGuide),
    vscode.commands.registerCommand('codeReview.showReport', showReportOrSay),
    vscode.commands.registerCommand('codeReview.showTabs', showReviewTabs),
    vscode.commands.registerCommand('codeReview.close', closeReview),
    vscode.commands.registerCommand('codeReview.openDiff', openDiff),
    vscode.commands.registerCommand('codeReview.addToReview', addToReview),
    vscode.commands.registerCommand('codeReview.deleteDraft', deleteDraft),
    vscode.commands.registerCommand('codeReview.editDraft', editDraft),
    vscode.commands.registerCommand('codeReview.saveDraft', saveDraft),
    vscode.commands.registerCommand('codeReview.cancelDraftEdit', cancelDraftEdit),
    vscode.commands.registerCommand('codeReview.submitReview', submitReview),
  );
  // VS Code calls these itself, so the integration test reaches them through the exports.
  return { provideCommentingRanges, tree };
}

module.exports = { activate };
