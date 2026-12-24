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
starts the dev server there if nothing is running. Set `E2E_BASE_URL` to test a
deployed build instead, as CI does with each commit's Vercel deployment.
