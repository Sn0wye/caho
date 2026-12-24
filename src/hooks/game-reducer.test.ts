import { describe, expect, test } from 'bun:test';
import type { RoomEvent } from '@/contracts';
import {
  makeAnswer,
  makeBlack,
  makePlayer,
  makeResync,
  makeRoom,
  makeRound,
  makeWhite
} from './game-fixtures';
import {
  type GameAction,
  gameReducer,
  type GameState,
  roundFromSnapshot
} from './game-reducer';

function makeState(overrides: Partial<GameState> = {}): GameState {
  const { room, players, hand, round } = makeResync();
  return {
    room,
    players,
    hand,
    selectedCardIds: [],
    playedCards: [],
    round: roundFromSnapshot(round),
    lastResult: null,
    ranking: null,
    ...overrides
  };
}

// Runs actions in order. States are frozen: React relies on the reducer never
// mutating the one it was given.
function run(state: GameState, ...actions: GameAction[]): GameState {
  return actions.reduce(
    (current, action) => gameReducer(deepFreeze(current), action),
    state
  );
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const event = (roomEvent: RoomEvent): GameAction => ({
  type: 'event',
  event: roomEvent
});
const select = (cardId: string): GameAction => ({
  type: 'select-card',
  cardId
});
const roundStart = (roundNumber: number, judgeId: string, pick = 1) =>
  event({
    event: 'room.round-start',
    payload: { roundNumber, judgeId, blackCard: makeBlack(pick) }
  });

const scores = (state: GameState) =>
  Object.fromEntries(state.players.map(({ id, score }) => [id, score]));

describe('players', () => {
  test('a Player who rejoins is updated, not duplicated', () => {
    const state = run(
      makeState({
        players: [makePlayer('ana'), makePlayer('bia', { isActive: false })]
      }),
      event({
        event: 'room.player-joined',
        payload: makePlayer('bia', { isActive: true })
      })
    );

    expect(state.players.map(p => [p.id, p.isActive])).toEqual([
      ['ana', true],
      ['bia', true]
    ]);
  });

  test('a Host hand-over leaves exactly one Host', () => {
    const state = run(
      makeState(),
      event({
        event: 'room.player-update',
        payload: makePlayer('caio', { isHost: true })
      })
    );

    expect(state.players.filter(p => p.isHost).map(p => p.id)).toEqual([
      'caio'
    ]);
    expect(state.room.hostId).toBe('caio');
  });

  test('a Player who leaves is removed', () => {
    const state = run(
      makeState(),
      event({ event: 'room.player-left', payload: { id: 'bia' } })
    );

    expect(state.players.map(p => p.id)).toEqual(['ana', 'caio']);
  });
});

describe('picking cards', () => {
  test('nothing can be picked before the first Round', () => {
    expect(
      run(makeState({ round: null }), select('w1')).selectedCardIds
    ).toEqual([]);
  });

  test('the same card cannot fill two blanks', () => {
    const state = run(
      makeState({
        round: roundFromSnapshot(makeRound({ blackCard: makeBlack(2) }))
      }),
      select('w1'),
      select('w1')
    );

    expect(state.selectedCardIds).toEqual(['w1']);
  });

  test('taking a card back frees its place', () => {
    const state = run(
      makeState(),
      select('w1'),
      { type: 'unselect-card', cardId: 'w1' },
      select('w2')
    );

    expect(state.selectedCardIds).toEqual(['w2']);
  });

  test('a refilled Hand drops only the picks that left it', () => {
    const state = run(makeState({ selectedCardIds: ['w1', 'w2'] }), {
      type: 'event',
      event: {
        event: 'player.cards-drawn',
        payload: [makeWhite('w2'), makeWhite('w9')]
      }
    });

    expect(state.hand.map(card => card.id)).toEqual(['w2', 'w9']);
    expect(state.selectedCardIds).toEqual(['w2']);
  });
});

describe('rounds', () => {
  test('a new Round clears what the last one left behind', () => {
    const state = run(
      makeState({
        room: makeRoom({ status: 'LOBBY', round: 1 }),
        players: [
          makePlayer('ana'),
          makePlayer('bia', { isReady: true, score: 2 }),
          makePlayer('caio', { isReady: true })
        ],
        selectedCardIds: ['w1'],
        playedCards: [makeWhite('w7')],
        round: roundFromSnapshot(
          makeRound({
            status: 'COMPLETE',
            playDeadline: new Date(),
            judgeDeadline: new Date(),
            roundPlayedCards: [makeAnswer('bia', [makeWhite('w7')])]
          })
        )
      }),
      roundStart(2, 'bia', 2)
    );

    expect(state.players.every(p => !p.isReady)).toBe(true);
    expect(scores(state)).toEqual({ ana: 0, bia: 2, caio: 0 });
    expect(state.selectedCardIds).toEqual([]);
    expect(state.playedCards).toEqual([]);
    expect(state.round).toEqual({
      number: 2,
      status: 'PLAYING',
      judgeId: 'bia',
      blackCard: makeBlack(2),
      playedCards: [],
      playDeadline: null,
      judgeDeadline: null
    });
    expect(state.room).toMatchObject({
      status: 'IN_PROGRESS',
      round: 2,
      judgeId: 'bia'
    });
  });

  test('a late event from an earlier Round does not open judging', () => {
    const state = run(
      makeState(),
      roundStart(2, 'bia'),
      event({
        event: 'room.time-to-judge',
        payload: {
          roundNumber: 1,
          roundPlayedCards: [makeAnswer('bia', [makeWhite('w7')])]
        }
      })
    );

    expect(state.round?.status).toBe('PLAYING');
    expect(state.round?.playedCards).toEqual([]);
  });

  test('deadlines load for the current Round only', () => {
    const playDeadline = new Date('2026-01-01T12:01:30Z');
    const deadlines = (roundNumber: number): GameAction => ({
      type: 'deadlines',
      snapshot: makeRound({
        roundNumber,
        // axios doesn't revive dates: on the wire they are ISO strings.
        playDeadline: playDeadline.toISOString() as unknown as Date
      })
    });

    expect(run(makeState(), deadlines(1)).round?.playDeadline).toEqual(
      playDeadline
    );
    expect(run(makeState(), deadlines(2)).round?.playDeadline).toBeNull();
  });
});

describe('results', () => {
  const winner = makeAnswer('bia', [makeWhite('w7')]);
  const picked = event({
    event: 'room.round-end',
    payload: {
      roundNumber: 1,
      winner,
      winnerId: 'bia',
      newScore: 3,
      reason: 'picked'
    }
  });

  test('an aborted Round scores nobody', () => {
    const state = run(
      makeState(),
      event({
        event: 'room.round-end',
        payload: {
          roundNumber: 1,
          winner: null,
          winnerId: null,
          newScore: null,
          reason: 'aborted'
        }
      })
    );

    expect(scores(state)).toEqual({ ana: 0, bia: 0, caio: 0 });
    expect(state.round?.status).toBe('ABORTED');
    expect(state.lastResult?.reason).toBe('aborted');
  });

  test('a late result scores without ending the Round in play', () => {
    const state = run(makeState(), roundStart(2, 'bia'), picked);

    expect(scores(state)).toEqual({ ana: 0, bia: 3, caio: 0 });
    expect(state.round).toMatchObject({ number: 2, status: 'PLAYING' });
    // Round 2's card would make a wrong sentence with round 1's answer.
    expect(state.lastResult?.blackCard).toBeNull();
  });

  test('a new game drops the old ranking', () => {
    const state = run(
      makeState({ room: makeRoom({ status: 'FINISHED' }), ranking: [] }),
      event({
        event: 'room.started',
        payload: { room: makeRoom(), players: [makePlayer('ana')] }
      })
    );

    expect(state.ranking).toBeNull();
    expect(state.room.status).toBe('IN_PROGRESS');
  });
});

describe('resync after a reconnect', () => {
  test('keeps the picks when the Round is still the same', () => {
    const state = run(makeState(), select('w2'), {
      type: 'resync',
      data: makeResync()
    });

    expect(state.selectedCardIds).toEqual(['w2']);
  });

  test('drops picks and plays from a Round that ended while offline', () => {
    const state = run(
      makeState({
        selectedCardIds: ['w1', 'w2'],
        playedCards: [makeWhite('w7')],
        round: roundFromSnapshot(makeRound({ blackCard: makeBlack(2) }))
      }),
      {
        type: 'resync',
        data: makeResync({ round: makeRound({ roundNumber: 2 }) })
      }
    );

    expect(state.selectedCardIds).toEqual([]);
    expect(state.playedCards).toEqual([]);
  });
});

test('cursor events leave the state untouched, so nothing re-renders', () => {
  const state = makeState();

  expect(
    run(
      state,
      event({
        event: 'room.cursor-move',
        payload: { playerId: 'bia', x: 0, y: 0 }
      })
    )
  ).toBe(state);
});
