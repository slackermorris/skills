# Recording what really happens

- **Use the real code.** Do not mock it or rebuild part of it.
- **Do not change the user's code.** Everything here watches from outside.
- **Local only.** A run can write data and break connections. First check that the program and everything it talks to are local. If anything is shared, staging or production, stop and tell the user.
- **Ask before you restart or stop** something that the user started.

Use the first of these that can see what the question is about:

1. **Call the code directly**, with a small script, if it can run by itself.
2. **Watch what it already shows**: replies, its log, or the rows it stores, before and after.
3. **Look inside while it runs**, with the recorder. This works in Node, Cloudflare's local runtime, and Python 3.12 or later. The program does not stop.
4. **OpenTelemetry**, if the project already sends it, or if the question is about time spent across several services.

In another language, use what its debugger offers for logging a value without stopping, or 1 and 2.

If the answer to the question were no, would the recording look different? If not, change what you run until it would.

## The recorder

Write a plan in the picture's folder, then run it:

```js
export default {
  // The one thing to change, if any. `run` is called once for each value: numbers, or choices as text.
  vary: { name: 'buyers at once', values: [1, 2, 3] },

  // Lines to look at, and what to read each time the program is about to run them.
  looks: {
    'reads stock': { file: 'stock.py', find: 'if left == 0', values: { buyer: 'buyer', left: 'left' } },
    'writes stock': { file: 'stock.py', find: 'stock["left"] = left - 1', values: { buyer: 'buyer', sets: 'left - 1' } },
  },

  // Do the real thing, however this project does it. This is ordinary JavaScript in Node.
  async run({ http }, buyers) {
    await Promise.all(
      Array.from({ length: buyers }, (_, i) => http(`http://127.0.0.1:8000/buy?buyer=${i}`)),
    );
  },

  files: { 'stock.py': '/absolute/path/stock.py' },
  // attach: 'http://127.0.0.1:9229',   for looks in Node
};
```

```sh
node <skill>/recorder/record.mjs plan.mjs              # prints what happened
node <skill>/recorder/record.mjs plan.mjs picture.html # also puts it in the page's #recording element
```

Read what it prints before you draw anything. It prints the first 60 events of each run, and the page gets them all. `NEVER PASSED` means that a line did not run, or that another copy of the file did.

The page receives `{ recordedAt, vary, runs: [{ value, events }], neverPassed, unreadable }`. Events are in time order, and `at` is in milliseconds from the start of that run. Two things less than a millisecond apart may be in the wrong order.

| `kind` | What it means | It also has |
|---|---|---|
| `saw` | The program reached a line you look at | `name`, `data`, `code: { file, line, text }` |
| `sent`, `answered` | One of the run's own requests | `traceId`, `as`, then `status` and `body`, or `error` |
| `note` | Something the run saw or did | `name`, `data` |
| `start`, `end`, `error` | From OpenTelemetry | below |

**`run`** receives:

- `http(address, { as, json, ...fetchOptions })`: sends a request, records it, and returns `{ status, body }`, or `{ error }` if none came back. It gives up after 10 seconds, which is not the same as the program failing. Pass your own `signal` to wait longer.
- `note(name, data, { file, find })`: records anything else, such as a row you read or the result of a function you imported. The last part is optional, and names the code to show for it.
- `wait(ms)`, and `until((seen, spans) => ...)`, which waits up to 10 seconds for something to be recorded. Use it for work that carries on after a reply. It checks every 50 ms, so do not time anything by when it returns.
- `url(name)` and `trouble(name, kind)`: below.

**To see when something became true** for everyone else, a look is not enough: a database write counts only once it is committed. Read the stored data in a short loop from `run`, and `note` each change. For SQLite, `node:sqlite` is built in. A `note` is then as late as your loop is slow, so say so if it matters.

If the result depends on timing, repeat each value, as in `values: [1, 1, 1, 5, 5, 5]`, and show how much they vary.

Leave things as you found them between values, or a later run starts from what an earlier one left.

### Looks

One plan can look inside several programs at once. Name each look so that you can tell which program it was in.

- `find` is text copied from the file, starting where a statement starts. Take a line *inside* a function, not the one that defines it. It must appear once, so copy more lines if you need to.
- Values are read **before** that line runs. To see what a line did, look at the next one.
- Expressions are in the program's own language and must only read. Do not call anything that changes something.
- Always read something that says *which* request, user or item this is. Otherwise you cannot tell overlapping work apart.
- To see an error that nobody handles, look at the line that raises it, or at one in an `except` or `catch` that it passes through. That may be in a library.
- Do not look at a line that runs many thousands of times. Look around the loop.

**Node.** Set `attach` to the debugger's address, `http://127.0.0.1:9229`.

