// FCM's HTTP v1 API with `fetch` (`Fcm`), no `firebase-admin`: the service account's key (`serviceAccount`, from
// `FCM_SERVICE_ACCOUNT`: its JSON, base64) signs a JWT (RS256, `node:crypto`; `iss` its email, the messaging scope,
// `aud` the token endpoint, one hour), traded at `TOKEN_URL` for an access token kept until a minute before it expires
// (one trade at a time), then one data-only message per device to `projects/<projectId>/messages:send`: `kind`,
// `tag`, `title` and `body`, Android priority HIGH for a Problem and NORMAL for a Recovery. Only the two Google hosts
// in this file are asked, following no redirect, each request cut off after 10 s. A 404 whose answer names
// `UNREGISTERED` (the App was removed or its token replaced) answers `gone`, for the caller to drop that device; `INVALID_ARGUMENT` doesn't (it is
// also a bad message: dropping on it could wipe every device), nor does any other failure, which is logged by status
// and dropped: no queue, no retry. Neither the key, the JWT, the access token nor a device token is ever logged. Hub core.

import { createPrivateKey, createSign, type KeyObject } from 'node:crypto';
import type { Push } from './select.ts';

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://fcm.googleapis.com/v1/projects';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;
/** A Firebase project id: lowercase letters, digits and hyphens, 6 to 30 (it goes in the send URL's path). */
export const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

export type ServiceAccount = { email: string; key: KeyObject };
export type FcmFetch = (url: string, init: RequestInit) => Promise<Response>;

/** The key from `FCM_SERVICE_ACCOUNT` (the service account's JSON, base64); throws, naming no value, when it isn't one. */
export function serviceAccount(base64: string): ServiceAccount {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(base64, 'base64').toString('utf8'));
  } catch {
    throw new Error('FCM_SERVICE_ACCOUNT is not base64 of a JSON key');
  }
  const { client_email: email, private_key: pem } = (parsed ?? {}) as Record<string, unknown>;
  if (typeof email !== 'string' || typeof pem !== 'string') throw new Error('FCM_SERVICE_ACCOUNT has no client_email or private_key');
  try {
    return { email, key: createPrivateKey(pem) };
  } catch {
    throw new Error('FCM_SERVICE_ACCOUNT: its private_key is not a key');
  }
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString('base64url');

/** The signed JWT asking for an access token, issued at `nowS` (seconds). */
export function assertion({ email, key }: ServiceAccount, nowS: number): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: nowS, exp: nowS + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(key);
  return `${head}.${claims}.${b64url(signature)}`;
}

export class Fcm {
  readonly #projectId: string;
  readonly #account: ServiceAccount;
  readonly #fetch: FcmFetch;
  readonly #now: () => number;
  #access?: { token: string; until: number };
  #trading?: Promise<string>;

  constructor(projectId: string, account: ServiceAccount, opts: { fetch?: FcmFetch; now?: () => number } = {}) {
    this.#projectId = projectId;
    this.#account = account;
    this.#fetch = opts.fetch ?? fetch;
    this.#now = opts.now ?? Date.now;
  }

  #ask(url: string, init: RequestInit): Promise<Response> {
    return this.#fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  async #accessToken(): Promise<string> {
    if (this.#access && this.#now() < this.#access.until) return this.#access.token;
    this.#trading ??= this.#trade().finally(() => (this.#trading = undefined));
    return this.#trading;
  }

  async #trade(): Promise<string> {
    const now = this.#now();
    const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: assertion(this.#account, Math.floor(now / 1000)) });
    const res = await this.#ask(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) throw new Error(`the token endpoint answered HTTP ${res.status}`);
    const { access_token: token, expires_in: expires } = (await res.json()) as Record<string, unknown>;
    if (typeof token !== 'string' || typeof expires !== 'number' || !(expires > 60)) throw new Error('the token endpoint answered no access token');
    this.#access = { token, until: now + (expires - 60) * 1000 };
    return token;
  }

  /** Sends `push` to one device: `sent`, `gone` (drop the device) or `failed` (logged). Never throws. */
  async send(device: string, push: Push): Promise<'sent' | 'gone' | 'failed'> {
    try {
      const message = { token: device, data: { kind: push.kind, tag: push.tag, title: push.title, body: push.body }, android: { priority: push.kind === 'problem' ? 'HIGH' : 'NORMAL' } };
      const res = await this.#ask(`${SEND_URL}/${this.#projectId}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await this.#accessToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      if (res.ok) return 'sent';
      // Only a 404 naming UNREGISTERED: another 404 (a wrong project id) must not drop every device.
      if (res.status === 404 && (await res.text()).slice(0, 4096).includes('UNREGISTERED')) return 'gone';
      if (res.status === 401) this.#access = undefined; // the next send trades again
      console.warn(`[push] a send failed: HTTP ${res.status}`);
      return 'failed';
    } catch (err) {
      console.warn(`[push] a send failed: ${(err as Error).name === 'TimeoutError' ? 'timed out' : (err as Error).message}`);
      return 'failed';
    }
  }
}
