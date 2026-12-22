'use client';

import type { ThreeEvent } from '@react-three/fiber';
import {
  Matrix4,
  Mesh,
  Vector3,
  type Camera,
  type InstancedMesh,
  type Intersection,
  type Raycaster
} from 'three';
import type { CursorStore } from '@/hooks/cursor-store';
import type { BlackCard, RoundPlayedCard, WhiteCard } from '@/schemas';
import { feltCardAt, pointOnCard, type FeltCard } from '../felt-cards';
import { handSlotPosition } from '../seats';
import {
  nearCameraFade,
  playedPose,
  worldToTable,
  type Seat3D
} from '../space';
import { fx, shadows, useTable3D } from '../store';
import {
  DEAL_HAND_AT,
  DEAL_HAND_GAP,
  DEAL_OTHERS_AT,
  DEAL_OTHERS_GAP,
  GAVEL_HIT,
  REVEAL_AT,
  REVEAL_CARD_GAP,
  REVEAL_CLICKABLE,
  revealGap,
  SWEEP_AT,
  SWEEP_GAP,
  TROPHY_AT
} from '../tempo';
import type { Stage } from '../use-table';
import {
  answerAim,
  gatherAim,
  HAND_DEPTH,
  handAim,
  handLayout,
  handSlotAt,
  heldAim,
  heroAim,
  resultAim,
  still,
  type HandMode
} from './aims';
import {
  acquireFace,
  backMaterial,
  hasFace,
  makeGlowMaterial,
  releaseFace,
  type CardKind,
  type FaceSpec
} from './art';
import {
  CardEntity,
  type Aim,
  type CardFx,
  type FrameContext,
  type Glow,
  type Step
} from './entity';
import {
  ANSWER_REST,
  deckTopPose,
  discardPose,
  fromCardPose,
  judgeYaw,
  makeTarget,
  rectUV,
  STAGED_PROP,
  STAGED_SCALE,
  stagedPose,
  trophyPose
} from './poses';

// Every card on the table as a persistent entity. `sync` runs on each game
// state change and decides what each card is for and where it goes (with
// timed steps); `frame` moves them and reads the live inputs (cursors,
// hover) without React.

export type TableSnapshot = {
  stage: Stage;
  seats: Seat3D[];
  self: Seat3D | null;
  judgeId: string | null;
  isJudge: boolean;
  hasPlayed: boolean;
  visibleHand: WhiteCard[];
  selectedCards: WhiteCard[];
  playedCards: WhiteCard[];
  isSelectionComplete: boolean;
  handSize: (playerId: string) => number;
  answers: RoundPlayedCard[];
  rects: FeltCard[];
  chosenPlayerId: string | null;
  isPending: boolean;
  cursors: CursorStore;
  selectCard: (card: WhiteCard) => void;
  unselectCard: (card: WhiteCard) => void;
  setChosenPlayerId: (playerId: string | null) => void;
};

// What the last judging looked like, to keep presenting it during the result
// (the next Round is already in the game state by then).
type JudgingMemory = {
  round: number;
  answers: RoundPlayedCard[];
  answerIds: string[][];
  blackCard: BlackCard | null;
};

type Live = {
  rects: FeltCard[];
  answers: RoundPlayedCard[];
  isJudge: boolean;
  judgeId: string | null;
  chosenPlayerId: string | null;
};

const clock = () => performance.now() / 1000;

const GOLD: Glow = { color: '#ffc44d', strength: 1 };
const CHOSEN: Glow = { color: '#ff8a1f', strength: 1 };
// Fewer of each sound when a whole Hand is dealt at once.
const FX_GAP = {
  'card-deal': 0.045,
  'card-slide': 0.07,
  'card-flip': 0.06,
  'card-hover': 0.04,
  'card-select': 0.05
};

const HIDDEN_WHITE: FaceSpec = { kind: 'hidden', card: 'white' };
const HIDDEN_BLACK: FaceSpec = { kind: 'hidden', card: 'black' };

const atVector = new Vector3();
const pointVector = new Vector3();
const bandMatrix = new Matrix4();
const cameraInverse = new Matrix4();
// A pointer that left the Hand lets go of the hovered card after this long,
// unless it lands on another card or the Hand's band first.
const HAND_LEAVE_DELAY = 0.08;
const eyeVector = new Vector3();
const meshRaycast = Mesh.prototype.raycast;
const noRaycast = (_: Raycaster) => undefined;

// A lifted answer also answers for the spot it rose from. Without that, a
// pointer near its bottom edge would lose it as it rises, and drop it again.
function answerRaycast(this: Mesh, raycaster: Raycaster, hits: Intersection[]) {
  const before = hits.length;
  meshRaycast.call(this, raycaster, hits);
  const { elements } = this.matrixWorld;
  const height = elements[13];
  if (hits.length > before || height <= ANSWER_REST * 2) return;
  elements[13] = ANSWER_REST;
  meshRaycast.call(this, raycaster, hits);
  elements[13] = height;
}

