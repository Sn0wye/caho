import { afterEach, describe, expect, jest, test } from 'bun:test';
import type { RoomResync } from '@/utils/game-api';
import type { PlayerEvent, RoomEvent } from '@/contracts';
import type { BlackCard } from '@/schemas';
import { CursorStore } from './cursor-store';
import { DEMO_SELF_ID, type DemoOptions, DemoRoom } from './demo-room';
import { type GameAction, gameReducer, type GameState } from './game-reducer';

// Importing the provider reads the backend URLs, which these tests never call.
process.env.SKIP_ENV_VALIDATION = '1';
const { initGameState } = await import('./game');

function makeDemo(overrides: Partial<DemoOptions> = {}) {
  return new DemoRoom({
    bots: 3,
    phase: 'playing',
    selfIsJudge: false,
    pick: null,
    auto: false,
    maxPoints: 3,
    speed: 1,
    seed: 7,
    ...overrides
  });
}

const handIds = (demo: DemoRoom) => demo.snapshot().hand.map(card => card.id);

describe('playing', () => {
  test('a valid answer leaves the Hand, which refills to ten', async () => {
    const demo = makeDemo({ pick: 2 });
    const [first, second] = handIds(demo);
    await demo.playCards([first, second]);

    const { hand, players } = demo.snapshot();
    expect(hand).toHaveLength(10);
    expect(hand.map(card => card.id)).not.toContain(first);
    expect(hand.map(card => card.id)).not.toContain(second);
    expect(players.find(({ id }) => id === DEMO_SELF_ID)?.isReady).toBe(true);
  });

  test('a Player answers once per Round', async () => {
    const demo = makeDemo({ pick: 1 });
    await demo.playCards([handIds(demo)[0]]);
    const after = handIds(demo);
    await demo.playCards([after[0]]);

    expect(handIds(demo)).toEqual(after);
  });
});

describe('judging', () => {
  test('the winner gets one point, once', async () => {
    const demo = makeDemo({ phase: 'judging', selfIsJudge: true });
    await demo.pickWinner('demo-player-a');
    await demo.pickWinner('demo-player-f');

    const { players, round } = demo.snapshot();
    expect(players.map(({ id, score }) => [id, score])).toEqual([
      [DEMO_SELF_ID, 0],
      ['demo-player-a', 1],
      ['demo-player-f', 0],
      ['demo-player-r', 0]
    ]);
    expect(round?.status).toBe('COMPLETE');
  });
});

afterEach(() => {
  jest.useRealTimers();
});

// What both a page load and the events must agree on. Two lists of answers may
// differ in order, which nobody sees: the table sorts them.
function visible({ room, players, hand, round, ranking }: GameState) {
  const { status, hostId, judgeId } = room;
  const byAuthor = [...(round?.playedCards ?? [])].sort((a, b) =>
    a.player.id.localeCompare(b.player.id)
  );
  return {
    room: { status, hostId, judgeId, round: room.round },
    players,
    hand,
    round: round && { ...round, playedCards: byAuthor },
    ranking
  };
}

// A client that follows the events must always see what one that just loaded the
// page does, and what one that reconnects does.
function expectInSync(state: GameState, blank: GameState, data: RoomResync) {
  const loaded = visible(initGameState(data));
  expect(visible(state)).toEqual(loaded);
  expect(visible(gameReducer(blank, { type: 'resync', data }))).toEqual(loaded);
}

// Bots act this many times faster, and the clock steps that much less.
const SPEED = 20;

