# backups

Backups, Saves and Restores (CONTEXT.md). `backups.ts` lists and watches a server's backups; `restore.ts` puts one
back through the restore script or the server's Agent (and reads a factorio save's header through it);
`restore-job.ts` runs a restore from the dashboard around a stop and a start of the server; `restore-results.ts` takes
an Agent's `restoreResult` (how a restored save's first start went); `save-uploads.ts` puts a save uploaded from the dashboard onto
a factorio server; `offhost.ts` reads the off-host copy job's status file and warns when copies fail or stop
(docs/notes/offhost-copies.md). Each file's header is its contract. Tests: `test/backups/`.
