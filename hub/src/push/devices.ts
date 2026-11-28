// The App's phones (`Devices`): one per session (`app_devices`, made by `users/store.ts`, whose session deletes delete
// a session's device with it), each its FCM registration token and the name the App gave it. `register` puts this
// session's phone in (a token already held by another session moves here: one phone, one row), `remove` takes it out,
// `live` is what a push goes to: only devices whose session is unexpired and whose user is enabled, so even a delete
// that missed would send nothing, and `drop` deletes the device of a token FCM said is gone. Writes never throw (a
// database error is logged), as session writes don't. Hub core.

import type { DatabaseSync } from 'node:sqlite';

/** A phone a push goes to. */
export type Device = { session: string; token: string };

export class Devices {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  #write(label: string, sql: string, ...params: (string | number)[]): void {
    try {
      this.#db.prepare(sql).run(...params);
    } catch (err) {
      console.error(`[db] ${label} failed:`, (err as Error).message);
    }
  }

  /** This session's phone: `token` its FCM registration token, `name` the App's (both checked by the route). */
  register(session: string, token: string, name: string, now = Date.now()): void {
    this.#write('drop a moved device', 'DELETE FROM app_devices WHERE fcm_token = ? AND session_id <> ?', token, session);
    this.#write('register device', 'INSERT OR REPLACE INTO app_devices (session_id, fcm_token, name, created) VALUES (?, ?, ?, ?)', session, token, name, now);
  }

  remove(session: string): void {
    this.#write('remove device', 'DELETE FROM app_devices WHERE session_id = ?', session);
  }

  /** FCM said this token is gone (`UNREGISTERED`). */
  drop(token: string): void {
    this.#write('drop device', 'DELETE FROM app_devices WHERE fcm_token = ?', token);
  }

  /** Every device a push goes to: its session unexpired, its user enabled. */
  live(now = Date.now()): Device[] {
    return this.#db
      .prepare(
        `SELECT d.session_id AS session, d.fcm_token AS token FROM app_devices d
         JOIN user_sessions s ON s.id = d.session_id JOIN users u ON u.id = s.user_id
         WHERE s.expires > ? AND u.disabled = 0`,
      )
      .all(now)
      .map((r) => ({ session: String(r.session), token: String(r.token) }));
  }
}
