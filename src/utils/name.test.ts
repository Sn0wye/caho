import { expect, test } from 'bun:test';
import { getUsernameInitials } from './name';

test.each([
  // Usernames aren't trimmed at sign-up. An emoji is two UTF-16 units; half of
  // one draws as "�".
  ['  🔥fogo  érica grau ', '🔥É'],
  ['duda', 'D'],
  ['  ', '']
])('initials of "%s" are "%s"', (username, initials) => {
  expect(getUsernameInitials(username)).toBe(initials);
});
