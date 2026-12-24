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
  gameReducer,
  rankingFromPlayers,
  roundFromSnapshot,
  type GameAction,
  type GameState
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
  test('a new Player is added at the end', () => {
    const state = run(
      makeState(),
      event({ event: 'room.player-joined', payload: makePlayer('duda') })
    );

    expect(state.players.map(p => p.id)).toEqual([
      'ana',
      'bia',
      'caio',
      'duda'
    ]);
  });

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

  test('an update to someone else keeps the Host', () => {
    const state = run(
      makeState(),
      event({
        event: 'room.player-update',
        payload: makePlayer('bia', { isReady: true })
      })
    );

    expect(state.players.filter(p => p.isHost).map(p => p.id)).toEqual(['ana']);
    expect(state.room.hostId).toBe('ana');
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
  test('keeps the order picked, up to what the Black Card asks', () => {
    const state = run(
      makeState({
        round: roundFromSnapshot(makeRound({ blackCard: makeBlack(2) }))
      }),
      select('w3'),
      select('w1'),
      select('w2')
    );

    expect(state.selectedCardIds).toEqual(['w3', 'w1']);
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

  test('nothing can be picked before the first Round', () => {
    expect(
      run(makeState({ round: null }), select('w1')).selectedCardIds
    ).toEqual([]);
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

  test('judging opens with every answer', () => {
    const answers = [
      makeAnswer('bia', [makeWhite('w7')]),
      makeAnswer('caio', [makeWhite('w8')])
    ];
    const state = run(
      makeState(),
      event({
        event: 'room.time-to-judge',
        payload: { roundNumber: 1, roundPlayedCards: answers }
      })
    );

    expect(state.round?.status).toBe('JUDGING');
    expect(state.round?.playedCards).toEqual(answers);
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

  test('only the winner gets the new score', () => {
    const state = run(makeState(), picked);

    expect(scores(state)).toEqual({ ana: 0, bia: 3, caio: 0 });
    expect(state.round?.status).toBe('COMPLETE');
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

  test('the result keeps its Black Card once the next Round starts', () => {
    const state = run(
      makeState({
        round: roundFromSnapshot(
          makeRound({ blackCard: makeBlack(1, 'O que acabou? ___.') })
        )
      }),
      picked,
      roundStart(2, 'bia')
    );

    expect(state.lastResult?.blackCard?.text).toBe('O que acabou? ___.');
    expect(state.lastResult?.winner).toEqual(winner);
  });

  test('a late result scores without ending the Round in play', () => {
    const state = run(makeState(), roundStart(2, 'bia'), picked);

    expect(scores(state)).toEqual({ ana: 0, bia: 3, caio: 0 });
    expect(state.round).toMatchObject({ number: 2, status: 'PLAYING' });
    // Round 2's card would make a wrong sentence with round 1's answer.
    expect(state.lastResult?.blackCard).toBeNull();
  });

  test('the game ends with the ranking the backend sent', () => {
    const ranking = [
      { id: 'bia', username: 'bia', avatarUrl: null, score: 5 },
      { id: 'ana', username: 'ana', avatarUrl: null, score: 1 }
    ];
    const state = run(
      makeState(),
      event({ event: 'room.game-end', payload: ranking })
    );

    expect(state.room.status).toBe('FINISHED');
    expect(state.ranking).toEqual(ranking);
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

  test('a ranking rebuilt from Players goes from most to fewest points', () => {
    const ranking = rankingFromPlayers([
      makePlayer('ana', { score: 1 }),
      makePlayer('bia', { score: 5 }),
      makePlayer('caio', { score: 3 })
    ]);

    expect(ranking.map(({ id, score }) => [id, score])).toEqual([
      ['bia', 5],
      ['caio', 3],
      ['ana', 1]
    ]);
  });
});

describe('resync after a reconnect', () => {
  test('catches up on everything missed', () => {
    const data = makeResync({
      room: makeRoom({ round: 3, judgeId: 'caio' }),
      players: [makePlayer('ana', { score: 2 }), makePlayer('caio')],
      hand: [makeWhite('w9')],
      round: makeRound({ roundNumber: 3, judgeId: 'caio', status: 'JUDGING' })
    });
    const state = run(makeState(), { type: 'resync', data });

    expect(state.room).toEqual(data.room);
    expect(state.players).toEqual(data.players);
    expect(state.hand).toEqual(data.hand);
    expect(state.round).toMatchObject({
      number: 3,
      judgeId: 'caio',
      status: 'JUDGING'
    });
  });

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

  test('rebuilds the ranking when the game ended while offline', () => {
    const state = run(makeState(), {
      type: 'resync',
      data: makeResync({
        room: makeRoom({ status: 'FINISHED' }),
        players: [
          makePlayer('ana', { score: 1 }),
          makePlayer('bia', { score: 5 })
        ]
      })
    });

    expect(state.ranking?.map(({ id }) => id)).toEqual(['bia', 'ana']);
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
