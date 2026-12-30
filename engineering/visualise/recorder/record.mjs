// Runs something in a real program and records what happened.
//
//   node record.mjs <plan.mjs> [page.html]
//
// Prints the recording. Given a page, it also puts the recording in that page's
// <script type="application/json" id="recording"> element, in place of the last one.
import { randomBytes } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { eventsOf } from './events.mjs';
import { NodeLooks } from './looks-node.mjs';
import { PythonLooks } from './looks-python.mjs';
import { readSpans } from './otlp.mjs';
import { Relay, troubles } from './relay.mjs';

const pythonPort = Number(process.env.VISUALISE_PYTHON_PORT ?? 8234);
const telemetryPort = Number(process.env.VISUALISE_TELEMETRY_PORT ?? 4318);
const patience = 10_000;
const mostLooks = 20_000;
const mostPrinted = 60;
const notReached = 'could not connect';
const slot = /(<script type="application\/json" id="recording">)[\s\S]*?(<\/script>)/;

const python = new PythonLooks();
const relays = new Map();
let spans = [];

const telemetry = createServer(async (request, response) => {
  const type = request.headers['content-type'] ?? '';
  try {
    const sent = Buffer.concat(await Array.fromAsync(request));
    if (request.url.endsWith('/v1/traces')) {
      const body = request.headers['content-encoding'] === 'gzip' ? gunzipSync(sent) : sent;
      spans.push(...readSpans(body, type));
    }
    response.writeHead(200, { 'content-type': type }).end(type.includes('json') ? '{}' : '');
  } catch (error) {
    console.error(`Could not read telemetry: ${error.message}`);
    response.writeHead(400).end();
  }
});

// ---- The code a plan points at

function readFiles(files = {}) {
  return Object.fromEntries(
    Object.entries(files).map(([name, path]) => [
      name,
      { path: realpathSync(path), text: readFileSync(path, 'utf8') },
    ]),
  );
}

function findCode(files, { file, find }) {
  if (!files[file]) throw new Error(`"${file}" is not in the plan's files`);
  const { text } = files[file];
  const at = text.indexOf(find);
  if (at === -1) throw new Error(`${file} does not contain "${find}"`);
  if (text.includes(find, at + 1)) {
    throw new Error(`"${find}" is in ${file} more than once. Copy more of the lines around it`);
  }
  const from = text.lastIndexOf('\n', at) + 1;
  const lines = text.slice(from).split('\n').slice(0, find.split('\n').length);
  return { file, line: text.slice(0, from).split('\n').length, text: lines.join('\n').trim() };
}

