// Answers typed on stdin, for the agent's questions. Node built-ins only.

import { createInterface } from 'node:readline';

/** Reads answers from stdin one question at a time. Lines typed while nothing is asked are dropped. */
export class Answers {
  #waiter = null;
  #ended = false;
  #queue = Promise.resolve();
  #rl = createInterface({ input: process.stdin });

  constructor() {
    this.#rl.on('line', (line) => this.#take(line.trim()));
    this.#rl.on('close', () => ((this.#ended = true), this.#take(null)));
  }

  /** Runs `ask` after earlier questions finish, so two requests never share one line of input. */
  serial(ask) {
    const turn = this.#queue.then(ask);
    this.#queue = turn.catch(() => {});
    return turn;
  }

  /** The next line, or null once input has ended or `signal` aborts. */
  line(signal) {
    if (this.#ended || signal.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.#waiter = resolve;
      signal.addEventListener('abort', () => this.#waiter === resolve && this.#take(null), { once: true });
    });
  }

  close() {
    this.#rl.close();
  }

  #take(line) {
    const waiter = this.#waiter;
    this.#waiter = null;
    waiter?.(line);
  }
}
