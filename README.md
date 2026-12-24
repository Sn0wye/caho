# CAHO

Cards against humanity online!

## Development

Requires [Bun](https://bun.com) 1.5+.

```sh
cp .env.example .env
bun install
bun dev
```

## E2E tests

`bun run test:e2e` drives your installed Chrome against `localhost:3210`, and
starts the dev server there if nothing is running. CI makes a production build on
the runner and tests that. To do the same here, with the variables of `.env` set:

```sh
bun run build
CI=1 bun run test:e2e
```

Set `E2E_BASE_URL` to test a deployed build instead.
