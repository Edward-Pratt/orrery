# services

Services and Checks (CONTEXT.md). `services.ts` is the listed systemd units, local or backed by an Agent, and what
the hub may do to them; `one-at-a-time.ts` the rule that servers sharing a host start only while the others of their group are down;
`checks.ts` the standalone URL checks; `health.ts` the hub's own liveness ping and the GET
both use; `until-stopped.ts` the stop's poll pack and game updates share. Each file's header is its contract. Tests: `test/services/`.
