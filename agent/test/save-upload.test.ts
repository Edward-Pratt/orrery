// An upload (`saves-upload.ts`): `uploadedName`; stored in order as `uploaded-<time>-<name>.zip`, 2 s older than the
// newest save, and listed; a piece out of order, past the size or with no start refused, a damaged file or a newer
// Factorio leaving nothing; a cancel, too little room, a new hub connection and a partial file an exit left. The save
// checks themselves are `save-check.test.ts`, the saves built by hand `save-zip.ts`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Saves, UPLOAD_SPARE, uploadedName } from '../src/saves.ts';
import type { UnitState } from '../src/service.ts';
import { save } from './save-zip.ts';

test('uploadedName keeps safe characters of the file name only', () => {
  const ms = Date.UTC(2030, 0, 2, 3, 4, 5);
  assert.equal(uploadedName('My World.zip', ms), 'uploaded-20300102T030405Z-My-World.zip');
  assert.equal(uploadedName('../../etc/passwd', ms), 'uploaded-20300102T030405Z-etc-passwd.zip');
  assert.equal(uploadedName('🚀.zip', ms), 'uploaded-20300102T030405Z-save.zip');
  assert.equal(uploadedName('x'.repeat(300) + '.zip', ms).length, 'uploaded-20300102T030405Z-'.length + 40 + 4);
});

const stopped: UnitState = { unit: 'factorio.service', active: 'inactive', sub: 'dead', since: 0, result: 'success' };

