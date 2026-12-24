import type { RoomResync } from '@/utils/game-api';
import type {
  BlackCard,
  RoomPlayer,
  RoundPlayedCard,
  RoundSnapshot,
  SanitizedRoom,
  WhiteCard
} from '@/schemas';

// Test data for the game state: a three-Player Room, in the backend's shapes.

const AT = new Date('2026-01-01T12:00:00Z');

export function makePlayer(
  id: string,
  overrides: Partial<RoomPlayer> = {}
): RoomPlayer {
  return {
    id,
    username: id,
    avatarUrl: null,
    isHost: false,
    isReady: false,
    isActive: true,
    score: 0,
    ...overrides
  };
}

export function makeRoom(
  overrides: Partial<SanitizedRoom> = {}
): SanitizedRoom {
  return {
    id: 'room',
    code: 'ABC123',
    maxPlayers: 8,
    maxPoints: 5,
    status: 'IN_PROGRESS',
    hostId: 'ana',
    hasPassword: false,
    prevJudgeId: null,
    judgeId: 'ana',
    round: 1,
    pickedWhiteCards: [],
    pickedBlackCards: [],
    currentBlackCardId: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides
  };
}

export function makeWhite(id: string, text = id): WhiteCard {
  return { id, text, packId: 'pack' };
}

export function makeBlack(pick: number, text = `pick ${pick}`): BlackCard {
  return { text, pick, packId: 'pack' };
}

export function makeAnswer(
  playerId: string,
  whiteCards: WhiteCard[]
): RoundPlayedCard {
  return {
    id: `answer-${playerId}`,
    roundId: 'round',
    player: { id: playerId, username: playerId, avatarUrl: null },
    whiteCards,
    createdAt: AT,
    updatedAt: AT
  };
}

export function makeRound(
  overrides: Partial<RoundSnapshot> = {}
): RoundSnapshot {
  return {
    roundNumber: 1,
    status: 'PLAYING',
    judgeId: 'ana',
    playDeadline: null,
    judgeDeadline: null,
    blackCard: makeBlack(1),
    roundPlayedCards: [],
    ...overrides
  };
}

// Ana hosts and judges round 1; Bia and Caio answer.
export function makeResync(overrides: Partial<RoomResync> = {}): RoomResync {
  return {
    room: makeRoom(),
    players: [
      makePlayer('ana', { isHost: true }),
      makePlayer('bia'),
      makePlayer('caio')
    ],
    hand: ['w1', 'w2', 'w3', 'w4'].map(id => makeWhite(id)),
    round: makeRound(),
    ...overrides
  };
}
