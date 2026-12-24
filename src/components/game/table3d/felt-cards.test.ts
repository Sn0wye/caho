import { describe, expect, test } from 'bun:test';
import { feltCardAt, layoutFeltCards, pointOnCard } from './felt-cards';

// A Room holds 10 Players: one Judge and up to nine answers.
const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const JUDGE_ANGLES = [0, 45, 90, 180, 222];

// Just inside each corner, and the centre.
const SPOTS = [
  [0.01, 0.01],
  [0.99, 0.01],
  [0.01, 0.99],
  [0.99, 0.99],
  [0.5, 0.5]
];

describe('answers on the felt', () => {
  test('every spot of a card hits that card, so none overlap', () => {
    for (const count of COUNTS) {
      for (const turnDeg of JUDGE_ANGLES) {
        const cards = layoutFeltCards(count, turnDeg);
        expect(cards).toHaveLength(count);
        cards.forEach((card, index) => {
          for (const [u, v] of SPOTS) {
            expect(feltCardAt(cards, pointOnCard(card, u, v))).toBe(index);
          }
        });
      }
    }
  });

  test('they stay clear of the Hands, which start 0.74 from the centre', () => {
    for (const count of COUNTS) {
      for (const card of layoutFeltCards(count, 45)) {
        for (const [u, v] of SPOTS) {
          const { x, y } = pointOnCard(card, u, v);
          expect(Math.hypot(x, y)).toBeLessThan(0.74);
        }
      }
    }
  });

  test('they read left to right, top to bottom, from the Judge’s seat', () => {
    // Four answers: a row of three, then one centred below, nearer the Judge.
    const [first, , third, fourth] = layoutFeltCards(4, 0);
    expect(first.center.x).toBeLessThan(third.center.x);
    expect(first.center.y).toBeCloseTo(third.center.y);
    expect(fourth.center.x).toBeCloseTo(0);
    expect(fourth.center.y).toBeGreaterThan(first.center.y);

    // Seen from across the table, all of that turns around.
    const [farFirst, , farThird, farFourth] = layoutFeltCards(4, 180);
    expect(farFirst.center.x).toBeGreaterThan(farThird.center.x);
    expect(farFourth.center.y).toBeLessThan(farFirst.center.y);
  });

  test('the felt around and between them hits nothing', () => {
    const cards = layoutFeltCards(2, 0);

    expect(feltCardAt(cards, { x: 0, y: 0 })).toBeNull();
    expect(feltCardAt(cards, { x: 0.9, y: 0 })).toBeNull();
    expect(feltCardAt([], { x: 0, y: 0 })).toBeNull();
  });
});
