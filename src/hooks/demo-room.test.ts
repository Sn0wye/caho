import { describe, expect, test } from 'bun:test';
import type { PlayerEvent, RoomEvent } from '@/contracts';
import { CursorStore } from './cursor-store';
import { DEMO_SELF_ID, type DemoOptions, DemoRoom } from './demo-room';
import { gameReducer, type GameState, roundFromSnapshot } from './game-reducer';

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
const scoreOf = (demo: DemoRoom, id: string) =>
  demo.snapshot().players.find(player => player.id === id)?.score;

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

  test('an answer with the wrong number of cards is refused', async () => {
    const demo = makeDemo({ pick: 2 });
    const before = handIds(demo);
    await demo.playCards(before.slice(0, 1));
    await demo.playCards(before.slice(0, 3));
    await demo.playCards(['not-in-my-hand', before[0]]);

    expect(handIds(demo)).toEqual(before);
  });

  test('a Player answers once per Round', async () => {
    const demo = makeDemo({ pick: 1 });
    await demo.playCards([handIds(demo)[0]]);
    const after = handIds(demo);
    await demo.playCards([after[0]]);

    expect(handIds(demo)).toEqual(after);
  });

  test('answers stay hidden until judging', () => {
    expect(makeDemo().snapshot().round?.roundPlayedCards).toEqual([]);
  });

  test('no winner can be picked before judging', async () => {
    const demo = makeDemo({ selfIsJudge: true });
    await demo.pickWinner('demo-player-a');

    expect(scoreOf(demo, 'demo-player-a')).toBe(0);
    expect(demo.snapshot().round?.status).toBe('PLAYING');
  });
});

describe('judging', () => {
  test('everyone but the Judge has answered', () => {
    const { players, round } = makeDemo({
      phase: 'judging',
      selfIsJudge: true
    }).snapshot();
    const answered = round?.roundPlayedCards.map(play => play.player.id);

    expect(round?.judgeId).toBe(DEMO_SELF_ID);
    expect(players).toHaveLength(4);
    expect(answered?.sort()).toEqual([
      'demo-player-a',
      'demo-player-f',
      'demo-player-r'
    ]);
  });

  test('the winner gets one point, once', async () => {
    const demo = makeDemo({ phase: 'judging', selfIsJudge: true });
    await demo.pickWinner('demo-player-a');
    await demo.pickWinner('demo-player-f');

    expect(scoreOf(demo, 'demo-player-a')).toBe(1);
    expect(scoreOf(demo, 'demo-player-f')).toBe(0);
    expect(demo.snapshot().round?.status).toBe('COMPLETE');
  });

  test('the Judge cannot win their own Round', async () => {
    const demo = makeDemo({ phase: 'judging', selfIsJudge: true });
    await demo.pickWinner(DEMO_SELF_ID);

    expect(scoreOf(demo, DEMO_SELF_ID)).toBe(0);
    expect(demo.snapshot().round?.status).toBe('JUDGING');
  });
});

// Plays a whole game, lobby to ranking, through the real reducer. Sped up so
// the longest wait is a few milliseconds.
async function playWholeGame(options: Partial<DemoOptions>) {
  const demo = makeDemo({
    phase: 'lobby',
    auto: true,
    speed: 1000,
    ...options
  });
  const events: (RoomEvent | PlayerEvent)[] = [];
  const { room, players, hand, round } = demo.snapshot();
  let state: GameState = {
    room,
    players,
    hand,
    selectedCardIds: [],
    playedCards: [],
    round: roundFromSnapshot(round),
    lastResult: null,
    ranking: null
  };

  await new Promise<void>(resolve => {
    demo.start({
      cursors: new CursorStore(),
      emit: event => {
        events.push(event);
        state = gameReducer(state, { type: 'event', event });
        if (event.event === 'room.game-end') resolve();
      },
      selectCard: cardId => {
        state = gameReducer(state, { type: 'select-card', cardId });
      },
      cardsPlayed: cards => {
        state = gameReducer(state, { type: 'cards-played', cards });
      }
    });
  });
  demo.stop();

  return { demo, events, state };
}

describe('a whole game against bots', () => {
  test('follows the rules from lobby to ranking', async () => {
    const { demo, events, state } = await playWholeGame({ maxPoints: 2 });
    const rounds = events.flatMap(e =>
      e.event === 'room.round-start' ? [e.payload] : []
    );
    const judgings = events.flatMap(e =>
      e.event === 'room.time-to-judge' ? [e.payload] : []
    );
    const results = events.flatMap(e =>
      e.event === 'room.round-end' ? [e.payload] : []
    );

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

    // A client that followed the events ends up where a page load would.
    const loaded = demo.snapshot();
    expect(state.players).toEqual(loaded.players);
    expect(state.hand).toEqual(loaded.hand);
    expect(state.room.status).toBe(loaded.room.status);
    expect(state.room.judgeId).toBe(loaded.room.judgeId);
    expect(state.round?.status).toBe(loaded.round?.status);
  });
});
