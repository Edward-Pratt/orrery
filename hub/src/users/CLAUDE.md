# users

Who may use the dashboard, and what each may do (`docs/notes/users.md`). `permissions.ts` is the vocabulary and the
check (`can`); `password.ts` scrypt hashing; `store.ts` the SQL for users, roles, grants, invites and the login
sessions (and the App's `app_devices` table, its orphans deleted with each session delete), held by `Db` as `db.users`; `roles.ts` the roles and their seed; `users.ts` invites, logins, grants and
the rules that keep an owner, with `user-checks.ts` (`UsersRefused`, `Actor` and its checks of untrusted grants and
Discord ids); `login-limit.ts` the login's counters. Their API types are `src/api-users.ts`, their
routes `src/web/auth.ts` and `src/web/web-users.ts`, the break-glass invite `src/users-cli.ts`. Each file's header is
its contract. Tests: `test/users/`, `test/web/` and `test/users-cli.test.ts`.
