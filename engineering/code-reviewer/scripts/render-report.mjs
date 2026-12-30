// Replace each <pre class="mermaid"> block in a review report or overview with the SVG
// pele draws for it, so the report is one static HTML file that renders
// anywhere, including inside Plannotator, with no script or network.
//
//   bun render-report.mjs <report.src.html> --out <report.html>
//   bun render-report.mjs <overview.src.html> --out <overview.html> --guide <guide.json> --patch <review.diff>
//
// With --guide, the guided review replaces the <!-- GUIDE --> comment: each
// section's overview followed by the unified diff of every file it names,
// drawn at build time by @pierre/diffs, the renderer Plannotator uses.
//
// pele comes from the crayond skill, so both skills draw with one pinned
// version. Exit 1 naming the diagram, line and column when pele cannot draw it,
// or naming the files when the guide and the patch disagree.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { preloadPatchFile } from '@pierre/diffs/ssr';

const crayondScripts = join(homedir(), '.claude/skills/crayond/scripts');
const { PeleError, render } = await import(
  createRequire(join(crayondScripts, 'package.json')).resolve('pele')
);

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, guide: { type: 'string' }, patch: { type: 'string' } },
});
const input = positionals[0];
const guideArgs = [args.guide, args.patch];
if (!input || !args.out || (guideArgs.some(Boolean) && !guideArgs.every(Boolean))) {
  console.error('usage: bun render-report.mjs <src.html> --out <out.html> [--guide <guide.json> --patch <review.diff>]');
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
let html = readFileSync(input, 'utf8').replace(
  /<pre class="mermaid"([^>]*)>([\s\S]*?)<\/pre>/g,
  (_, attrs, body) => {
    count += 1;
    const label = /data-title="([^"]*)"/.exec(attrs)?.[1] ?? `diagram ${count}`;
    try {
      return `<figure class="diagram">${render(unescapeHtml(body).trim()).svg}</figure>`;
    } catch (error) {
      if (!(error instanceof PeleError)) throw error;
      failed = true;
      console.error(`${label}: pele ${error.code}${error.line ? ` at line ${error.line}, column ${error.column}` : ''}`);
      console.error(error.message);
      if (error.snippet) console.error(error.snippet);
      return '';
    }
  },
);
if (failed) process.exit(1);

if (args.guide) {
  const guide = JSON.parse(readFileSync(args.guide, 'utf8'));
  const files = await preloadPatchFile({
    patch: readFileSync(args.patch, 'utf8'),
    options: { diffStyle: 'unified' },
  });
  const byName = new Map(files.map((file) => [file.fileDiff.name, file]));

  const named = guide.sections.flatMap((section) => section.diffs.map((diff) => diff.file));
  const missing = named.filter((name) => !byName.has(name));
  if (missing.length > 0) {
    console.error(`guide names files the patch lacks:\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
  const unplaced = [...byName.keys()].filter((name) => !named.includes(name));

  const fileDiff = (name, summary) => {
    const { prerenderedHTML } = byName.get(name);
    return `<article class="guide-file">
${summary ? `<p class="guide-summary">${inlineCode(summary)}</p>` : ''}
<diffs-container><template shadowrootmode="open">${prerenderedHTML}</template></diffs-container>
</article>`;
  };

  const sections = guide.sections.map((section, index) => `<section class="guide-section" id="guide-${index + 1}">
<h2>${index + 1}. ${inlineCode(section.title)}</h2>
<p class="guide-overview">${inlineCode(section.overview)}</p>
${section.diffs.map((diff) => fileDiff(diff.file, diff.summary)).join('\n')}
</section>`);
  if (unplaced.length > 0) {
    sections.push(`<section class="guide-section" id="guide-unplaced">
<h2>Not placed in a section</h2>
${unplaced.map((name) => fileDiff(name, '')).join('\n')}
</section>`);
  }

  const contents = guide.sections
    .map((section, index) => `<li><a href="#guide-${index + 1}">${inlineCode(section.title)}</a></li>`)
    .join('');
  html = html.replace('<!-- GUIDE -->', `<nav class="guide-contents"><ol>${contents}</ol></nav>
<div class="guide-body">
<h1>${inlineCode(guide.title)}</h1>
<p class="lede">${inlineCode(guide.intent)}</p>
${sections.join('\n')}
</div>`);
}

writeFileSync(resolve(args.out), html);
console.log(`ok: ${count} diagram(s)${args.guide ? ', guided review' : ''} -> ${resolve(args.out)}`);
