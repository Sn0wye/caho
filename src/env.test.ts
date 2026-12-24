import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEPLOYED = {
  NODE_ENV: 'production',
  VERCEL_ENV: 'production',
  NEXT_PUBLIC_BACKEND_URL: 'https://api.example.com',
  NEXT_PUBLIC_WEBSOCKET_URL: 'wss://api.example.com'
};

// Loads env.mjs in a process of its own, as next.config.mjs does at build time:
// it validates once, on import. Run outside the repo so no local .env leaks in.
function load(vars: Record<string, string | undefined>) {
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'env.mjs')],
    { cwd: tmpdir(), env: vars as NodeJS.ProcessEnv, encoding: 'utf8' }
  );
  return { isValid: status === 0, stderr };
}

describe('production deploy', () => {
  test('accepts the deployed backend', () => {
    expect(load(DEPLOYED)).toEqual({ isValid: true, stderr: '' });
  });

  test.each([
    ['NEXT_PUBLIC_BACKEND_URL', 'http://localhost:3333'],
    ['NEXT_PUBLIC_BACKEND_URL', 'http://127.0.0.1:3333'],
    ['NEXT_PUBLIC_WEBSOCKET_URL', 'ws://localhost:3333']
  ])('refuses %s=%s', (name, url) => {
    const { isValid, stderr } = load({ ...DEPLOYED, [name]: url });

    expect(isValid).toBe(false);
    expect(stderr).toContain(name);
    expect(stderr).toContain('not localhost');
  });
});

test('localhost is fine outside production', () => {
  const { isValid } = load({
    ...DEPLOYED,
    VERCEL_ENV: 'preview',
    NEXT_PUBLIC_BACKEND_URL: 'http://localhost:3333',
    NEXT_PUBLIC_WEBSOCKET_URL: 'ws://localhost:3333'
  });

  expect(isValid).toBe(true);
});

test('a missing backend URL fails', () => {
  const { isValid, stderr } = load({
    ...DEPLOYED,
    NEXT_PUBLIC_BACKEND_URL: undefined
  });

  expect(isValid).toBe(false);
  expect(stderr).toContain('NEXT_PUBLIC_BACKEND_URL');
});

test('the proxy secret is optional, but never short', () => {
  const withSecret = (secret: string) =>
    load({ ...DEPLOYED, BACKEND_PROXY_SECRET: secret }).isValid;

  expect(withSecret('')).toBe(true);
  expect(withSecret('x'.repeat(31))).toBe(false);
  expect(withSecret('x'.repeat(32))).toBe(true);
});
