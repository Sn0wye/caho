import { expect, test } from 'bun:test';
import { CursorStore } from './cursor-store';

function watched() {
  const store = new CursorStore();
  const seen = { count: 0 };
  const unsubscribe = store.subscribe(() => {
    seen.count += 1;
  });
  return { store, seen, unsubscribe };
}

// useSyncExternalStore compares snapshots by identity: a stable one that
// changes on every read loops forever, a mutated one never re-renders.
test('the snapshot changes identity only when a cursor does', () => {
  const { store } = watched();
  store.move('ana', { x: 0, y: 0 });
  const before = store.snapshot();

  expect(store.snapshot()).toBe(before);

  store.move('ana', { x: 1, y: 0.5 });

  expect(store.snapshot()).not.toBe(before);
  expect(before.get('ana')).toEqual({ x: 0, y: 0 });
  expect(store.snapshot().get('ana')).toEqual({ x: 1, y: 0.5 });
});

test('removing a cursor leaves the others and notifies once', () => {
  const { store, seen } = watched();
  store.move('ana', { x: 0, y: 0 });
  store.move('bia', { x: 1, y: 1 });
  store.remove('ana');
  store.remove('ana');

  expect([...store.snapshot().keys()]).toEqual(['bia']);
  expect(seen.count).toBe(3);
});

test('an unsubscribed listener is not called', () => {
  const { store, seen, unsubscribe } = watched();
  unsubscribe();
  store.move('ana', { x: 0, y: 0 });

  expect(seen.count).toBe(0);
});