// Plays a whole game, lobby to ranking, through the real reducer. The clock is
// fake, so with a fixed seed every run plays the same game.
function playWholeGame(options: Partial<DemoOptions>) {
  jest.useFakeTimers({ now: new Date('2026-01-01T12:00:00Z') });
  const demo = makeDemo({
    phase: 'lobby',
    auto: true,
    speed: SPEED,
    ...options
  });
  const events: (RoomEvent | PlayerEvent)[] = [];
  const blackCards = new Map<number, BlackCard>();
  const blank = initGameState(demo.snapshot());
  // The last game's ranking is still up while the next one's lobby fills.
  let state: GameState = { ...blank, ranking: [] };
  const dispatch = (action: GameAction) => {
    state = gameReducer(state, action);
  };

  demo.start({
    cursors: new CursorStore(),
    emit: event => {
      events.push(event);
      dispatch({ type: 'event', event });
      const snapshot = demo.roundSnapshot();
      if (event.event === 'room.round-start') {
        blackCards.set(event.payload.roundNumber, event.payload.blackCard);
        // Nothing picked or played before may leak into the new Round.
        expect(state.selectedCardIds).toEqual([]);
        expect(state.playedCards).toEqual([]);
      }
      if (event.event === 'room.time-to-judge') {
        // Fiddling with the Hand while the Judge reads.
        dispatch({ type: 'select-card', cardId: state.hand[0].id });
      }
      // The events don't carry deadlines, so the provider loads them too.
      if (snapshot) dispatch({ type: 'deadlines', snapshot });
    },
    selectCard: cardId => dispatch({ type: 'select-card', cardId }),
    cardsPlayed: cards => dispatch({ type: 'cards-played', cards })
  });
  // Ten minutes of play is several times what a short game needs.
  for (let s = 0; s < 600 && state.room.status !== 'FINISHED'; s++) {
    jest.advanceTimersByTime(1000 / SPEED);
    const data = demo.snapshot();
    const isLobby = data.room.status === 'LOBBY';
    expectInSync(isLobby ? { ...state, ranking: null } : state, blank, data);
    // A result stays up into the next Round, over the card it answered.
    const { lastResult } = state;
    if (lastResult) {
      const answered = blackCards.get(lastResult.roundNumber);
      expect(lastResult.blackCard).toEqual(answered ?? null);
    }
  }
  demo.stop();

  return { events, state };
}

describe('a whole game against bots', () => {
  test('follows the rules from lobby to ranking', () => {
    // With this seed the bots are all in before this Player in some Round, so
    // the last answer to land is theirs.
    const { events, state } = playWholeGame({ maxPoints: 2, seed: 1 });
    const started = events.flatMap(e =>
      e.event === 'room.started' ? [e.payload.players] : []
    );
    const rounds = events.flatMap(e =>
      e.event === 'room.round-start' ? [e.payload] : []
    );
    const judgings = events.flatMap(e =>
      e.event === 'room.time-to-judge' ? [e.payload] : []
    );
    const results = events.flatMap(e =>
      e.event === 'room.round-end' ? [e.payload] : []
    );

    // It starts once, with every bot in and everyone ready.
    expect(started.map(lobby => lobby.map(p => p.isReady))).toEqual([
      [true, true, true, true]
    ]);

    // Every Round is numbered in order, judged and won once.
    const numbers = rounds.map((_, index) => index + 1);
    expect(rounds.map(r => r.roundNumber)).toEqual(numbers);
    expect(judgings.map(j => j.roundNumber)).toEqual(numbers);
    expect(results.map(r => r.roundNumber)).toEqual(numbers);

    rounds.forEach(({ judgeId, blackCard }, index) => {
      const answers = judgings[index].roundPlayedCards;
      const authors = answers.map(answer => answer.player.id);
      expect(new Set(authors).size).toBe(3);
      expect(authors).not.toContain(judgeId);
      expect(authors).toContain(results[index].winnerId ?? '');
      for (const { whiteCards } of answers) {
        expect(whiteCards).toHaveLength(blackCard.pick);
      }
    });

    // The Judge goes around the table: four Players, four different Judges.
    const judges = rounds.map(r => r.judgeId);
    judges.forEach((judge, index) => {
      expect(judges.slice(index + 1, index + 4)).not.toContain(judge);
    });

    // The first to reach the target ends it, on top of the ranking.
    const points = state.ranking?.map(({ score }) => score) ?? [];
    expect(points[0]).toBe(2);
    expect(points.slice(1).every(score => score < 2)).toBe(true);
    expect(points).toEqual([...points].sort((a, b) => b - a));
    expect(points.reduce((sum, score) => sum + score, 0)).toBe(rounds.length);
  });
});