// Drawing a new face costs a millisecond or two: this many per frame at most.
const FACES_PER_FRAME = 1;
// This Player's Hand, playable and set aside.
const HAND_BRIGHT = 0.97;
const HAND_DIMMED = 0.55;
// How quickly another Player's Hand folds away or comes back, per second.
export const SEAT_FOLD_RATE = 14;

export class CardWorld {
  readonly entities = new Map<string, CardEntity>();
  private ids: string[] = [];
  private readonly listeners = new Set<() => void>();
  private snapshot: TableSnapshot | null = null;

  private readonly held = new Map<string, string[]>();
  private readonly played = new Map<string, string[]>();
  private playedRound = -1;
  private readonly trophies = new Map<string, string[]>();
  private readonly lastHovered = new Map<string, number>();
  private readonly retired = new Set<string>();
  private memory: JudgingMemory | null = null;
  private live: Live | null = null;
  private stageKey = '';
  private stageStart = 0;
  private serial = 0;
  private readonly lastFx = new Map<CardFx, number>();
  private isPointerOwner = false;
  private isAnswerPinned = false;
  // This Player's Hand, for the hover band (see HandBand).
  private hand = { size: 0, isLive: false };
  private handLeaveAt: number | null = null;
  handBand: Mesh | null = null;
  // Every card nobody here may read, drawn in one call per colour.
  readonly backs: Record<CardKind, InstancedMesh | null> = {
    white: null,
    black: null
  };
  private isBacksStale = true;
  private facesLeft = 0;

