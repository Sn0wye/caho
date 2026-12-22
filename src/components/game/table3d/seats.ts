import type { CursorPosition } from '@/contracts';
import type { RoomPlayer } from '@/schemas';

// Seat colours tie a cursor to its Player's seat.
const SEAT_COLORS = [
  '#e5c443',
  '#5c8bd6',
  '#ffa0f0',
  '#66ccbe',
  '#f1924c',
  '#c086ea',
  '#d1757e',
  '#8465cb'
];

// Seats sit just past the rim, and each Hand just inside it, in table units.
const SEAT_DISTANCE = 1.2;
const HAND_DISTANCE = 0.8;

// How far apart the overlapping cards of a Hand sit.
const HAND_CARD_STEP = 0.052;

export type TableSeat = {
  player: RoomPlayer;
  color: string;
  position: CursorPosition;
  // Centre of the Player's face-down Hand on the felt.
  handPosition: CursorPosition;
  // Turns a card on the felt to face this seat.
  facingDeg: number;
};

/**
 * Seats every Player evenly around the table: seat 0 at the bottom, going
 * clockwise, in the same order on every client (by id, since the Players list
 * grows in arrival order per client).
 *
 * @example
 * const seats = arrangeSeats(players);
 */
export function arrangeSeats(players: RoomPlayer[]): TableSeat[] {
  const ordered = [...players].sort((a, b) => a.id.localeCompare(b.id));
  return ordered.map((player, index) => {
    const angle = (2 * Math.PI * index) / ordered.length;
    return {
      player,
      color: SEAT_COLORS[index % SEAT_COLORS.length],
      position: pointAt(angle, SEAT_DISTANCE),
      handPosition: pointAt(angle, HAND_DISTANCE),
      facingDeg: (angle * 180) / Math.PI
    };
  });
}

function pointAt(angle: number, distance: number): CursorPosition {
  return { x: -Math.sin(angle) * distance, y: Math.cos(angle) * distance };
}

/**
 * Where card `slot` of a `size`-card Hand lies on the felt, in table space: the
 * Hand runs left to right as its owner sees it, centred on `handPosition`.
 *
 * @example
 * handSlotPosition(seat, 0, 10); // the owner's leftmost card
 */
export function handSlotPosition(
  seat: TableSeat,
  slot: number,
  size: number
): CursorPosition {
  // facingDeg is the seat's angle, so the Hand's left-to-right runs along it.
  const angle = (seat.facingDeg * Math.PI) / 180;
  const offset = (slot - (size - 1) / 2) * HAND_CARD_STEP;
  return {
    x: seat.handPosition.x + Math.cos(angle) * offset,
    y: seat.handPosition.y + Math.sin(angle) * offset
  };
}