- Already running: `kill -USR1 <pid>` turns the debugger on without a restart. First check that the process is Node, because the signal ends most other programs. Tell the user that it stays on until they restart.
- Starting it: add `--inspect`. For a short script that `run` starts itself, use `--inspect-wait=9229`, so that it waits for the looks.
- Cloudflare's local tools usually have a debugger port already. `curl -s http://127.0.0.1:9229/json` shows whether one is there.
- Compiled and bundled code works if it has source maps, unless minifying removed the line.

**Python.** The program must be started with the recorder's `python` folder on its path. It then connects by itself, in every worker process, and can be recorded again and again without a restart:

```sh
PYTHONPATH=<skill>/recorder/python:. PYTHONDONTWRITEBYTECODE=1 <how the project starts>
```

If a port is taken, set `VISUALISE_PYTHON_PORT` (also for the program) or `VISUALISE_TELEMETRY_PORT`.

### Running a script

```js
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

run: () => promisify(execFile)('uv', ['run', 'python', 'main.py'], { cwd: project, env: { ...process.env, PYTHONPATH: `${skill}/recorder/python` } }),
```

### Breaking a connection on purpose

Add `connections: { api: { target: 'http://127.0.0.1:8000' } }` to the plan. In `run`, send traffic to `url('api')`, and call `trouble('api', kind)`:

| Kind | What happens |
|---|---|
| `slow` | 300 ms longer each way |
| `silent` | Nothing gets through, and neither side is told |
| `cut` | Open connections close. New ones work |
| `cut reply` | The request arrives, but its reply does not |
| `down` | Connections are refused |

Call it with no kind to end the trouble. If the program itself must connect through it, for example to a database, add `listen: <port>`, and start the program with that port.

## OpenTelemetry

While it runs, the recorder receives traces on `http://127.0.0.1:4318`, over HTTP, as JSON or protobuf. It does not read logs or metrics.

| Project | What to do |
|---|---|
| Already sends traces | `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` |
| Python | Below |
| Node | Start it with `--import @opentelemetry/auto-instrumentations-node/register` and the two variables above. This reports libraries, not the project's own functions |
| Anything else | That language's own automatic instrumentation |

A program may hold traces back for 5 seconds. Wait for them with `until`, or start it with `OTEL_BSP_SCHEDULE_DELAY=200`.

**Python** can add it from outside, which also works before Python 3.12. Set `VISUALISE_TRACE` to the project's own functions, as `module:function` or `module:Class.method`, or to nothing for libraries only. Add one `opentelemetry-instrumentation-*` package for each library that matters. Simple arguments and return values are recorded as `argument.<name>` and `returned`:

```sh
PYTHONPATH=<skill>/recorder/python:. VISUALISE_TRACE="shop.orders:place_order,shop.stock:Stock.take" \
uv run --with wrapt --with opentelemetry-sdk --with opentelemetry-exporter-otlp-proto-http \
  --with opentelemetry-instrumentation-fastapi python -m shop
```

It cannot reach a function in the file that starts the program, or one that a decorator has already stored elsewhere, such as a web framework's route. Name a function that they call. Do not use it on a program that sets up its own OpenTelemetry provider.

These events have `span` and `traceId`. An `error` also has `error`, and comes just before the `end` of the innermost span that failed. A span has `id`, `traceId`, `parentId`, `name`, `start`, `end`, `failed`, `attributes`, `resource` and `events`. Requests made with `http` share their `traceId` with the spans they cause.

- When a span ends is not always when a thing happened. A web request's span can end after the caller has the reply, and a database write counts only once it is committed.
- Queues and thread pools often start a new trace. To join them, add `prepare: (spans) => {}` to the plan, and change `traceId` and `parentId` in place. Only do it when an id in both proves that they belong together.
- A slow call is not proof of waiting. Compare it with the same call made alone.
