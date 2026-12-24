import { expect, test } from 'bun:test';
import { isAllowedAvatarUrl } from './avatar-hosts.mjs';

test.each([
  'https://avatars.githubusercontent.com/u/1?v=4',
  'https://lh3.googleusercontent.com/a/photo=s96-c'
])('accepts %s', url => {
  expect(isAllowedAvatarUrl(url)).toBe(true);
});

// Each of these would hand every Player's IP to someone else's server.
test.each([
  'https://evil.example/avatar.png',
  'https://avatars.githubusercontent.com.evil.example/u/1',
  'https://evilgoogleusercontent.com/a/photo',
  'https://evil.example/?x=avatars.githubusercontent.com',
  'https://avatars.githubusercontent.com@evil.example/u/1',
  'https://raw.githubusercontent.com/evil/repo/main/a.png',
  'http://avatars.githubusercontent.com/u/1',
  'javascript:alert(1)',
  'avatars.githubusercontent.com/u/1',
  ''
])('rejects "%s"', url => {
  expect(isAllowedAvatarUrl(url)).toBe(false);
});
