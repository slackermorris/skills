// Replace each <pre class="mermaid"> block in a review report or overview with the SVG
// pele draws for it, so the report is one static HTML file that renders
// anywhere, including in a VS Code webview, with no script or network.
//
//   bun render-report.mjs <report.src.html> --out <report.html> [--review <overview.review.json>] [--open]
//   bun render-report.mjs <overview-template.html> --body <overview.fragment.html> --out <overview.html> --guide <guide.json> --patch <review.diff> --repo <repo root> (--mr <iid> | --pr <number> | --base <sha>) [--open]
//
// With --body, that file's HTML replaces the template's <!-- BODY … --> comment.
//
// With --guide, the guided review replaces the <!-- GUIDE --> comment: each
// section's overview and diagram, then the files it names. The page is for the
// code-review-guide VS Code extension, which opens each file's diff, so the
// script also writes <overview>.review.json for the extension to open: the
// GitLab merge request or GitHub pull request whose diff takes comments, or the
// commit a working-tree review compares against.
//
// With --review, the report is added to that manifest, so the extension shows
// it beside the overview, and each finding's .src line that names a file in the
// review becomes a button that opens that file's diff at its line.
//
// With --open, the script opens the overview or the report in VS Code itself.
//
// pele comes from the crayond skill, so both skills draw with one pinned
// version. Exit 1 naming the diagram, line and column when pele cannot draw it,
// or naming the files when the guide and the patch disagree.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseDiff } from '../vscode/diff.js';

const crayondScripts = join(homedir(), '.claude/skills/crayond/scripts');
const { PeleError, render } = await import(
  createRequire(join(crayondScripts, 'package.json')).resolve('pele')
);

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    guide: { type: 'string' },
    patch: { type: 'string' },
    repo: { type: 'string' },
    mr: { type: 'string' },
    pr: { type: 'string' },
    base: { type: 'string' },
    review: { type: 'string' },
    body: { type: 'string' },
    open: { type: 'boolean' },
  },
});
const input = positionals[0];
const guideArgs = [args.guide, args.patch, args.repo];
const target = [args.mr, args.pr, args.base].filter(Boolean);
const isNumber = (value) => !value || /^\d+$/.test(value);
const guideComplete = guideArgs.every(Boolean) && target.length === 1 && isNumber(args.mr) && isNumber(args.pr);
const guideRequested = guideArgs.some(Boolean) || target.length > 0;
if (!input || !args.out || (guideRequested && !guideComplete) || (guideRequested && args.review)) {
  console.error(
    'usage: bun render-report.mjs <src.html> [--body <fragment.html>] --out <out.html> [--guide <guide.json> --patch <review.diff> --repo <repo root> (--mr <iid> | --pr <number> | --base <sha>) | --review <overview.review.json>] [--open]',
  );
  process.exit(2);
}

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const unescapeHtml = (text) =>
  text.replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]);
// Guide prose is plain text with `identifiers` in backticks.
const inlineCode = (text) => escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');

let count = 0;
let failed = false;
const draw = (source, label) => {
  count += 1;
  try {
    return `<figure class="diagram">${render(source.trim()).svg}</figure>`;
  } catch (error) {
    if (!(error instanceof PeleError)) throw error;
    failed = true;
    console.error(`${label}: pele ${error.code}${error.line ? ` at line ${error.line}, column ${error.column}` : ''}`);
    console.error(error.message);
    if (error.snippet) console.error(error.snippet);
    return '';
  }
};

// A finding's `<p class="src">path:line …</p>` becomes a button that opens the
// file's diff at that line in the extension, where the user leaves a comment.
// Only paths in the review's diff are linked, so "Also raised by" lines stay text.
const findingButton = `<style>
  .src-open { font: inherit; color: var(--blue); background: none; border: 0; padding: 0; cursor: pointer; text-align: left; }
  .src-open:hover, .src-open:focus-visible { text-decoration: underline; }
  .src-open::after { content: " · Open diff ›"; }
</style>
<script>
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  document.addEventListener('click', (event) => {
    const button = event.target.closest('.src-open');
    if (button) vscode?.postMessage({ openDiff: button.dataset.file, line: Number(button.dataset.line) || null });
  });
</script>
</body>`;
function linkFindings(page, files) {
  let linked = 0;
  const out = page.replace(/<p class="src">([^<\s:]+)(?::(\d+))?([^<]*)<\/p>/g, (match, file, line, rest) => {
    if (!files.has(file)) return match;
    linked += 1;
    const label = escapeHtml(line ? `${file}:${line}` : file);
    return `<p class="src"><button type="button" class="src-open" data-file="${escapeHtml(file)}"${line ? ` data-line="${line}"` : ''}>${label}</button>${rest}</p>`;
  });
  return linked > 0 ? out.replace('</body>', () => findingButton) : out;
}

