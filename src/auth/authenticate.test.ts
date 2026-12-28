import { expect, mock, test } from 'bun:test';

const setCookie = ['auth_session=secret-token; Max-Age=60'];
const storeBackendSession = mock();

mock.module('server-only', () => ({}));
mock.module('./session-cookie', () => ({ storeBackendSession }));
mock.module('@/utils/server/api', () => ({
  api: {
    post: async () => ({
      headers: { 'set-cookie': setCookie },
      data: { id: '1', username: 'ana', token: 'secret-token' }
    })
  }
}));

// The error helper it imports reads the backend URLs, never called here.
process.env.SKIP_ENV_VALIDATION = '1';
const { authenticate } = await import('./authenticate');

test('signing in stores the session and returns only the username', async () => {
  const result = await authenticate('/auth/sign-in', {
    username: 'ana',
    password: 'password'
  });

  expect(storeBackendSession).toHaveBeenCalledWith(setCookie);
  // Everything returned here reaches the browser.
  expect(result).toEqual({ ok: true, username: 'ana' });
});
