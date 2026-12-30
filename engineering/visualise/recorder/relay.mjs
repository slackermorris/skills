import { connect, createServer } from 'node:net';

/** Passes traffic to a real server, and can make that connection misbehave. */
export class Relay {
  #target;
  #server;
  #pairs = new Set();
  #held = [];
  #trouble;
  port;

  constructor(target) {
    const { hostname, port } = new URL(target);
    this.#target = { host: hostname, port: Number(port) };
  }

  async listen(port = 0) {
    this.#server = createServer((client) => this.#join(client));
    await new Promise((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(port, '127.0.0.1', resolve);
    });
    this.port = this.#server.address().port;
  }

  #join(client) {
    const pair = { client, server: connect(this.#target) };
    this.#pairs.add(pair);
    const end = () => {
      client.destroy();
      pair.server.destroy();
      this.#pairs.delete(pair);
    };
    for (const [from, to] of [
      [client, pair.server],
      [pair.server, client],
    ]) {
      from.on('error', end);
      from.on('data', (chunk) => {
        if (this.#trouble === 'cut reply' && from === pair.server) return end();
        this.#pass(() => to.writable && to.write(chunk));
      });
      from.on('end', () => this.#pass(() => to.end()));
      from.on('close', () => this.#pass(end));
    }
  }

  #pass(deliver) {
    if (this.#trouble === 'silent') this.#held.push(deliver);
    else if (this.#trouble === 'slow') setTimeout(() => deliver(), 300);
    else deliver();
  }

  async begin(trouble) {
    this.#trouble = trouble;
    if (trouble === 'cut') this.#cutAll();
    if (trouble === 'down') {
      this.#server.close();
      this.#cutAll();
    }
  }

  async end() {
    const trouble = this.#trouble;
    this.#trouble = undefined;
    for (const deliver of this.#held.splice(0)) deliver();
    if (trouble === 'down') await this.listen(this.port);
  }

  #cutAll() {
    for (const { client, server } of this.#pairs) {
      client.destroy();
      server.destroy();
    }
  }
}

/**
 * slow: 300 ms longer each way. silent: nothing gets through and neither side is told.
 * cut: open connections close, new ones work. cut reply: the request arrives, its reply does not.
 * down: connections are refused.
 */
export const troubles = ['slow', 'silent', 'cut', 'cut reply', 'down'];
