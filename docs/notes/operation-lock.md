# One operation lock per part

Status: built (slate #402). Date: 2026-11-29. Based on `main` at `d7b4677` (production: `hub-v2.27.1` cut, not yet
deployed; `agent-v1.5.0`).

Before this, which long operations may overlap was spread over closures in `hub/src/start-*.ts` and
`agent/src/index.ts`, each class asking for its own `restoring`, `deploying`, `updating`, `settingsSaving`,
`uploading`, `libraryAdding` or `installing`, each with its own copy of the words. New worlds (#107) would add one
more operation, to be wired into every one of them. Now each part has one table and one module:

- the hub: `hub/src/operations.ts` (`Operations`, `BLOCKED_BY`), its matrix tested in `hub/test/operations.test.ts`;
- the Agent: `agent/src/operations.ts`, tested in `agent/test/operations.test.ts`.

The Agent imports nothing from the hub at runtime (a release tarball is `agent/` alone), so they are two modules.

## The hub

Each operation takes a named hold from its check until it ends: on a server, or on the whole hub (a hub deploy, a
library add, a New server install). A refusal names the hold in its way and, for an operation a person starts and
then waits for, what to do ("A restore is running on GTNH: deploy the hub once it is done."). Each class keeps its
own error type and its 409.

| Operation | Held from | Until | Waits for (`BLOCKED_BY`) |
|---|---|---|---|
| hub deploy | its row's start (`begin`), and again at start for a row the last hub left running | its row's end | restore, pack update, game update and save upload anywhere; library add; install |
| Mod deploy | its row's start | its row's end | pack or game update on its server |
| Agent deploy | its row's start | its `deployResult`, or 20 min after its hello: it outlives the row | pack or game update, restore, settings save, save upload on its server |
| pack update | its check | its job's end | pack update, restore, Mod deploy on its server; hub deploy |
| game update | its check (before the portal is asked) | its job's end, or its start failing | game update, restore, settings save, save upload, Agent deploy on its server; hub deploy |
| restore | its check (after the last await) | its end | pack or game update, settings save, save upload, restore, Agent deploy on its server; hub deploy |
| settings save | its check | the Agent's answer | settings save, pack or game update, restore, save upload, Agent deploy on its server; hub deploy |
| save upload | its check | the last piece stored, or its failure | save upload, pack or game update, settings save, restore, Agent deploy on its server; hub deploy |
| library add | its check | its end | install |
| install | its check | its end, as a Pending server or failed | install, library add |

What isn't a hold stays with its operation: a countdown (`RestartScheduler.pending`, cancel it first), an Agent's
connection and release, a unit's state, and each class's own words for its own kind running where they say more
(the add or the install by name, "Another deploy is running", an Agent's deploy that hasn't reported its end). Deploys
among themselves stay one at a time inside `Deploys`, from the database's rows. The display reads come from the same
holds: `GameState.blocked` and the settings `blocked` are the refusal a start would get, `DeploysAnswer.packing` and
`RestartScheduler`'s `paused` (and `OneAtATime`) the servers holding a pack or game update.

What changed for a person: a hub deploy's refusal names the server the hold is on ("A pack update is running on
GTNH: deploy the hub once it is done."), and a save upload's refusal is the hold's words with "upload once it is done"
(it was "Not now: a game update is running."). A restore checks the lock before its unit's state, so a running unit
during a deploy answers with the deploy. A Mod deploy's row takes its hold where it starts, after the download's
checks, so a pack update that began in between refuses it (both ran before).

The table is directed, as the checks were: nothing waits now that didn't before. These pairs wait one way only, and
are left so (each is a change of behaviour to decide on its own):

- a hub deploy waits for a library add and an install, but neither waits for a hub deploy (its restart cuts them
  short);
- a settings save waits for a hub deploy, but a hub deploy doesn't wait for a settings save (the Agent finishes the
  save; the hub loses its answer);
- across the games some pairs wait one way (a settings save, a save upload and an Agent deploy wait for a pack update,
  a Mod deploy for a game update), but they never meet: a pack update and a Mod deploy run only on a Minecraft server,
  the others only on a factorio one;
- a Mod deploy and a restore wait for neither.

## The Agent

The same table for its one server: a game update, a settings save, a restore, an upload and a deploy. Its parts keep
their own busy state, which outlives a request (a game update's job, a queued settings save, an upload open across
its chunks), and give it as a source; a request's own window is a hold `run` takes. Its deploy unit outlives the agent
itself, so it is not a hold: `Deploys.idle` lists the units, and every operation whose row has a deploy waits for
that, then checks again.

| Operation | Waits for |
|---|---|
| game update | settings save, deploy |
| settings save | game update, deploy |
| restore | game update, settings save, deploy |
| upload | game update, settings save, deploy |
| deploy | game update, settings save, restore, upload |

Two changes of the Agent's behaviour: an upload waited only for a game update before, and now waits for a settings
save and a deploy (the hub already refused it then); and a deploy request's own window, from its check to its unit's
start, now holds off a game update, a settings save, a restore and an upload too (they would have passed while the
units were listed, and the deploy then refused itself only for an update or a settings save that had begun).
