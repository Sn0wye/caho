import { expect, test } from 'bun:test';
import { getPathAfterAuth } from './room-invite';

test('signing in from a room link goes to the Room', () => {
  expect(getPathAfterAuth('?room=ABC123')).toBe('/room/ABC123');
});

test.each([
  '',
  '?room=',
  '?room=//evil.example',
  '?room=https://evil.example',
  '?room=../settings',
  '?room=abc123',
  '?room=ABC1234',
  '?room=//evil.example&room=ABC123'
])('signing in with %p goes to the dashboard', search => {
  expect(getPathAfterAuth(search)).toBe('/dashboard');
});
