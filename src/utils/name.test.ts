import { expect, test } from 'bun:test';
import { getUsernameInitials } from './name';

test.each([
  ['duda', 'D'],
  ['Ana Banana', 'AB'],
  ['caio do grau', 'CD'],
  ['érica', 'É'],
  // Usernames aren't trimmed at sign-up.
  ['  Ana  Banana ', 'AB'],
  // An emoji is two UTF-16 units; half of one draws as "�".
  ['🔥 Fogo', '🔥F'],
  ['', '']
])('initials of "%s" are "%s"', (username, initials) => {
  expect(getUsernameInitials(username)).toBe(initials);
});
