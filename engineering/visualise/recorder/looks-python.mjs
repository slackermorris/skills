import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';

/**
 * Reads values from running Python. Programs started with `python/` on PYTHONPATH connect here,
 * are told where to look, and send back what they see, one JSON message a line.
 */
export class PythonLooks {
  #server = createServer((socket) => this.#join(socket));
  #programs = new Map();
  #looks = [];
  #report;

  get server() {
    return this.#server;
  }

  #join(socket) {
    socket.on('error', () => {});
    socket.on('close', () => {
      this.#programs.get(socket)?.resolve();
      this.#programs.delete(socket);
    });
    createInterface({ input: socket }).on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        socket.destroy();
        return;
      }
      if (message.ready) this.#ready(socket, message);
      else this.#report?.saw(message);
    });
    this.#tell(socket);
  }

  #ready(socket, { placed, failed }) {
    this.#programs.get(socket)?.resolve();
    for (const name of placed) this.#report?.placed(name);
    for (const reason of failed) this.#report?.failed(reason);
    if (this.#looks.length) this.#report?.attached();
  }

  /** Resolves when the program is looking, or after two seconds if it is too busy to answer. */
  #tell(socket) {
    const answer = Promise.withResolvers();
    this.#programs.set(socket, answer);
    socket.write(`${JSON.stringify(this.#looks)}\n`);
    return Promise.race([answer.promise, wait(2000, undefined, { ref: false })]);
  }

  async begin(looks, report) {
    this.#looks = looks.map(({ name, file, path, line, values }) => ({
      name,
      file,
      path,
      line,
      values,
    }));
    this.#report = report;
    // Programs that are already running try to connect twice a second.
    await wait(700);
    await Promise.all([...this.#programs.keys()].map((socket) => this.#tell(socket)));
  }

  async end() {
    this.#looks = [];
    await Promise.all([...this.#programs.keys()].map((socket) => this.#tell(socket)));
    this.#report = undefined;
  }
}