let source = readFileSync(input, 'utf8');
if (args.body) {
  const placeholder = /<!-- BODY[\s\S]*?-->/;
  if (!placeholder.test(source)) {
    console.error(`${input} has no <!-- BODY --> comment for --body to replace`);
    process.exit(1);
  }
  const body = readFileSync(args.body, 'utf8');
  source = source.replace(placeholder, () => body);
}

let html = source.replace(/<pre class="mermaid"([^>]*)>([\s\S]*?)<\/pre>/g, (_, attrs, body) =>
  draw(unescapeHtml(body), /data-title="([^"]*)"/.exec(attrs)?.[1] ?? `diagram ${count + 1}`),
);

let manifestPath;
let manifest;
if (args.guide) {
  const guide = JSON.parse(readFileSync(args.guide, 'utf8'));
  const inPatch = [...parseDiff(readFileSync(args.patch, 'utf8')).keys()];

  const named = guide.sections.flatMap((section) => section.diffs.map((diff) => diff.file));
  const missing = named.filter((name) => !inPatch.includes(name));
  if (missing.length > 0) {
    console.error(`guide names files the patch lacks:\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
  const sections = guide.sections.map((section) => ({ ...section, files: section.diffs }));
  const unplaced = inPatch.filter((name) => !named.includes(name));
  if (unplaced.length > 0) {
    sections.push({ title: 'Not placed in a section', overview: '', files: unplaced.map((file) => ({ file, summary: '' })) });
  }

  const fileEntry = ({ file, summary }) => {
    const slash = file.lastIndexOf('/') + 1;
    return `<li><button type="button" class="guide-file" data-file="${escapeHtml(file)}">
<span class="guide-file-path"><span class="guide-file-dir">${escapeHtml(file.slice(0, slash))}</span><strong>${escapeHtml(file.slice(slash))}</strong></span>
${summary ? `<span class="guide-file-summary">${inlineCode(summary)}</span>` : ''}
<span class="guide-file-open" aria-hidden="true">Open diff ›</span>
</button></li>`;
  };
  const body = sections.map((section, index) => `<section class="guide-section">
<h2><span class="guide-step">${index + 1}</span>${inlineCode(section.title)}</h2>
${section.overview ? `<p>${inlineCode(section.overview)}</p>` : ''}
${section.diagram ? draw(section.diagram, `section ${index + 1} diagram`) : ''}
<div class="guide-files">
<p class="guide-files-label">${section.files.length === 1 ? '1 file' : `${section.files.length} files`} in this part · open one to see its diff</p>
<ul>${section.files.map(fileEntry).join('')}</ul>
</div>
</section>`);
  html = html.replace('<!-- GUIDE -->', `<h1>${inlineCode(guide.title)}</h1>
<p class="lede">${inlineCode(guide.intent)}</p>
${body.join('\n')}`);

  manifestPath = resolve(args.out).replace(/\.html$/, '') + '.review.json';
  manifest = {
    repo: resolve(args.repo),
    html: resolve(args.out),
    mr: args.mr ? Number(args.mr) : null,
    pr: args.pr ? Number(args.pr) : null,
    base: args.base ?? null,
    sections: sections.map(({ title, files }) => ({ title, files })),
  };
}
if (args.review) {
  manifestPath = resolve(args.review);
  manifest = { ...JSON.parse(readFileSync(manifestPath, 'utf8')), report: resolve(args.out) };
  html = linkFindings(html, new Set(manifest.sections.flatMap((section) => section.files.map(({ file }) => file))));
}
if (failed) process.exit(1);

writeFileSync(resolve(args.out), html);
if (manifest) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`ok: ${count} diagram(s)${args.guide ? ', guided review' : ''} -> ${resolve(args.out)}`);
if (manifestPath) {
  const page = args.review ? 'report' : 'open';
  const url = `vscode://jack-morris.code-review-guide/${page}?manifest=${encodeURIComponent(manifestPath)}`;
  if (args.open) {
    execFileSync('open', [url]);
    console.log(`opened in VS Code: ${url}`);
  } else {
    console.log(`open in VS Code: open '${url}'`);
  }
}
