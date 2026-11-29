// `RconSession`: commands on one kept RCON connection of their own, opened on the first and again on the next one after
// it ends (refused, timed out, closed), in order; a command that got `RconNotSent` runs once more on the new
// connection, a sent one never again; apart from `StatusPoller`'s, so a command that times out never reads as Factorio
// gone. The connection itself (`Rcon`, its errors and framing) is `rcon.ts`'s.

import { Rcon, RconError, RconNotSent } from './rcon.ts';

/**
 * Commands on one kept RCON connection of their own: opened on the first command, and again on the next one after it
 * ends (refused, timed out, closed by the server). Kept apart from the status poll's connection, so a command that
 * times out (a blocking save) never reads as Factorio gone there. Commands run in the order they were given; one that
 * was never sent because the connection ended before its turn (`RconNotSent`) runs once more on a new connection, and
 * one that was sent is never sent again.
 */
export class RconSession {
  #host: string;
  #port: number;
  #password: string;
  #timeoutMs: number;
  #rcon: Promise<Rcon> | null = null;
  #closed = false;

  constructor(port: number, password: string, timeoutMs = 4000, host = '127.0.0.1') {
    this.#host = host;
    this.#port = port;
    this.#password = password;
    this.#timeoutMs = timeoutMs;
  }

  /**
   * Runs a command and resolves with its reply; rejects if RCON can't be reached or doesn't answer in time
   * (`RconNoAnswer`: sent, so it may still run).
   */
  async exec(command: string): Promise<string> {
    for (let retried = false; ; retried = true) {
      if (this.#closed) throw new RconError('RCON session closed');
      const connecting = this.#connection();
      const rcon = await connecting;
      try {
        return await rcon.exec(command, this.#timeoutMs);
      } catch (err) {
        this.#forget(connecting);
        rcon.close();
        if (!(err instanceof RconNotSent) || retried || this.#closed) throw err;
      }
    }
  }

  /** Ends the connection; later commands reject. */
  close(): void {
    this.#closed = true;
    void this.#rcon?.then(
      (rcon) => rcon.close(),
      () => {},
    );
    this.#rcon = null;
  }

  /** The kept connection, or a new one (another command may have opened it already: sharing it keeps their order). */
  #connection(): Promise<Rcon> {
    if (this.#rcon) return this.#rcon;
    const p = Rcon.connect(this.#host, this.#port, this.#password, this.#timeoutMs);
    this.#rcon = p;
    p.then(
      (rcon) => {
        if (this.#closed) rcon.close();
        rcon.on('close', () => this.#forget(p));
      },
      () => this.#forget(p),
    );
    return p;
  }

  #forget(p: Promise<Rcon>): void {
    if (this.#rcon === p) this.#rcon = null;
  }
}
