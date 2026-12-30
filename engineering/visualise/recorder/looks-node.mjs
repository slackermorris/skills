import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const binding = '__visualise';

/**
 * Reads values from running JavaScript, through the debugger built into Node and workerd.
 * Each look is a breakpoint whose condition reports the values and is then false, so it never stops.
 */
export class NodeLooks {
  #address;
  #looks;
  #report;
  #targets = new Map();
  #polling;

  constructor(address, looks, report) {
    const { hostname } = new URL(address);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
      throw new Error(`${address} is not on this computer`);
    }
    this.#address = address;
    this.#looks = looks;
    this.#report = report;
  }

  /** Keeps checking, because the program may be started, or start others, during the run. */
  async begin() {
    await this.#attach();
    this.#polling = setInterval(() => this.#attach(), 100);
  }

  async #attach() {
    let targets;
    try {
      targets = await (await fetch(new URL('/json', this.#address))).json();
    } catch {
      return;
    }
    await Promise.all(
      targets
        .filter(({ id }) => !this.#targets.has(id))
        .map(async ({ id, webSocketDebuggerUrl }) => {
          const target = new Target(webSocketDebuggerUrl, this.#looks, this.#report);
          this.#targets.set(id, target);
          try {
            await target.begin();
            this.#report.attached();
          } catch (error) {
            this.#report.failed(`could not attach to ${webSocketDebuggerUrl}: ${error.message}`);
          }
        }),
    );
  }

  end() {
    clearInterval(this.#polling);
    for (const target of this.#targets.values()) target.end();
  }
}

class Target {
  #socket;
  #looks;
  #report;
  #waiting = new Map();
  #placing = new Set();
  #lastId = 0;

  constructor(url, looks, report) {
    this.#socket = new WebSocket(url);
    this.#looks = looks;
    this.#report = report;
  }

  async begin() {
    await new Promise((done, fail) => {
      this.#socket.onopen = done;
      this.#socket.onerror = () => fail(new Error('the debugger refused the connection'));
    });
    this.#socket.onmessage = ({ data }) => this.#receive(JSON.parse(data));
    this.#socket.onclose = () => {
      for (const { fail } of this.#waiting.values()) fail(new Error('the program ended'));
    };
    await this.#send('Runtime.enable');
    await this.#send('Runtime.addBinding', { name: binding });
    // Without this, Node waits for the debugger to leave before it exits. Only Node has it.
    await this.#send('NodeRuntime.notifyWhenWaitingForDisconnect', { enabled: true }).catch(
      () => {},
    );
    await this.#send('Debugger.enable');
    await this.#placed();
    // Holds a script that loads later for the moment it takes to place looks in it.
    await this.#send('Debugger.setInstrumentationBreakpoint', {
      instrumentation: 'beforeScriptExecution',
    }).catch(() => {});
    await this.#send('Runtime.runIfWaitingForDebugger');
  }

  end() {
    this.#socket.close();
  }

  #send(method, params) {
    const id = ++this.#lastId;
    this.#socket.send(JSON.stringify({ id, method, params }));
    return new Promise((done, fail) => this.#waiting.set(id, { done, fail }));
  }

  #receive({ id, result, error, method, params }) {
    if (id) {
      const { done, fail } = this.#waiting.get(id);
      this.#waiting.delete(id);
      if (error) fail(new Error(error.message));
      else done(result);
    } else if (method === 'Runtime.bindingCalled' && params.name === binding) {
      this.#report.saw(JSON.parse(params.payload));
    } else if (method === 'Debugger.scriptParsed') {
      const placing = this.#placeIn(params)
        .catch((failure) => this.#report.failed(`${params.url}: ${failure.message}`))
        .finally(() => this.#placing.delete(placing));
      this.#placing.add(placing);
    } else if (method === 'Debugger.paused') {
      this.#placed()
        .then(() => this.#send('Debugger.resume'))
        .catch(() => {});
    } else if (method === 'NodeRuntime.waitingForDisconnect') {
      this.end();
    }
  }

  async #placed() {
    await Promise.all(this.#placing);
  }

  async #placeIn(script) {
    if (!script.url || script.url.startsWith('node:')) return;
    const path = pathOf(script.url);
    const map = await readMap(script, path);
    const looks = this.#looks.filter((look) => isSame(path, look.path) || map?.indexOf(look) >= 0);
    if (!looks.length) return;
    const { scriptSource } = await this.#send('Debugger.getScriptSource', {
      scriptId: script.scriptId,
    });
    for (const look of looks) {
      const place =
        (isSame(path, look.path) && findText(scriptSource, look.find)) ||
        map?.find(look, scriptSource);
      if (!place) {
        this.#report.failed(
          `"${look.name}": the running copy of ${look.file} does not have that text`,
        );
        continue;
      }
      await this.#place(look, script.scriptId, place);
    }
  }

  async #place(look, scriptId, { line, column }) {
    const { breakpointId, actualLocation } = await this.#send('Debugger.setBreakpoint', {
      location: { scriptId, lineNumber: line, columnNumber: column },
      condition: conditionFor(look),
    });
    // The debugger moves on to the next code that runs, which may be somewhere else entirely.
    if (actualLocation.lineNumber < line + look.find.trim().split('\n').length) {
      this.#report.placed(look.name);
      return;
    }
    await this.#send('Debugger.removeBreakpoint', { breakpointId });
    this.#report.failed(
      `"${look.name}": nothing runs on that line. Choose a line inside the function`,
    );
  }
}

