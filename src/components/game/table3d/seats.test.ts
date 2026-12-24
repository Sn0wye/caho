import { describe, expect, test } from 'bun:test';
import { Euler, Vector3 } from 'three';
import type { RoomPlayer } from '@/schemas';
import { arrangeSeats, handSlotPosition } from './seats';
import {
  flatPose,
  heldHandSlot,
  seatPoint,
  toSeats3D,
  type CardPose
} from './space';

// Table space: the centre is (0, 0), +x runs right and +y down the screen,
// toward seat 0 at the bottom.

const players = (...ids: string[]): RoomPlayer[] =>
  ids.map(id => ({
    id,
    username: id,
    avatarUrl: null,
    isHost: false,
    isReady: false,
    isActive: true,
    score: 0
  }));

const fourSeats = () =>
  toSeats3D(arrangeSeats(players('a', 'b', 'c', 'd')), 'b');

// Each seat's own right hand, sitting there and looking at the centre.
const RIGHT_OF = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 }
];

// Where a card's own axis points once posed, in world space.
function axisOf(pose: CardPose, axis: 'face' | 'top') {
  const local = axis === 'face' ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  return local.applyEuler(new Euler(...pose.rotation, 'YXZ'));
}

describe('seating', () => {
  test('goes clockwise from the bottom', () => {
    const bottomLeftTopRight = [
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 0, y: -1 },
      { x: 1, y: 0 }
    ];

    fourSeats().forEach(({ direction }, index) => {
      expect(direction.x).toBeCloseTo(bottomLeftTopRight[index].x);
      expect(direction.y).toBeCloseTo(bottomLeftTopRight[index].y);
    });
  });

  test('is the same on every client, whoever they saw join first', () => {
    const seen = (...ids: string[]) =>
      arrangeSeats(players(...ids)).map(({ player, color, position }) => ({
        id: player.id,
        color,
        position
      }));

    expect(seen('c', 'a', 'b')).toEqual(seen('a', 'b', 'c'));
  });

  test('marks only this Player’s seat, and turns every seat to the centre', () => {
    const seats = fourSeats();

    expect(seats.filter(seat => seat.isSelf).map(s => s.player.id)).toEqual([
      'b'
    ]);
    for (const { world, yaw } of seats) {
      const ahead = new Vector3(0, 0, 1).applyEuler(new Euler(0, yaw, 0));
      const toCentre = new Vector3(-world[0], 0, -world[2]).normalize();
      expect(ahead.distanceTo(toCentre)).toBeCloseTo(0);
    }
  });
});

describe('a Hand runs left to right as its owner sees it', () => {
  test('on the felt, where cursors point', () => {
    fourSeats().forEach((seat, index) => {
      const first = handSlotPosition(seat, 0, 10);
      const last = handSlotPosition(seat, 9, 10);
      const right = RIGHT_OF[index];
      const along = (last.x - first.x) * right.x + (last.y - first.y) * right.y;

      expect(along).toBeGreaterThan(0.1);
      expect((first.x + last.x) / 2).toBeCloseTo(seat.handPosition.x);
      expect((first.y + last.y) / 2).toBeCloseTo(seat.handPosition.y);
    });
  });

  test('in the standing fan, facing the owner and not the table', () => {
    fourSeats().forEach((seat, index) => {
      const first = heldHandSlot(seat, 0, 10, 4);
      const last = heldHandSlot(seat, 9, 10, 4);
      const right = RIGHT_OF[index];
      const along =
        (last.position[0] - first.position[0]) * right.x +
        (last.position[2] - first.position[2]) * right.y;
      const face = axisOf(first, 'face');

      expect(along).toBeGreaterThan(0.1);
      // Otherwise everyone could read everyone's cards.
      expect(
        face.x * seat.direction.x + face.z * seat.direction.y
      ).toBeGreaterThan(0.5);
    });
  });

  test('a spot to a seat’s side is on that Player’s right', () => {
    fourSeats().forEach((seat, index) => {
      const point = seatPoint(seat, 0, 0.5);

      expect(point.x).toBeCloseTo(RIGHT_OF[index].x * 0.5);
      expect(point.y).toBeCloseTo(RIGHT_OF[index].y * 0.5);
    });
  });
});

test.each([
  ['up', false, 1],
  ['down', true, -1]
])('a card lying face %s reads upright from its seat', (_, faceDown, up) => {
  for (const seat of fourSeats()) {
    const pose = flatPose({ x: 0.2, y: -0.1 }, seat.yaw, {
      faceDown,
      height: 0.01
    });
    const top = axisOf(pose, 'top');

    expect(pose.position).toEqual([0.2, 0.01, -0.1]);
    expect(axisOf(pose, 'face').y).toBeCloseTo(up);
    // Upright: the card's top edge points away from its reader.
    expect(top.x).toBeCloseTo(-seat.direction.x);
    expect(top.z).toBeCloseTo(-seat.direction.y);
  }
});
