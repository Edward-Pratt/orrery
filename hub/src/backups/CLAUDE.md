# backups

Backups, Saves and Restores (CONTEXT.md). `backups.ts` lists and watches a server's backups; `restore.ts` puts one
back through the restore script or the server's Agent; `save-uploads.ts` puts a save uploaded from the dashboard onto
a factorio server; `offhost.ts` reads the off-host copy job's status file and warns when copies fail or stop
(docs/notes/offhost-copies.md). Each file's header is its contract. Tests: `test/backups/`.