async function folder(t: TestContext) {
  const data = await mkdtemp(join(tmpdir(), 'save-upload-'));
  t.after(() => rm(data, { recursive: true, force: true }));
  const dir = join(data, 'saves');
  await (await import('node:fs/promises')).mkdir(dir);
  const saves = new Saves({ dir, log: join(data, 'factorio-current.log'), run: async () => '', unit: async () => stopped });
  return { dir, saves };
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const ID = 'a'.repeat(32);

/** Sends `bytes` in pieces of `piece`, as the hub does. */
async function send(saves: Saves, bytes: Buffer, piece = 64 * 1024) {
  for (let at = 0; at < bytes.length; at += piece) await saves.uploadChunk(ID, at, bytes.subarray(at, at + piece));
}

test('an upload arrives in order and is stored as uploaded-<time>-<name>.zip, 2 s older than the newest save, listed', async (t) => {
  const { dir, saves } = await folder(t);
  await writeFile(join(dir, 'world.zip'), save());
  const newest = Date.now() - 60_000;
  await utimes(join(dir, 'world.zip'), newest / 1000, newest / 1000);
  const bytes = save();
  await saves.uploadStart(ID, 'Base Game.zip', bytes.length, sha(bytes));
  assert.ok((await readdir(dir)).includes(`.upload-${ID}.zip.partial`));
  assert.deepEqual((await saves.list()).saves.map((s) => s.name), ['world.zip'], 'a partial upload is no save');
  await send(saves, bytes);
  const storing = saves.uploadEnd(ID, '2.1.24');
  assert.equal(saves.uploading, true, 'still busy while it is checked and stored');
  const name = await storing;
  assert.equal(saves.uploading, false);
  assert.match(name, /^uploaded-\d{8}T\d{6}Z-Base-Game\.zip$/);
  assert.deepEqual((await readdir(dir)).sort(), [name, 'world.zip'].sort(), 'the partial file is gone');
  assert.equal((await stat(join(dir, name))).mtimeMs, newest - 2000, 'never the newest: a start loads it only through a restore');
  assert.deepEqual((await readdir(dir)).length, 2);
  const listed = (await saves.list()).saves.find((s) => s.name === name)!;
  assert.equal(listed.kind, 'world');
  assert.equal(listed.size, bytes.length);
});

test('a piece out of order, past the size, or with no start is refused; a damaged file or a newer Factorio leaves nothing', async (t) => {
  const { dir, saves } = await folder(t);
  const bytes = save();
  await assert.rejects(saves.uploadChunk(ID, 0, bytes), /no such upload/);
  await saves.uploadStart(ID, 'w.zip', bytes.length, sha(bytes));
  await assert.rejects(saves.uploadStart('b'.repeat(32), 'v.zip', 10, sha(bytes)), /another save is being uploaded/);
  await assert.rejects(saves.uploadChunk(ID, 5, bytes.subarray(0, 10)), /expected the piece at 0/);
  await assert.rejects(saves.uploadChunk(ID, 0, Buffer.concat([bytes, Buffer.alloc(1)])), /more bytes/);
  await send(saves, bytes.subarray(0, 100));
  await assert.rejects(saves.uploadEnd(ID, '2.1.24'), /only 100 of/);
  assert.deepEqual(await readdir(dir), [], 'a short upload leaves nothing');

  await saves.uploadStart(ID, 'w.zip', bytes.length, 'f'.repeat(64));
  await send(saves, bytes);
  await assert.rejects(saves.uploadEnd(ID, '2.1.24'), /damaged/);
  assert.deepEqual(await readdir(dir), []);

  const newer = save('2.2.0');
  await saves.uploadStart(ID, 'w.zip', newer.length, sha(newer));
  await send(saves, newer);
  await assert.rejects(saves.uploadEnd(ID, '2.1.24'), /Factorio 2\.2\.0, newer than this server's 2\.1\.24/);
  assert.deepEqual(await readdir(dir), []);

  const junk = Buffer.alloc(5000, 3);
  await saves.uploadStart(ID, 'w.zip', junk.length, sha(junk));
  await send(saves, junk);
  await assert.rejects(saves.uploadEnd(ID, '2.1.24'), /isn't a Factorio save: it is not a zip/);
  assert.deepEqual(await readdir(dir), []);
});

test('a cancel removes the partial file, and an upload with too little room is refused before a byte', async (t) => {
  const { dir, saves } = await folder(t);
  await saves.uploadStart(ID, 'w.zip', 10, 'f'.repeat(64));
  assert.equal(saves.uploading, true, 'a deploy waits for an open upload');
  await saves.uploadChunk(ID, 0, Buffer.alloc(4));
  await saves.uploadCancel(ID);
  assert.deepEqual(await readdir(dir), []);
  assert.equal(saves.uploading, false);
  await saves.uploadCancel(ID); // nothing to drop is fine
  await assert.rejects(saves.uploadStart(ID, 'huge.zip', Number.MAX_SAFE_INTEGER - UPLOAD_SPARE, 'f'.repeat(64)), /not enough space/);
  assert.deepEqual(await readdir(dir), []);
});

test('a new hub connection drops an upload the last one cut off: its partial file goes, and the next upload starts', async (t) => {
  const { dir, saves } = await folder(t);
  await saves.uploadStart(ID, 'w.zip', 10, 'f'.repeat(64));
  await saves.uploadChunk(ID, 0, Buffer.alloc(4)); // then the connection drops: no saveUploadCancel arrives
  const dropping = saves.dropUploads();
  const bytes = save();
  await saves.uploadStart('b'.repeat(32), 'next.zip', bytes.length, sha(bytes)); // right after the welcome, not refused
  await dropping;
  assert.deepEqual(await readdir(dir), [`.upload-${'b'.repeat(32)}.zip.partial`]);
  await assert.rejects(saves.uploadChunk(ID, 4, Buffer.alloc(6)), /no such upload/);
  await saves.dropUploads();
  assert.deepEqual(await readdir(dir), []);
  await saves.dropUploads(); // nothing to drop is fine
});

test('a partial upload an exit left behind is removed at start', async (t) => {
  const { dir, saves } = await folder(t);
  await writeFile(join(dir, `.upload-${ID}.zip.partial`), 'half');
  await writeFile(join(dir, 'world.zip'), save());
  saves.start();
  t.after(() => saves.stop());
  for (let i = 0; i < 100 && (await readdir(dir)).length > 1; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await readdir(dir), ['world.zip']);
});
