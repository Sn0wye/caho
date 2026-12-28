# CAHO

The web app. The API, the game rules and the glossary (`CONTEXT.md`) live in
[`Sn0wye/caho-backend`](https://github.com/Sn0wye/caho-backend).

## Checks

Run these before you commit. CI runs the same ones:

```sh
SKIP_ENV_VALIDATION=1 bun --bun next typegen
bun run typecheck && bun run lint && bun run format:check && bun run test
```

- `typecheck` fails in a fresh checkout until `next typegen` has written the route types.
- A green Vercel build proves little: `next.config.mjs` makes it skip type errors, and it runs no lint or tests.
- After you change a page or the table, also run `bun run test:e2e` (see `README.md`).

## Tools

Bun does everything it can here: packages, scripts, unit tests, lint, format and
type check. Its rules are in `bunfig.toml`. Reach for a Bun command before you add a tool.