  readonly ctx: FrameContext = {
    now: 0,
    dt: 0,
    // Replaced on the first frame.
    camera: undefined as unknown as Camera,
    hoveredHandId: null,
    hoveredHandSlot: null,
    hoveredAnswer: null,
    liftedAnswer: null,
    chosenAnswer: null,
    heldLift: new Map(),
    seatShown: new Map()
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getIds = () => this.ids;

  // Only cards with something to read get a mesh of their own.
  private publish() {
    const ids: string[] = [];
    for (const entity of this.entities.values()) {
      if (!entity.isHidden) ids.push(entity.id);
    }
    this.isBacksStale = true;
    if (
      ids.length === this.ids.length &&
      ids.every((id, index) => id === this.ids[index])
    ) {
      return;
    }
    this.ids = ids;
    for (const listener of this.listeners) listener();
  }

  // --- Sync: game state → roles and steps ---------------------------------

  sync(s: TableSnapshot) {
    this.snapshot = s;
    const now = clock();
    const { stage, seats, self } = s;
    const seatCount = seats.length;
    const round =
      stage.kind === 'playing' || stage.kind === 'judging' ? stage.round : null;
    const roundNumber =
      stage.kind === 'result' ? stage.result.roundNumber : (round?.number ?? 0);
    const key = `${stage.kind}:${roundNumber}`;
    if (key !== this.stageKey) {
      this.stageKey = key;
      this.stageStart = now;
      this.retired.clear();
    }
    const t0 = this.stageStart;
    const pick = round?.blackCard?.pick ?? 1;
    const direction = self?.direction ?? { x: 0, y: 1 };
    const seatOf = new Map(seats.map(seat => [seat.player.id, seat]));
    const claimed = new Set<string>();

    if (round && this.playedRound !== round.number) {
      this.played.clear();
      this.playedRound = round.number;
    }

    const whiteDeck = still(deckTopPose('white', seatCount));
    const blackDeck = still(deckTopPose('black', seatCount));
    const discard = (salt: number) => still(discardPose(seatCount, salt));

    // Claims a card for this sync, dealing it from its deck if it's new.
    const claim = (
      id: string,
      kind: CardKind,
      face: FaceSpec,
      steps: Step[],
      { delay = 0, sink }: { delay?: number; sink?: Aim } = {}
    ): CardEntity | null => {
      if (this.retired.has(id)) return null;
      let entity = this.entities.get(id);
      if (!entity) {
        const spawn = fromCardPose(
          makeTarget(),
          deckTopPose(kind === 'black' ? 'black' : 'white', seatCount)
        );
        entity = new CardEntity(id, kind, face, spawn, discard(this.serial));
        entity.readyAt = now + delay;
        this.entities.set(id, entity);
      }
      entity.kind = kind;
      entity.face = face;
      entity.faceFn = null;
      entity.glowFn = null;
      entity.role = null;
      entity.card = null;
      entity.isDimmed = false;
      entity.seatId = null;
      entity.isOverlay = false;
      entity.castsShadow = true;
      entity.renderOrder = 0;
      entity.interactiveAt = 0;
      entity.sink = sink ?? discard(id.length + this.serial);
      entity.setSteps(steps);
      claimed.add(id);
      return entity;
    };

    // Trophies first: the result below may hand the Black Card to a pile.
    const heroId = (n: number) => `black:${n}`;
    if (stage.kind === 'result') {
      const { result } = stage;
      const winnerSeat = result.winnerId ? seatOf.get(result.winnerId) : null;
      if (result.reason === 'picked' && winnerSeat) {
        const list = this.trophies.get(winnerSeat.player.id) ?? [];
        if (!list.includes(heroId(roundNumber))) list.push(heroId(roundNumber));
        this.trophies.set(winnerSeat.player.id, list);
      }
    }
    for (const seat of seats) {
      const playerId = seat.player.id;
      const list = this.trophies.get(playerId) ?? [];
      const score = stage.kind === 'lobby' ? 0 : seat.player.score;
      while (list.length > score) list.pop();
      while (list.length < score)
        list.push(`trophy:${playerId}:${this.serial++}`);
      this.trophies.set(playerId, list);
      list.forEach((id, index) => {
        claim(
          id,
          'black',
          HIDDEN_BLACK,
          [{ at: 0, aim: still(trophyPose(seat, index)), fx: 'card-slide' }],
          { delay: 0.05 + index * 0.04, sink: blackDeck }
        );
      });
    }

    // The round's Black Card, the hero.
    if (round?.blackCard) {
      const black = round.blackCard;
      const hero = claim(
        heroId(round.number),
        'black',
        { kind: 'black', text: black.text, answers: this.heroAnswers(s) },
        [
          {
            at: t0,
            aim: heroAim(
              stage.kind === 'judging' ? 'judging' : 'playing',
              direction,
              s.rects
            ),
            isRigid: true,
            fx: 'card-deal'
          }
        ]
      );
      if (hero && stage.kind === 'playing') hero.role = { type: 'hero' };
      if (hero && stage.kind === 'judging') {
        hero.castsShadow = false;
        // The sentence with the answer in focus filled in.
        let shown: { focus: number | null; spec: FaceSpec } | null = null;
        hero.faceFn = ctx => {
          const focus =
            ctx.hoveredAnswer ?? ctx.liftedAnswer ?? ctx.chosenAnswer;
          if (shown?.focus === focus) return shown.spec;
          const answer = focus === null ? undefined : this.live?.answers[focus];
          shown = {
            focus,
            spec: {
              kind: 'black',
              text: black.text,
              answers: answer?.whiteCards.map(card => card.text) ?? []
            }
          };
          return shown.spec;
        };
      }
    }

    // Other Players' Hands, and the piles of those who played.
    seats.forEach((seat, seatIndex) => {
      if (seat.isSelf) return;
      const playerId = seat.player.id;
      const isDealt =
        stage.kind === 'playing' ||
        stage.kind === 'judging' ||
        stage.kind === 'result';
      const size = isDealt ? s.handSize(playerId) : 0;
      const list = this.held.get(playerId) ?? [];

      if (
        stage.kind === 'playing' &&
        round &&
        seat.player.isReady &&
        playerId !== s.judgeId &&
        !this.played.has(playerId)
      ) {
        // The cards leave the fan from where the Player last pointed.
        const hovered = this.lastHovered.get(playerId) ?? list.length / 2;
        const slot = Math.max(
          0,
          Math.min(Math.round(hovered), list.length - pick)
        );
        const pile = list.splice(slot, pick);
        while (pile.length < pick) {
          pile.push(`played:${round.number}:${playerId}:${pile.length}`);
        }
        this.played.set(playerId, pile);
      }

      while (list.length > size) list.pop();
      let fresh = 0;
      while (list.length < size) {
        list.push(`held:${playerId}:${this.serial++}`);
        fresh++;
      }
      this.held.set(playerId, list);
      list.forEach((id, slot) => {
        const isFresh = !this.entities.has(id);
        const entity = claim(
          id,
          'white',
          HIDDEN_WHITE,
          [
            {
              at: 0,
              aim: heldAim(seat, slot, size, seatCount),
              fx: 'card-deal'
            }
          ],
          {
            delay: isFresh
              ? DEAL_OTHERS_AT +
                (slot - (size - fresh)) * DEAL_OTHERS_GAP +
                seatIndex * 0.02
              : 0,
            sink: whiteDeck
          }
        );
        // Folds away with the pawn when the camera comes close (see frame).
        if (entity) entity.seatId = playerId;
      });

      if (stage.kind === 'playing') {
        this.played.get(playerId)?.forEach((id, index) => {
          claim(id, 'white', HIDDEN_WHITE, [
            {
              at: 0,
              aim: still(playedPose(seat, index, pick)),
              fx: 'card-slide'
            }
          ]);
        });
      }
    });

    // This Player: Hand, picks on the felt, the submitted pile.
    this.hand = { size: 0, isLive: false };
    if (self) {
      const selfId = self.player.id;
      const mode: HandMode | null =
        stage.kind === 'playing'
          ? s.isJudge
            ? 'judge'
            : s.hasPlayed
              ? 'waiting'
              : 'play'
          : stage.kind === 'judging' && s.isJudge
            ? 'judge'
            : stage.kind === 'judging' || stage.kind === 'result'
              ? 'tucked'
              : stage.kind === 'finished'
                ? null
                : 'play';
      this.hand = {
        size: s.visibleHand.length,
        isLive: mode === 'play' || mode === 'waiting'
      };
      if (mode) {
        const size = s.visibleHand.length;
        let fresh = 0;
        s.visibleHand.forEach((card, slot) => {
          const isFresh = !this.entities.has(card.id);
          const entity = claim(
            card.id,
            'white',
            { kind: 'white', text: card.text },
            [{ at: 0, aim: handAim(slot, size, mode), fx: 'card-deal' }],
            {
              delay: isFresh ? DEAL_HAND_AT + fresh++ * DEAL_HAND_GAP : 0,
              sink: whiteDeck
            }
          );
          if (!entity) return;
          entity.card = card;
          entity.role = {
            type: 'hand',
            slot,
            size,
            isHoverable: mode === 'play' || mode === 'waiting',
            // Still selectable with every pick placed: clicking another
            // card swaps it in.
            isSelectable: mode === 'play' && !s.hasPlayed
          };
          entity.isOverlay = true;
          entity.renderOrder = 100 + slot;
          entity.isDimmed = mode === 'judge' || mode === 'tucked';
        });
      }

      if (stage.kind === 'playing' && !s.hasPlayed) {
        s.selectedCards.forEach((card, index) => {
          const entity = claim(
            card.id,
            'white',
            { kind: 'white', text: card.text },
            [
              {
                at: 0,
                aim: still(
                  stagedPose(self, index, pick),
                  STAGED_SCALE,
                  STAGED_PROP
                ),
                fx: 'card-select'
              }
            ]
          );
          if (!entity) return;
          entity.card = card;
          entity.role = { type: 'staged', isClickable: true };
        });
      }

      if (stage.kind === 'playing' && s.hasPlayed && !s.isJudge) {
        const ids = s.playedCards.length
          ? s.playedCards.map(card => card.id)
          : (this.played.get(selfId) ??
            Array.from(
              { length: pick },
              (_, index) => `played:${roundNumber}:${selfId}:${index}`
            ));
        this.played.set(selfId, ids);
        ids.forEach((id, index) => {
          const card = s.playedCards[index];
          claim(
            id,
            'white',
            card ? { kind: 'white', text: card.text } : HIDDEN_WHITE,
            [
              {
                at: 0,
                aim: still(playedPose(self, index, pick)),
                fx: 'card-slide'
              }
            ]
          );
        });
      }
    }

    // Judging: the piles gather in the middle, then deal face up, one answer
    // at a time, onto the `useAnswerCards` rects.
    this.live = null;
    if (stage.kind === 'judging' && round) {
      const judgeSeat = s.judgeId ? seatOf.get(s.judgeId) : undefined;
      const judgeColor = judgeSeat?.color ?? '#ffffff';
      const yaw = s.rects[0] ? judgeYaw(s.rects[0]) : (judgeSeat?.yaw ?? 0);
      const gap = revealGap(s.answers.length);
      let order = 0;
      const answerIds = s.answers.map((answer, answerIndex) => {
        const playerId = answer.player.id;
        const pile = this.played.get(playerId) ?? [];
        const rect = s.rects[answerIndex];
        const count = answer.whiteCards.length;
        const ids = answer.whiteCards.map(
          (card, index) =>
            pile[index] ??
            (playerId === self?.player.id
              ? card.id
              : `played:${round.number}:${playerId}:${index}`)
        );
        this.played.set(playerId, ids);
        ids.forEach((id, index) => {
          const entity = claim(
            id,
            'white',
            { kind: 'white', text: answer.whiteCards[index].text },
            [
              { at: t0, aim: gatherAim(order, yaw), fx: 'card-slide' },
              {
                at:
                  t0 + REVEAL_AT + answerIndex * gap + index * REVEAL_CARD_GAP,
                aim: rect
                  ? answerAim(rect, answerIndex, index, count)
                  : gatherAim(order, yaw),
                fx: 'card-flip',
                beat: answerIndex
              }
            ]
          );
          order++;
          if (!entity) return;
          entity.role = { type: 'answer', index: answerIndex };
          entity.interactiveAt =
            t0 + REVEAL_AT + answerIndex * gap + REVEAL_CLICKABLE;
          entity.glowFn = ctx => {
            const live = this.live;
            if (ctx.chosenAnswer === answerIndex) return CHOSEN;
            if (live && !live.isJudge && ctx.liftedAnswer === answerIndex) {
              return { color: judgeColor, strength: 0.85 };
            }
            if (ctx.hoveredAnswer === answerIndex) {
              return { color: '#ffffff', strength: 0.28 };
            }
            return null;
          };
        });
        return ids;
      });
      this.memory = {
        round: round.number,
        answers: s.answers,
        answerIds,
        blackCard: round.blackCard
      };
      this.live = {
        rects: s.rects,
        answers: s.answers,
        isJudge: s.isJudge,
        judgeId: s.judgeId,
        chosenPlayerId: s.chosenPlayerId
      };
    }

    // The result: the winning answer stands beside the Black Card, the rest
    // are swept away, then the Black Card flies to the winner's trophies.
    if (stage.kind === 'result') {
      const { result } = stage;
      const memory = this.memory?.round === roundNumber ? this.memory : null;
      const black = result.blackCard ?? memory?.blackCard ?? null;
      const winnerSeat = result.winnerId ? seatOf.get(result.winnerId) : null;
      const isPicked = result.reason === 'picked' && !!winnerSeat;
      const winnerIndex = memory
        ? memory.answers.findIndex(
            answer => answer.player.id === result.winnerId
          )
        : -1;
      const winnerCards = result.winner?.whiteCards ?? [];
      const winnerIds =
        winnerIndex >= 0
          ? (memory?.answerIds[winnerIndex] ?? [])
          : winnerCards.map(card => card.id);

      let swept = 0;
      memory?.answerIds.forEach((ids, answerIndex) => {
        if (isPicked && answerIndex === winnerIndex) return;
        ids.forEach((id, index) => {
          claim(
            id,
            'white',
            {
              kind: 'white',
              text: memory.answers[answerIndex].whiteCards[index]?.text ?? ''
            },
            [
              {
                at: t0 + SWEEP_AT + swept * SWEEP_GAP,
                aim: discard(swept),
                isLeaving: true,
                fx: 'card-slide'
              }
            ]
          );
          swept++;
        });
      });

      if (black) {
        const heroSteps: Step[] = [];
        if (isPicked && winnerSeat) {
          const trophies = this.trophies.get(winnerSeat.player.id) ?? [];
          const index = Math.max(0, trophies.indexOf(heroId(roundNumber)));
          heroSteps.push(
            {
              at: t0 + GAVEL_HIT,
              aim: resultAim(-1, winnerIds.length),
              isRigid: true
            },
            {
              at: t0 + TROPHY_AT,
              aim: still(trophyPose(winnerSeat, index)),
              fx: 'card-slide'
            }
          );
        } else {
          heroSteps.push({
            at: t0 + SWEEP_AT,
            aim: discard(99),
            isLeaving: true,
            fx: 'card-slide'
          });
        }
        claim(
          heroId(roundNumber),
          'black',
          {
            kind: 'black',
            text: black.text,
            answers: isPicked ? winnerCards.map(card => card.text) : []
          },
          heroSteps,
          { sink: blackDeck }
        );
      }

      if (isPicked) {
        winnerIds.forEach((id, index) => {
          const card = winnerCards[index];
          const entity = claim(
            id,
            'white',
            card ? { kind: 'white', text: card.text } : HIDDEN_WHITE,
            [
              {
                at: t0 + GAVEL_HIT + 0.03 + index * 0.06,
                aim: resultAim(index, winnerIds.length),
                isRigid: true,
                fx: 'card-flip'
              },
              {
                at: t0 + TROPHY_AT + 0.08 + index * 0.04,
                aim: discard(index + 40),
                isLeaving: true
              }
            ]
          );
          if (entity) entity.glowFn = () => GOLD;
        });
      }
    }

    // Whatever nothing claimed goes to its sink and shrinks away.
    for (const entity of this.entities.values()) {
      if (claimed.has(entity.id) || entity.isLeaving) continue;
      if (!entity.isBorn) {
        this.entities.delete(entity.id);
        continue;
      }
      entity.leave(now);
    }

    // Hover that no longer applies (the card was picked, the stage moved on).
    const hoveredEntity = this.ctx.hoveredHandId
      ? this.entities.get(this.ctx.hoveredHandId)
      : null;
    if (
      this.ctx.hoveredHandId &&
      !(hoveredEntity?.role?.type === 'hand' && hoveredEntity.role.isHoverable)
    ) {
      this.clearHandHover();
    }
    if (stage.kind !== 'judging') this.clearAnswerHover();
    if (stage.kind !== 'playing') this.setRoundHovered(false);

    this.publish();
  }

  private heroAnswers(s: TableSnapshot): string[] {
    if (s.stage.kind !== 'playing' || s.isJudge) return [];
    const cards =
      s.hasPlayed && s.playedCards.length ? s.playedCards : s.selectedCards;
    return cards.map(card => card.text);
  }

  // --- Frame ---------------------------------------------------------------

  frame(camera: Camera, dt: number) {
    const ctx = this.ctx;
    ctx.now = clock();
    ctx.dt = dt;
    ctx.camera = camera;

    const cursors = this.snapshot?.cursors.snapshot();
    ctx.heldLift.clear();
    if (cursors) {
      for (const [playerId, cursor] of cursors) {
        if (cursor.card === null || cursor.card === undefined) continue;
        ctx.heldLift.set(playerId, cursor.card);
        this.lastHovered.set(playerId, cursor.card);
      }
    }

    // Other Players' Hands fold away with their pawns as the camera nears.
    const eye = eyeVector.setFromMatrixPosition(camera.matrixWorld);
    for (const seat of this.snapshot?.seats ?? []) {
      if (seat.isSelf) continue;
      const goal = nearCameraFade(eye, seat.world) > 0.5 ? 1 : 0;
      const before = ctx.seatShown.get(seat.player.id) ?? goal;
      const shown = goal + (before - goal) * Math.exp(-dt * SEAT_FOLD_RATE);
      ctx.seatShown.set(
        seat.player.id,
        Math.abs(goal - shown) < 0.004 ? goal : shown
      );
    }

    if (
      this.handLeaveAt !== null &&
      ctx.now - this.handLeaveAt > HAND_LEAVE_DELAY
    ) {
      this.clearHandHover();
    }
    this.placeHandBand(camera);

    const hovered = ctx.hoveredHandId
      ? this.entities.get(ctx.hoveredHandId)
      : null;
    ctx.hoveredHandSlot =
      hovered?.role?.type === 'hand' ? hovered.role.slot : null;

    const live = this.live;
    if (live) {
      const hoveredAnswer = useTable3D.getState().hoveredAnswer;
      ctx.hoveredAnswer = hoveredAnswer;
      if (live.isJudge) {
        ctx.liftedAnswer = hoveredAnswer;
      } else {
        const judgeCursor = live.judgeId
          ? cursors?.get(live.judgeId)
          : undefined;
        ctx.liftedAnswer = judgeCursor
          ? feltCardAt(live.rects, judgeCursor)
          : null;
      }
      const chosen = live.answers.findIndex(
        answer => answer.player.id === live.chosenPlayerId
      );
      ctx.chosenAnswer = chosen >= 0 ? chosen : null;
    } else {
      ctx.hoveredAnswer = null;
      ctx.liftedAnswer = null;
      ctx.chosenAnswer = null;
    }

    // No need to ration them behind the curtain.
    this.facesLeft = useTable3D.getState().isOpen ? FACES_PER_FRAME : Infinity;
    let isRemoved = false;
    for (const entity of this.entities.values()) {
      entity.update(ctx);
      if (entity.pendingFx) {
        const { type, beat } = entity.pendingFx;
        this.emitFx(type, entity, beat);
        entity.pendingFx = null;
      }
      if (entity.isGone) {
        this.entities.delete(entity.id);
        this.retired.add(entity.id);
        isRemoved = true;
        continue;
      }
      if (entity.hasMoved) {
        this.isBacksStale = true;
        entity.resolve(camera);
        // Held cards stand past the rim: their shadows miss the table.
        if (entity.space === 'world' && !entity.seatId) shadows.invalidate();
      }
      this.apply(entity);
    }
    if (isRemoved) {
      shadows.invalidate();
      this.publish();
    }
    if (this.isBacksStale) this.placeBacks();
  }

  // Writes every unreadable card into its colour's instanced mesh.
  private placeBacks() {
    const { white, black } = this.backs;
    if (!white || !black) return;
    let whites = 0;
    let blacks = 0;
    for (const entity of this.entities.values()) {
      if (!entity.isBorn || entity.mesh?.visible) continue;
      if (
        entity.seatId &&
        (this.ctx.seatShown.get(entity.seatId) ?? 1) < 0.02
      ) {
        continue;
      }
      if (entity.kind === 'white') white.setMatrixAt(whites++, entity.world);
      else black.setMatrixAt(blacks++, entity.world);
    }
    white.count = whites;
    black.count = blacks;
    white.instanceMatrix.needsUpdate = true;
    black.instanceMatrix.needsUpdate = true;
    this.isBacksStale = false;
  }

  // Dresses a readable card's own mesh. Until its face is drawn it stays among
  // the backs, so nothing ever flickers or waits.
  private apply(entity: CardEntity) {
    const { mesh } = entity;
    if (!mesh) return;
    const { spec, key } = entity.currentFace(this.ctx);
    if (key !== entity.drawnFaceKey && spec.kind !== 'hidden') {
      const isReady = hasFace(key);
      if (isReady || this.facesLeft > 0) {
        if (!isReady) this.facesLeft--;
        const previous = entity.drawnFace;
        entity.drawnFace = acquireFace(spec);
        entity.drawnFaceKey = key;
        if (previous) releaseFace(previous);
      }
    }
    const face = entity.drawnFace;
    const isShown = entity.isBorn && !entity.isHidden && face !== null;
    if (mesh.visible !== isShown) {
      mesh.visible = isShown;
      this.isBacksStale = true;
    }
    // Only cards that answer the pointer are worth testing against it.
    const raycast =
      !isShown || !entity.role
        ? noRaycast
        : entity.role.type === 'answer'
          ? answerRaycast
          : meshRaycast;
    if (mesh.raycast !== raycast) mesh.raycast = raycast;
    if (!isShown || !face) return;

    if (entity.hasMoved || !entity.isPlaced) {
      mesh.matrix.copy(entity.world);
      mesh.matrixWorld.copy(entity.world);
      entity.isPlaced = true;
    }
    const isInHand = entity.space === 'camera';
    mesh.castShadow = !isInHand && entity.castsShadow;
    mesh.renderOrder =
      isInHand && entity.isOverlay
        ? entity.renderOrder + (this.ctx.hoveredHandId === entity.id ? 50 : 0)
        : 0;
    entity.materials[0] = isInHand ? face.hand : face.table;
    entity.materials[1] = backMaterial(entity.kind);
    if (mesh.material !== entity.materials) mesh.material = entity.materials;

    const { dt } = this.ctx;
    if (isInHand) {
      const { color } = face.hand;
      const goal = entity.isDimmed ? HAND_DIMMED : HAND_BRIGHT;
      color.setScalar(goal + (color.r - goal) * Math.exp(-dt * 16));
    }

    const halo = entity.glowMesh;
    if (!halo) return;
    const glow = entity.glowFn?.(this.ctx) ?? null;
    const goal = glow ? glow.strength : 0;
    if (goal === 0 && entity.glowOpacity === 0) return;
    const strength = goal + (entity.glowOpacity - goal) * Math.exp(-dt * 18);
    entity.glowOpacity = Math.abs(strength - goal) < 0.01 ? goal : strength;
    halo.visible = entity.glowOpacity > 0;
    if (!halo.visible) return;
    entity.glowMaterial ??= makeGlowMaterial();
    if (glow) entity.glowColor.set(glow.color);
    entity.glowMaterial.color.copy(entity.glowColor);
    entity.glowMaterial.opacity = entity.glowOpacity * entity.presence;
    halo.material = entity.glowMaterial;
    halo.matrixWorld.multiplyMatrices(mesh.matrixWorld, halo.matrix);
  }

  // The Hand's hover band: an invisible strip over the resting fan (and up to
  // a lifted card), so the hovered card is picked by where the pointer is in
  // the fan, not by which card happens to be under it while cards move.
  private placeHandBand(camera: Camera & { fov?: number; aspect?: number }) {
    const band = this.handBand;
    if (!band) return;
    const { size, isLive } = this.hand;
    band.visible = isLive && size > 0;
    // Raycasting ignores `visible`.
    const raycast = band.visible ? meshRaycast : noRaycast;
    if (band.raycast !== raycast) band.raycast = raycast;
    if (!band.visible) return;
    const layout = handLayout(camera.fov ?? 38, camera.aspect ?? 16 / 9, size);
    const width = (size - 1) * layout.step + layout.cardWidth;
    const top =
      this.ctx.hoveredHandId !== null
        ? Math.max(layout.restTop, layout.liftBottom)
        : layout.restTop;
    const bottom = -layout.halfHeight;
    bandMatrix.makeScale(width, top - bottom, 1);
    bandMatrix.setPosition(0, (top + bottom) / 2, -HAND_DEPTH - 0.004);
    band.matrix.multiplyMatrices(camera.matrixWorld, bandMatrix);
    band.matrixWorld.copy(band.matrix);
  }

  private emitFx(type: CardFx, entity: CardEntity, beat?: number) {
    const last = this.lastFx.get(type) ?? 0;
    if (this.ctx.now - last < FX_GAP[type]) return;
    this.lastFx.set(type, this.ctx.now);
    const at = atVector.setFromMatrixPosition(entity.world);
    fx.emit({ type, at: [at.x, at.y, at.z], beat });
  }

  // Frees what a card mesh used, when it unmounts.
  detach(entity: CardEntity) {
    if (entity.drawnFace) releaseFace(entity.drawnFace);
    entity.drawnFace = null;
    entity.drawnFaceKey = null;
    entity.glowMaterial?.dispose();
    entity.glowMaterial = null;
    entity.glowOpacity = 0;
    entity.mesh = null;
    this.isBacksStale = true;
    entity.glowMesh = null;
  }

  dispose() {
    this.clearHandHover();
    this.clearAnswerHover();
    this.setRoundHovered(false);
    this.setPointer(false);
  }

  private setRoundHovered(isHovered: boolean) {
    const store = useTable3D.getState();
    if (store.isRoundHovered !== isHovered) store.setRoundHovered(isHovered);
  }

  private clearAnswerHover() {
    const store = useTable3D.getState();
    if (store.hoveredAnswer !== null) store.setHoveredAnswer(null);
    if (this.isAnswerPinned) {
      store.setCursorPin(null);
      this.isAnswerPinned = false;
      this.setPointer(false);
    }
  }

  // --- Pointer -------------------------------------------------------------

  private setPointer(isPointer: boolean) {
    if (isPointer) {
      document.body.style.cursor = 'pointer';
      this.isPointerOwner = true;
    } else if (this.isPointerOwner) {
      document.body.style.cursor = '';
      this.isPointerOwner = false;
    }
  }

  private clearHandHover() {
    this.handLeaveAt = null;
    if (!this.ctx.hoveredHandId) return;
    this.ctx.hoveredHandId = null;
    useTable3D.getState().setCursorPin(null);
    this.setPointer(false);
  }

  pointerMove(entity: CardEntity, event: ThreeEvent<PointerEvent>) {
    if (event.pointerType === 'touch') return;
    const s = this.snapshot;
    const role = entity.role;
    if (!s || !role || entity.isLeaving) return;

    if (role.type === 'hand') {
      event.stopPropagation();
      if (!role.isHoverable) return;
      // The lifted card keeps the hover; elsewhere the fan decides.
      if (this.ctx.hoveredHandId === entity.id) {
        this.handLeaveAt = null;
        this.setPointer(role.isSelectable);
        return;
      }
      this.bandMove(event);
      return;
    }

    if (role.type === 'hero') {
      this.setRoundHovered(true);
      return;
    }

    if (role.type === 'staged') {
      this.setRoundHovered(true);
      this.setPointer(role.isClickable);
      return;
    }

    if (role.type === 'answer') {
      if (this.ctx.now < entity.interactiveAt) return;
      event.stopPropagation();
      this.isAnswerPinned = true;
      const live = this.live;
      const rect = live?.rects[role.index];
      if (!live || !rect) return;
      const store = useTable3D.getState();
      if (store.hoveredAnswer !== role.index)
        store.setHoveredAnswer(role.index);
      const { u, v } = rectUV(rect, worldToTable(event.point));
      store.setCursorPin(pointOnCard(rect, u, v));
      this.setPointer(live.isJudge && !s.isPending);
    }
  }

  /**
   * The pointer over the Hand: hover the fan's card under it.
   *
   * @example
   * <mesh onPointerMove={event => world.bandMove(event)} />
   */
  bandMove(event: ThreeEvent<PointerEvent>) {
    if (event.pointerType === 'touch') return;
    event.stopPropagation();
    const s = this.snapshot;
    const camera = this.ctx.camera;
    const { size, isLive } = this.hand;
    if (!s?.self || !camera || !isLive || size === 0) return;
    cameraInverse.copy(camera.matrixWorld).invert();
    pointVector.copy(event.point).applyMatrix4(cameraInverse);
    const layout = handLayout(
      (camera as { fov?: number }).fov ?? 38,
      (camera as { aspect?: number }).aspect ?? 16 / 9,
      size
    );
    const slot = handSlotAt(layout, pointVector.x, size);
    let target: CardEntity | null = null;
    for (const entity of this.entities.values()) {
      if (entity.role?.type === 'hand' && entity.role.slot === slot) {
        target = entity;
        break;
      }
    }
    if (target?.role?.type !== 'hand' || target.isLeaving) return;
    this.handLeaveAt = null;
    if (this.ctx.hoveredHandId !== target.id) {
      this.ctx.hoveredHandId = target.id;
      this.emitFx('card-hover', target);
      useTable3D.getState().setCursorPin({
        ...handSlotPosition(s.self, slot, size),
        card: slot
      });
    }
    this.setPointer(target.role.isSelectable);
  }

  /**
   * @example
   * <mesh onPointerOut={() => world.bandOut()} />
   */
  bandOut() {
    if (this.ctx.hoveredHandId) this.handLeaveAt ??= this.ctx.now;
  }

  /**
   * A click on the Hand picks the hovered card (or, with no hover, as on a
   * touch screen, the card tapped).
   *
   * @example
   * <mesh onClick={event => world.bandClick(event)} />
   */
  bandClick(event: ThreeEvent<MouseEvent>, tapped: CardEntity | null = null) {
    if (event.nativeEvent.button !== 0) return;
    event.stopPropagation();
    const id = this.ctx.hoveredHandId;
    const entity = (id ? this.entities.get(id) : null) ?? tapped;
    const s = this.snapshot;
    if (!s || !entity || entity.role?.type !== 'hand') return;
    if (!entity.role.isSelectable || !entity.card || entity.isLeaving) return;
    this.emitFx('card-select', entity);
    // Every pick already placed: the new card takes the last one's place.
    const last = s.selectedCards.at(-1);
    if (s.isSelectionComplete && last) s.unselectCard(last);
    s.selectCard(entity.card);
  }

  pointerOut(entity: CardEntity) {
    const role = entity.role;
    // Whatever its role is by now: a pick may be back in the Hand already.
    this.setRoundHovered(false);
    if (this.ctx.hoveredHandId && role?.type === 'hand') this.bandOut();
    if (role?.type === 'staged') this.setPointer(false);
    if (role?.type === 'answer') {
      const store = useTable3D.getState();
      if (store.hoveredAnswer === role.index) store.setHoveredAnswer(null);
      store.setCursorPin(null);
      this.isAnswerPinned = false;
      this.setPointer(false);
    }
  }

  click(entity: CardEntity, event: ThreeEvent<MouseEvent>) {
    if (event.nativeEvent.button !== 0) return;
    const s = this.snapshot;
    const role = entity.role;
    if (!s || !role || entity.isLeaving) return;
    if (role.type === 'hand') {
      // Whatever card is under the pointer, the hovered one is meant.
      this.bandClick(event, entity);
    } else if (role.type === 'staged') {
      if (!role.isClickable || !entity.card) return;
      event.stopPropagation();
      this.emitFx('card-slide', entity);
      this.setRoundHovered(false);
      s.unselectCard(entity.card);
    } else if (role.type === 'answer') {
      if (this.ctx.now < entity.interactiveAt) return;
      event.stopPropagation();
      const answer = this.live?.answers[role.index];
      if (!s.isJudge || s.isPending || !answer) return;
      this.emitFx('card-select', entity);
      s.setChosenPlayerId(answer.player.id);
    }
  }
}