/** The line of the user's own code that an error came from, read from its stack trace. */
function findError(files, stack) {
  const found = Object.entries(files).flatMap(([file, { path }]) => {
    const parts = stack.split(path).slice(1);
    return parts.flatMap((after, index) => {
      const line = Number(/^"?(?:, line |:)(\d+)/.exec(after)?.[1]);
      const at = stack.length - parts.slice(index).join(path).length;
      return line ? [{ file, line, at }] : [];
    });
  });
  // Python puts the innermost call last. Most others put it first.
  found.sort((a, b) => a.at - b.at);
  const { file, line } = (stack.startsWith('Traceback') ? found.at(-1) : found[0]) ?? {};
  return file && { file, line, text: (files[file].text.split('\n')[line - 1] ?? '').trim() };
}

// ---- Running the plan

async function record(plan) {
  const files = readFiles(plan.files);
  for (const [name, { target, listen }] of Object.entries(plan.connections ?? {})) {
    const relay = new Relay(target);
    await relay.listen(listen);
    relays.set(name, relay);
  }
  // Follows the clock of this computer, as spans do, but tells apart things within one millisecond.
  const offset = Date.now() - performance.now();
  const current = { now: () => offset + performance.now() };
  const looking = await beginLooks(plan, files, current);
  const runs = [];
  try {
    for (const value of plan.vary?.values ?? [undefined]) {
      const start = current.now();
      const recorded = () => spans.filter((span) => span.start >= start - 5);
      Object.assign(current, { observations: [], wasTroubled: false });
      await plan.run(toolsFor(files, current, recorded), value);
      checkReached(current);
      // Work can carry on after the last reply, and programs send telemetry in batches.
      await wait(500);
      for (const relay of relays.values()) await relay.end();
      runs.push({ value, observations: current.observations, spans: recorded() });
    }
  } finally {
    await looking.end();
  }
  const { neverPassed, unreadable } = looking.check();
  return {
    recordedAt: new Date().toISOString(),
    vary: plan.vary?.name,
    neverPassed,
    unreadable,
    runs: runs.map((run) => ({
      value: run.value,
      events: eventsOf(run, plan.prepare).map(({ stack, order: _order, ...event }) => ({
        ...event,
        code: event.code ?? (stack && findError(files, stack)),
      })),
    })),
  };
}

/** Starts reading values at the lines the plan names, in every program it can reach. */
async function beginLooks(plan, files, current) {
  const looks = Object.entries(plan.looks ?? {}).map(([name, { file, find, values = {} }]) => {
    const code = findCode(files, { file, find });
    return { name, file, find, values, code, line: code.line, ...files[file] };
  });
  const [inPython, inNode] = [true, false].map((wanted) =>
    looks.filter(({ path }) => path.endsWith('.py') === wanted),
  );
  const codeFor = new Map(looks.map(({ name, code }) => [name, code]));
  const passes = new Map(looks.map(({ name }) => [name, 0]));
  const placed = new Set();
  const attached = new Set();
  const failures = new Set();
  const unreadable = new Set();
  let total = 0;
  const reportFor = (language) => ({
    attached: () => attached.add(language),
    placed: (name) => placed.add(name),
    failed: (reason) => failures.add(reason),
    saw: ({ name, data, unread }) => {
      total += 1;
      if (total > mostLooks) return;
      passes.set(name, passes.get(name) + 1);
      for (const [key, reason] of Object.entries(unread)) {
        unreadable.add(`"${name}" could not read ${key}: ${reason}`);
      }
      const code = codeFor.get(name);
      current.observations?.push({ kind: 'saw', at: current.now(), name, data, code });
    },
  });
  const addresses = inNode.length ? [plan.attach ?? []].flat() : [];
  const nodes = addresses.map((address) => new NodeLooks(address, inNode, reportFor('node')));
  await Promise.all([
    ...nodes.map((node) => node.begin()),
    inPython.length && python.begin(inPython, reportFor('python')),
  ]);
  return {
    end: async () => {
      for (const node of nodes) node.end();
      await python.end();
    },
    // A look that could not work must not be mistaken for code that never ran.
    check: () => {
      if (inPython.length && !attached.has('python')) {
        throw new Error(
          'no Python program connected. Was it started with the PYTHONPATH from the skill?',
        );
      }
      if (inNode.length && !attached.has('node')) {
        throw new Error(
          'no program could be attached to. Is `attach` set, and is its debugger on?',
        );
      }
      const missing = looks.filter(({ name }) => !placed.has(name));
      if (missing.length) {
        const names = missing.map(({ name, file }) => `"${name}" (${file})`).join(', ');
        throw new Error(
          [...failures].join('. ') || `the program never loaded the code for ${names}`,
        );
      }
      if (total > mostLooks) {
        throw new Error(
          `the looks were passed ${total} times. Look at a line that runs less often`,
        );
      }
      return {
        neverPassed: [...passes].filter(([, count]) => !count).map(([name]) => name),
        unreadable: [...unreadable],
      };
    },
  };
}

/** An app that is not running would otherwise look like one that refuses everything. */
function checkReached({ observations, wasTroubled }) {
  const replies = observations.filter(({ kind }) => kind === 'answered');
  if (wasTroubled || !replies.length) return;
  if (replies.every(({ error }) => error === notReached)) {
    throw new Error('no request could connect. Is the app running?');
  }
}

/** What a plan's `run` can use. Everything it does or sees becomes part of the recording. */
function toolsFor(files, current, recorded) {
  const { observations } = current;
  const observe = (event) => observations.push({ at: current.now(), ...event });
  const url = (name) => {
    const relay = relays.get(name);
    if (!relay) throw new Error(`There is no connection called "${name}"`);
    return `http://127.0.0.1:${relay.port}`;
  };
  return {
    wait,
    url,
    // Copied, because the object may be the program's own and keep changing after this.
    note: (name, data, code) =>
      observe({
        kind: 'note',
        name,
        data: structuredClone(data),
        code: code && findCode(files, code),
      }),
    until: async (isDone) => {
      for (const from = Date.now(); Date.now() - from < patience; await wait(50)) {
        const seen = observations.filter(({ kind }) => kind === 'saw');
        if (await isDone(seen, recorded())) return true;
      }
      return false;
    },
    trouble: async (name, kind) => {
      url(name);
      if (kind && !troubles.includes(kind)) {
        throw new Error(`"${kind}" is not a trouble. Use one of: ${troubles.join(', ')}`);
      }
      await relays.get(name).end();
      if (!kind) return;
      current.wasTroubled = true;
      await relays.get(name).begin(kind);
    },
    http: async (address, { as, json, headers, ...options } = {}) => {
      const traceId = randomBytes(16).toString('hex');
      const isJson = json !== undefined;
      observe({ kind: 'sent', as, traceId });
      let reply;
      try {
        const response = await fetch(address, {
          signal: AbortSignal.timeout(patience),
          ...(isJson && { method: 'POST', body: JSON.stringify(json) }),
          ...options,
          headers: {
            ...(isJson && { 'content-type': 'application/json' }),
            // A kept connection that the program has just closed would look like a lost request.
            connection: 'close',
            traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01`,
            ...headers,
          },
        });
        const text = await response.text();
        const type = response.headers.get('content-type') ?? '';
        reply = { status: response.status, body: type.includes('json') ? JSON.parse(text) : text };
      } catch (error) {
        reply = { error: describeFailure(error) };
      }
      observe({ kind: 'answered', as, traceId, ...reply });
      return { traceId, ...reply };
    },
  };
}

function describeFailure(error) {
  const code = error.cause?.code ?? error.code;
  if (error.name === 'TimeoutError') return `no reply after ${patience / 1000} seconds`;
  if (code === 'ECONNREFUSED') return notReached;
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') return 'lost the connection';
  return error.message;
}

// ---- What comes out

function describe({ runs, vary, neverPassed, unreadable }) {
  const lines = [];
  for (const { value, events } of runs) {
    if (vary) lines.push(`${vary}: ${value}`);
    for (const { at, kind, name, as, span, data, status, body, error } of events.slice(
      0,
      mostPrinted,
    )) {
      const details = JSON.stringify(data ?? { ...span?.attributes, status, body, error });
      const title = `${kind} ${span?.name ?? name ?? as ?? ''}`;
      lines.push(`${at.toFixed(1).padStart(9)} ms  ${title} ${details.slice(0, 160)}`);
    }
    if (events.length > mostPrinted)
      lines.push(`           and ${events.length - mostPrinted} more`);
  }
  for (const name of neverPassed) {
    lines.push(`NEVER PASSED  "${name}", or another copy of that file is the one running`);
  }
  for (const reason of unreadable) lines.push(`COULD NOT READ  ${reason}`);
  return lines.join('\n');
}

function putInPage(page, recording) {
  const html = readFileSync(page, 'utf8');
  if (!slot.test(html)) {
    throw new Error(`${page} has no <script type="application/json" id="recording"> element`);
  }
  // Safe inside a script element, whatever the program's own data contains.
  const data = JSON.stringify(recording).replaceAll('<', '\\u003c');
  writeFileSync(
    page,
    html.replace(slot, (_all, open, close) => open + data + close),
  );
}

async function listen(server, port) {
  await new Promise((done, fail) => {
    server.once('error', ({ code, message }) =>
      fail(new Error(code === 'EADDRINUSE' ? `port ${port} is in use` : message)),
    );
    server.listen(port, '127.0.0.1', done);
  });
}

const [planFile, page] = process.argv.slice(2);
try {
  if (!planFile) throw new Error('give the plan to run: node record.mjs <plan.mjs> [page.html]');
  const { default: plan } = await import(pathToFileURL(resolve(planFile)));
  await Promise.all([listen(telemetry, telemetryPort), listen(python.server, pythonPort)]);
  const recording = await record(plan);
  console.log(describe(recording));
  if (page) putInPage(page, recording);
  process.exit(0);
} catch (error) {
  console.error(
    `Nothing was recorded: ${error.stack?.includes(planFile) ? error.stack : describeFailure(error)}`,
  );
  process.exit(1);
}
