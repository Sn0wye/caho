import { expect, test } from 'bun:test';
import { isAllowedAvatarUrl } from './avatar-hosts.mjs';

test.each([
  'https://avatars.githubusercontent.com/u/1?v=4',
  'https://lh3.googleusercontent.com/a/photo=s96-c'
])('accepts %s', url => {
  expect(isAllowedAvatarUrl(url)).toBe(true);
});

// Each of these would put an image we don't control in front of every Player.
test.each([
  'https://evilgoogleusercontent.com/a/photo',
  // Anyone can host any image here, and the CSP uses the same list.
  'https://raw.githubusercontent.com/evil/repo/main/a.png',
  // An allowed host everywhere but as the host.
  'https://avatars.githubusercontent.com@avatars.githubusercontent.com.evil.example/?x=avatars.githubusercontent.com'
])('rejects "%s"', url => {
  expect(isAllowedAvatarUrl(url)).toBe(false);
});
