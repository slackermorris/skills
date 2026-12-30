// Stands in for `glab api` in the integration test: answers the merge request
// and draft note endpoints the extension calls from a JSON state file, and
// records each call.

import { readFileSync, writeFileSync } from 'node:fs';

const [command, , method, endpoint, ...rest] = process.argv.slice(2);
const statePath = process.env.FAKE_GLAB_STATE;
const state = JSON.parse(readFileSync(statePath, 'utf8'));
const body = rest.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null;
state.calls.push({ command, method, endpoint, args: rest, body });

const fail = (message) => {
  writeFileSync(statePath, JSON.stringify(state));
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const reply = (value) => {
  writeFileSync(statePath, JSON.stringify(state));
  if (value !== undefined) process.stdout.write(JSON.stringify(value));
};

const route = /^projects\/:id\/merge_requests\/(\d+)(.*)$/.exec(endpoint ?? '');
if (command !== 'api' || !route) fail(`fake glab: unexpected call ${process.argv.slice(2).join(' ')}`);
const [, iid, path] = route;

if (method === 'GET' && path === '') {
  state.mrs[iid] ? reply(state.mrs[iid]) : fail('glab: 404 Not Found');
} else if (method === 'GET' && path === '/draft_notes?per_page=100') {
  reply(state.drafts);
} else if (method === 'POST' && path === '/draft_notes') {
  if (body.note.includes('REFUSE')) fail('glab: 400 Bad Request {"message":"position is invalid"}');
  const draft = { id: state.nextId++, note: body.note, position: body.position };
  state.drafts.push(draft);
  reply(draft);
} else if (method === 'DELETE' && /^\/draft_notes\/\d+$/.test(path)) {
  state.drafts = state.drafts.filter((draft) => draft.id !== Number(path.split('/').at(-1)));
  reply();
} else if (method === 'PUT' && /^\/draft_notes\/\d+$/.test(path)) {
  if (body.note.includes('REFUSE')) fail('glab: 400 Bad Request {"message":"note is invalid"}');
  const draft = state.drafts.find((d) => d.id === Number(path.split('/').at(-1)));
  draft.note = body.note;
  reply(draft);
} else if (method === 'POST' && path === '/draft_notes/bulk_publish') {
  state.published.push(...state.drafts);
  state.drafts = [];
  reply();
} else {
  fail(`fake glab: no route for ${method} ${endpoint}`);
}
