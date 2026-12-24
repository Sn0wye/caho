import { describe, expect, test } from 'bun:test';
import type { RoomResync } from '@/utils/game-api';
import { CursorStore } from './cursor-store';
import {
  makeBlack,
  makePlayer,
  makeResync,
  makeRoom,
  makeRound,
  makeWhite
} from './game-fixtures';
import { gameReducer } from './game-reducer';

// Importing the provider reads the backend URLs, which these tests never call.
process.env.SKIP_ENV_VALIDATION = '1';
const { deriveGameContext, initGameState } = await import('./game');

// What `userId` sees in a Room after picking `picks`.
function view(userId: string, data: RoomResync, picks: string[] = []) {
  const state = picks.reduce(
    (current, cardId) => gameReducer(current, { type: 'select-card', cardId }),
    initGameState(data)
  );
  const unused = async () => {};
  return deriveGameContext(state, userId, {
    actions: {
      toggleReady: unused,
      startGame: unused,
      playCards: unused,
      pickWinner: unused
    },
    connection: 'open',
    cursors: new CursorStore(),
    sendCursor: () => {},
    dispatch: () => {}
  });
}

describe('what a Player sees', () => {
  test('only the Round’s Judge is the Judge', () => {
    // The Round wins over the Room, whose judgeId can lag behind.
    const data = makeResync({
      room: makeRoom({ judgeId: 'ana' }),
      round: makeRound({ judgeId: 'bia' })
    });

    expect(view('bia', data).isJudge).toBe(true);
    expect(view('ana', data).isJudge).toBe(false);
  });

  test('ready means "played" mid-game, but not in the lobby', () => {
    const players = [makePlayer('ana'), makePlayer('bia', { isReady: true })];
    const inLobby = makeResync({
      room: makeRoom({ status: 'LOBBY', judgeId: null }),
      players,
      round: null
    });

    expect(view('bia', makeResync({ players })).hasPlayed).toBe(true);
    expect(view('ana', makeResync({ players })).hasPlayed).toBe(false);
    expect(view('bia', inLobby).hasPlayed).toBe(false);
  });

  test('an answer is complete only with every blank filled', () => {
    const data = makeResync({ round: makeRound({ blackCard: makeBlack(2) }) });

    expect(view('bia', data).isSelectionComplete).toBe(false);
    expect(view('bia', data, ['w3']).isSelectionComplete).toBe(false);
    expect(view('bia', data, ['w3', 'w1']).isSelectionComplete).toBe(true);
    expect(view('bia', makeResync({ round: null })).isSelectionComplete).toBe(
      false
    );
  });

  test('picked cards leave the Hand and keep the order picked', () => {
    const data = makeResync({
      hand: [makeWhite('w1', 'c'), makeWhite('w2', 'b'), makeWhite('w3', 'a')],
      round: makeRound({ blackCard: makeBlack(2) })
    });
    const { selectedCards, visibleHand } = view('bia', data, ['w3', 'w1']);

    expect(selectedCards.map(card => card.id)).toEqual(['w3', 'w1']);
    expect(visibleHand.map(card => card.id)).toEqual(['w2']);
  });
});

test('a finished Room loads with its ranking', () => {
  const state = initGameState(
    makeResync({
      room: makeRoom({ status: 'FINISHED' }),
      players: [
        makePlayer('ana', { score: 1 }),
        makePlayer('bia', { score: 5 })
      ]
    })
  );

  expect(state.ranking?.map(({ id }) => id)).toEqual(['bia', 'ana']);
  expect(initGameState(makeResync()).ranking).toBeNull();
});
