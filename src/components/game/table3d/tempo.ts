import { ROUND_RESULT_DISPLAY_MS } from '@/constants/room';

// Every beat of the table, in seconds, in one place: cards, camera, pawns,
// particles and sound all read it, so a moment stays in sync when retimed.
//
// The rule: nothing makes a Player wait. A move is over in a third of a second
// (see entity.ts), a whole Hand is dealt in under one, and whatever follows a
// Player's own click starts on that same frame.

// --- Dealing ---------------------------------------------------------------

// The Black Card lands first; Hands follow, a quick riffle rather than one by
// one.
export const DEAL_HAND_AT = 0.12;
export const DEAL_HAND_GAP = 0.035;
export const DEAL_OTHERS_AT = 0.08;
export const DEAL_OTHERS_GAP = 0.025;

// --- Judging ---------------------------------------------------------------

// Piles slide to the middle, then the answers turn up one after another.
export const REVEAL_AT = 0.36;
const REVEAL_GAP_MAX = 0.2;
const REVEAL_SPREAD = 1.1;
// Between the cards of one answer.
export const REVEAL_CARD_GAP = 0.05;
// From a card starting to turn until it can be clicked.
export const REVEAL_CLICKABLE = 0.22;

/**
 * Seconds between two answers turning up: a beat each with few answers,
 * faster with many, so the table is never more than about a second and a half
 * from being readable.
 *
 * @example
 * const at = REVEAL_AT + index * revealGap(answers.length);
 */
export function revealGap(count: number): number {
  return Math.min(REVEAL_GAP_MAX, REVEAL_SPREAD / Math.max(count, 1));
}

// --- Result ----------------------------------------------------------------

// The Judge's gavel comes down this long after the pick, and everything else
// answers the hit: the winning card flies up, the fanfare and confetti start.
export const GAVEL_HIT = 0.13;
export const GAVEL_REST = 0.12;
export const GAVEL_STRIKES = 2;
export const SWEEP_AT = GAVEL_HIT + 0.08;
export const SWEEP_GAP = 0.025;
const RESULT_SECONDS = ROUND_RESULT_DISPLAY_MS / 1000;
// The Black Card joins the winner's trophies and lands just before the next
// Round deals.
export const TROPHY_AT = RESULT_SECONDS - 0.55;
// A click skips the rest of the result once it had time to register.
export const RESULT_SKIPPABLE = 0.9;

// --- Camera ----------------------------------------------------------------

export const INTRO_SECONDS = 1.3;
// How long the camera's own moves last: to a new view, for a new stage.
export const VIEW_SECONDS = 0.4;
export const STAGE_SECONDS = 0.5;
// Softens single steps by hand (a wheel notch, a key press). Drags have none.
export const STEP_GLIDE = 0.09;
