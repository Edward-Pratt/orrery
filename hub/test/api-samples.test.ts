// The API contract sample (`test/api-samples.ts`) against its file, `test/fixtures/api-samples.json`, which the App's
// unit tests decode: the file must be exactly the samples, so a change to them is a change to the file in the same
// commit. `pnpm samples` writes it.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { SAMPLES } from './api-samples.ts';

const FILE = new URL('./fixtures/api-samples.json', import.meta.url);
const json = `${JSON.stringify(SAMPLES, null, 2)}\n`;

test('the contract file is exactly the samples (pnpm samples writes it)', () => {
  if (process.env.ORRERY_WRITE_SAMPLES === '1') writeFileSync(FILE, json);
  let onDisk = '';
  try {
    onDisk = readFileSync(FILE, 'utf8');
  } catch {
    // no file yet: the message below says how to write it
  }
  assert.ok(onDisk === json, 'test/fixtures/api-samples.json differs from test/api-samples.ts: run `pnpm samples` and commit the file');
});
