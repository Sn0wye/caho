import { expect, test } from 'bun:test';
import { handAim, handLayout, handSlotAt } from './aims';
import type { FrameContext } from './entity';
import { makeTarget } from './poses';

const FOV = 38;
// The narrowest screen, where cards overlap most, and the widest, where they
// sit a set distance apart.
const SCREENS = [
  ['phone', 9 / 19.5],
  ['ultrawide', 21 / 9]
] as const;

// Where the resting fan draws each card, left to right.
function drawnCentres(aspect: number, size: number) {
  const ctx = {
    camera: { fov: FOV, aspect },
    hoveredHandSlot: null
  } as unknown as FrameContext;
  return Array.from({ length: size }, (_, slot) => {
    const target = makeTarget();
    handAim(slot, size, 'play')(ctx, target);
    return target.position.x;
  });
}

test.each(SCREENS)('the whole Hand fits the width of a %s', (_, aspect) => {
  for (const size of [1, 5, 10]) {
    const { halfWidth, cardWidth } = handLayout(FOV, aspect, size);
    const centres = drawnCentres(aspect, size);

    expect(centres[0] - cardWidth / 2).toBeGreaterThan(-halfWidth);
    expect(centres[size - 1] + cardWidth / 2).toBeLessThan(halfWidth);
  }
});

// Up to where the next card covers it.
test.each(SCREENS)('pointing at a card on a %s hits that card', (_, aspect) => {
  for (const size of [1, 5, 10]) {
    const layout = handLayout(FOV, aspect, size);
    const centres = drawnCentres(aspect, size);

    centres.forEach((centre, slot) => {
      const left = centre - layout.cardWidth / 2;
      // Each card covers the right side of the one before it, so what shows of
      // it runs from its left edge to the next card's.
      const nextLeft =
        slot === size - 1
          ? centre + layout.cardWidth / 2
          : centres[slot + 1] - layout.cardWidth / 2;
      for (const share of [0.05, 0.5, 0.95]) {
        const x = left + (nextLeft - left) * share;
        expect(handSlotAt(layout, x, size)).toBe(slot);
      }
    });
  }
});
