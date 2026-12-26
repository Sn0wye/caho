import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { beforeEach, expect, mock, test } from 'bun:test';
import { inspect } from 'node:util';

const TOKEN = 'session-token';
const SECRET = 'proxy-secret';

let session: { value: string } | undefined;
const get = mock();

mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({
  cookies: async () => ({ get: () => session })
}));
mock.module('@/utils/server/api', () => ({ api: { get } }));

const { getUser } = await import('./server');

// The error axios throws, with the headers utils/server/api.ts adds.
function backendFailure(code: string, status?: number) {
  const config = {
    headers: {
      'Authorization': `Bearer ${TOKEN}`,
      'x-caho-proxy-secret': SECRET
    }
  } as unknown as InternalAxiosRequestConfig;
  const response = status
    ? { status, statusText: '', data: {}, headers: {}, config }
    : undefined;

  return new AxiosError('request failed', code, config, {}, response);
}

beforeEach(() => {
  session = { value: TOKEN };
  get.mockReset();
});

test('no user without a session cookie, and the backend is not asked', async () => {
  session = undefined;

  expect(await getUser()).toBeNull();
  expect(get).not.toHaveBeenCalled();
});

test('no user when the backend rejects the session', async () => {
  get.mockRejectedValue(backendFailure('ERR_BAD_REQUEST', 401));

  expect(await getUser()).toBeNull();
});

test.each([
  ['429', 'ERR_BAD_REQUEST', 429],
  ['500', 'ERR_BAD_RESPONSE', 500],
  ['ECONNRESET', 'ECONNRESET', undefined]
])(
  'a backend failure (%s) throws, without secrets',
  async (reason, code, status) => {
    get.mockRejectedValue(backendFailure(code, status));

    const error = await getUser().catch(thrown => thrown);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(reason);

    const logged = inspect(error, { depth: 10 });
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(SECRET);
  }
);