function pathOf(url) {
  try {
    return realpathSync(url.startsWith('file:') ? fileURLToPath(url) : url);
  } catch {
    return url;
  }
}

/** workerd names a module by its path inside the bundle, so the end of the path is enough. */
const isSame = (path, wanted) =>
  path === wanted || wanted.endsWith(`/${path.replace(/^(\.*\/)+/, '')}`);

function findText(source, find) {
  const text = find.trim();
  const at = source.indexOf(text);
  if (at === -1) return undefined;
  const before = source.slice(0, at).split('\n');
  return { line: before.length - 1, column: before.at(-1).length };
}

/** For code that was compiled or bundled: finds where a line of the original file ended up. */
async function readMap({ sourceMapURL }, path) {
  if (!sourceMapURL || /^https?:/.test(sourceMapURL)) return undefined;
  let map;
  try {
    const text = sourceMapURL.startsWith('data:')
      ? await (await fetch(sourceMapURL)).text()
      : await readFile(resolve(dirname(path), decodeURIComponent(sourceMapURL)), 'utf8');
    map = JSON.parse(text);
  } catch {
    // Published packages often name a map that they do not include.
    return undefined;
  }
  const sources = (map.sources ?? []).map((source) =>
    source?.startsWith('file:')
      ? pathOf(source)
      : resolve(dirname(path), map.sourceRoot ?? '', source ?? ''),
  );
  const indexOf = (look) =>
    sources.findIndex(
      (source, index) => source === look.path || isSame(map.sources[index] ?? '/', look.path),
    );
  return {
    indexOf,
    find(look, compiled) {
      const index = indexOf(look);
      if (index === -1) return undefined;
      const original = findText(map.sourcesContent?.[index] ?? look.text, look.find);
      if (!original) return undefined;
      const entries = new SourceMap(map);
      const name = `${map.sourceRoot ?? ''}${map.sources[index]}`;
      for (const [line, text] of compiled.split('\n').entries()) {
        const column = Math.max(0, text.search(/\S/));
        const entry = entries.findEntry(line, column);
        if (entry.originalLine !== original.line) continue;
        if ([map.sources[index], name].includes(entry.originalSource)) return { line, column };
      }
      return undefined;
    },
  };
}

function conditionFor({ name, values }) {
  const readers = Object.entries(values).map(
    ([key, expression]) => `[${JSON.stringify(key)}, () => (${expression})]`,
  );
  return `(${report})(${JSON.stringify(name)}, [${readers.join(', ')}])`;
}

/** Runs inside the user's program, so it can use nothing from this file but `binding`'s global. */
function report(name, readers) {
  const plain = (value, depth) => {
    if (typeof value === 'bigint') return String(value);
    if (typeof value === 'function') return `function ${value.name}`;
    if (typeof value === 'string') return value.slice(0, 2000);
    if (typeof value !== 'object' || value === null) return value;
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value instanceof Date) return value.toJSON();
    if (depth === 4) return '...';
    if (value instanceof Map) return plain(Object.fromEntries(value), depth);
    if (value instanceof Set) return plain([...value], depth);
    if (Array.isArray(value)) return value.slice(0, 200).map((item) => plain(item, depth + 1));
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 200)
        .map(([key, item]) => [key, plain(item, depth + 1)]),
    );
  };
  const data = {};
  const unread = {};
  for (const [key, read] of readers) {
    try {
      data[key] = plain(read(), 0);
    } catch (error) {
      unread[key] = String(error);
    }
  }
  globalThis.__visualise(JSON.stringify({ name, data, unread }));
  return false;
}
