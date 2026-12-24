import { describe, expect, test } from 'bun:test';
import { Vector3 } from 'three';
import { layoutFeltCards, pointOnCard } from '../felt-cards';
import { CARD_HEIGHT, CARD_WIDTH, flatPose } from '../space';
import {
  answerPose,
  fromCardPose,
  makeTarget,
  propUp,
  rectUV,
  type Target
} from './poses';

const JUDGE_ANGLES = [0, 90, 222];

// The world position of a spot on a posed card; ±1 are its edges.
function spotOn(target: Target, right: number, up: number) {
  return new Vector3((right * CARD_WIDTH) / 2, (up * CARD_HEIGHT) / 2, 0)
    .multiplyScalar(target.scale)
    .applyQuaternion(target.quaternion)
    .add(target.position);
}

describe('an answer on its felt rect', () => {
  test('a single card fills the rect, corner to corner', () => {
    for (const turnDeg of JUDGE_ANGLES) {
      for (const rect of layoutFeltCards(5, turnDeg)) {
        const target = answerPose(makeTarget(), rect, 0, 1, false);
        // (u, v) run from the top left as the Judge reads it, so this also
        // checks the card isn't upside down for them.
        for (const [u, v] of [
          [0, 0],
          [1, 0],
          [1, 1]
        ]) {
          const corner = spotOn(target, u * 2 - 1, 1 - v * 2);
          const expected = pointOnCard(rect, u, v);
          expect(corner.x).toBeCloseTo(expected.x);
          expect(corner.z).toBeCloseTo(expected.y);
        }
      }
    }
  });

  test('the cards of a longer answer stay inside it, first at the top left', () => {
    const [rect] = layoutFeltCards(1, 0);
    for (const count of [2, 3]) {
      const targets = Array.from({ length: count }, (_, index) =>
        answerPose(makeTarget(), rect, index, count, false)
      );
      for (const target of targets) {
        for (const right of [-1, 1]) {
          for (const up of [-1, 1]) {
            const { x, z } = spotOn(target, right, up);
            expect(Math.abs(x)).toBeLessThanOrEqual(rect.width / 2 + 1e-9);
            expect(Math.abs(z)).toBeLessThanOrEqual(rect.height / 2 + 1e-9);
          }
        }
      }
      targets.slice(1).forEach((target, index) => {
        expect(target.position.x).toBeGreaterThan(targets[index].position.x);
        expect(target.position.z).toBeGreaterThan(targets[index].position.z);
        // Later cards lie on top.
        expect(target.position.y).toBeGreaterThan(targets[index].position.y);
      });
    }
  });

  test('lifting it only moves it up', () => {
    const [rect] = layoutFeltCards(3, 90);
    const resting = answerPose(makeTarget(), rect, 0, 1, false);
    const lifted = answerPose(makeTarget(), rect, 0, 1, true);

    expect(lifted.position.y).toBeGreaterThan(resting.position.y);
    expect(lifted.position.x).toBe(resting.position.x);
    expect(lifted.position.z).toBe(resting.position.z);
    expect(lifted.quaternion.equals(resting.quaternion)).toBe(true);
  });

  test('a cursor over it maps back to the same spot of its text', () => {
    for (const turnDeg of JUDGE_ANGLES) {
      for (const rect of layoutFeltCards(4, turnDeg)) {
        const { u, v } = rectUV(rect, pointOnCard(rect, 0.3, 0.8));
        expect(u).toBeCloseTo(0.3);
        expect(v).toBeCloseTo(0.8);
      }
    }
    const [rect] = layoutFeltCards(1, 0);
    expect(rectUV(rect, { x: 5, y: -5 })).toEqual({ u: 1, v: 0 });
  });
});

test('propping a card up keeps its near edge on the felt', () => {
  const lay = () =>
    fromCardPose(makeTarget(), flatPose({ x: 0.1, y: 0.4 }, Math.PI), 1.45);
  const flat = lay();
  const propped = propUp(lay(), 0.3);

  expect(spotOn(propped, 0, -1).distanceTo(spotOn(flat, 0, -1))).toBeCloseTo(0);
  // The far edge rises by height × sin(angle).
  expect(spotOn(propped, 0, 1).y).toBeCloseTo(0.285 * 1.45 * Math.sin(0.3));
});
