// One sound recipe per FxEvent. Each schedules sources on a Voice starting at
// `t` and returns nothing: all gains are written to sit well under full scale
// (the master limiter handles pile-ups). Tune numbers here.
//
// Three families, so the table sounds like one place:
//   paper   cards: dry, bright, under a tenth of a second
//   wood    gavel, thumps, clicks: low and dry
//   mallet  whatever the game says: notes from one pentatonic scale, so any
//           two that overlap still agree
// Nothing that answers a Player's own click lasts longer than the move it goes
// with, and progress is something you hear: answers turning up, plays coming
// in and the last seconds all climb the scale.
import type { FxEvent } from '../store';
import { GAVEL_HIT } from '../tempo';
import { noise, rnd, tone, type Voice } from './synth';

type Of<T extends FxEvent['type']> = Extract<FxEvent, { type: T }>;

const C5 = 523.25;
const PENTATONIC = [0, 2, 4, 7, 9];

/**
 * Note `step` of the C major pentatonic from C5; negative steps go below.
 *
 * @example
 * scale(0); // C5
 * scale(5); // C6
 */
function scale(step: number): number {
  const octave = Math.floor(step / PENTATONIC.length);
  const degree = PENTATONIC[step - octave * PENTATONIC.length];
  return C5 * 2 ** (octave + degree / 12);
}

/** A soft wooden bar: round body, a short bright partial, the mallet's tap. */
function mallet(voice: Voice, t: number, f: number, g: number, dur = 0.22) {
  tone(voice, { t, f, dur, g, attack: 0.002 });
  tone(voice, { t, f: f * 3.93, dur: dur * 0.22, g: g * 0.22 });
  noise(voice, {
    t,
    dur: 0.008,
    g: g * 0.35,
    filter: { type: 'bandpass', f: 2600, q: 0.9 }
  });
}

/** Brighter and longer than a mallet, for fanfares. */
function bell(voice: Voice, t: number, f: number, g: number, dur: number) {
  tone(voice, { t, f, dur, g, type: 'triangle', attack: 0.003 });
  tone(voice, { t, f: f * 2, dur: dur * 0.5, g: g * 0.32 });
  tone(voice, { t, f: f * 2.76, dur: dur * 0.18, g: g * 0.1 });
}

/** A quick, accelerating train of paper ticks; returns when it ends. */
function riffle(
  voice: Voice,
  t: number,
  count: number,
  gap: number,
  g: number
) {
  let at = t;
  for (let i = 0; i < count; i++) {
    noise(voice, {
      t: at,
      dur: 0.011,
      g: g * (0.7 + 0.3 * (i / count)) * rnd(0.85, 1.1),
      filter: { type: 'bandpass', f: 3000 + i * 110, q: 1.4 }
    });
    at += gap * 0.94 ** i * rnd(0.9, 1.1);
  }
  return at;
}

/** Something soft landing on felt. */
function thump(voice: Voice, t: number, g: number, f = 170) {
  tone(voice, { t, f, f2: f * 0.45, dur: 0.09, g });
  noise(voice, {
    t,
    dur: 0.03,
    g: g * 0.4,
    filter: { type: 'lowpass', f: 1100 }
  });
}

// --- Paper -----------------------------------------------------------------

function cardDeal(voice: Voice, t: number) {
  noise(voice, {
    t,
    dur: 0.06,
    g: 0.15,
    attack: 0.012,
    kind: 'pink',
    filter: { type: 'bandpass', f: 2400, f2: 6200, q: 0.8 }
  });
  noise(voice, {
    t: t + 0.055,
    dur: 0.018,
    g: 0.12,
    filter: { type: 'highpass', f: 2600 }
  });
  tone(voice, { t: t + 0.055, f: 220, f2: 120, dur: 0.045, g: 0.1 });
}

function cardSlide(voice: Voice, t: number) {
  noise(voice, {
    t,
    dur: 0.12,
    g: 0.2,
    attack: 0.025,
    kind: 'pink',
    filter: { type: 'bandpass', f: 2100, f2: 900, q: 1 }
  });
}

function cardFlip(voice: Voice, t: number, e: Of<'card-flip'>) {
  noise(voice, {
    t,
    dur: 0.022,
    g: 0.2,
    filter: { type: 'highpass', f: 2800 }
  });
  noise(voice, {
    t: t + 0.028,
    dur: 0.012,
    g: 0.1,
    filter: { type: 'bandpass', f: 4500, q: 1.5 }
  });
  // Each answer turning up is one note higher than the one before.
  if (e.beat !== undefined) mallet(voice, t, scale(e.beat - 2), 0.1, 0.18);
}

function cardHover(voice: Voice, t: number) {
  noise(voice, {
    t,
    dur: 0.012,
    g: 0.045,
    filter: { type: 'bandpass', f: 3400, q: 1.1 }
  });
}

function cardSelect(voice: Voice, t: number) {
  tone(voice, { t, f: 260, f2: 110, dur: 0.07, g: 0.28 });
  noise(voice, {
    t,
    dur: 0.03,
    g: 0.18,
    filter: { type: 'bandpass', f: 2800, q: 0.8 }
  });
}

// --- Toys ------------------------------------------------------------------

function toyHit(voice: Voice, t: number, e: Of<'toy-hit'>) {
  const s = Math.min(1, Math.max(0, e.strength));
  if (e.toy === 'die') {
    const g = 0.06 + 0.22 * s;
    const base = rnd(1300, 1700);
    noise(voice, { t, dur: 0.012, g, filter: { type: 'highpass', f: 3000 } });
    [1, 1.62, 2.31].forEach((ratio, i) =>
      tone(voice, {
        t,
        f: base * ratio,
        dur: 0.042 - i * 0.008,
        g: g * 0.32 * 0.7 ** i
      })
    );
  } else if (e.toy === 'chip') {
    const g = 0.04 + 0.16 * s;
    const base = rnd(2900, 3300);
    [1, 1.51, 2.27].forEach((ratio, i) =>
      tone(voice, {
        t,
        f: base * ratio,
        detune: rnd(-12, 12),
        dur: 0.09 - i * 0.025,
        g: g * 0.5 ** i
      })
    );
    noise(voice, {
      t,
      dur: 0.009,
      g: g * 0.6,
      filter: { type: 'highpass', f: 4500 }
    });
  } else if (s < 0.7) {
    thump(voice, t, 0.1 + 0.34 * s, 150);
  } else {
    // Rubber squeak: a quick upward chirp through a lowpass.
    tone(voice, {
      t,
      f: 700,
      f2: 1500,
      dur: 0.11,
      g: 0.12,
      type: 'sawtooth',
      attack: 0.008,
      filter: { type: 'lowpass', f: 2400, q: 3 }
    });
    thump(voice, t, 0.2, 150);
  }
}

function toyGrab(voice: Voice, t: number) {
  noise(voice, {
    t,
    dur: 0.012,
    g: 0.1,
    filter: { type: 'bandpass', f: 3000, q: 1.2 }
  });
  tone(voice, { t, f: 900, f2: 700, dur: 0.022, g: 0.05 });
}

// --- The room --------------------------------------------------------------

function playerJoin(voice: Voice, t: number) {
  tone(voice, { t, f: 300, f2: 700, sweep: 0.05, dur: 0.09, g: 0.2 });
  mallet(voice, t + 0.05, scale(2), 0.13, 0.16);
}

function playerReady(voice: Voice, t: number) {
  mallet(voice, t, scale(1), 0.16, 0.12);
  mallet(voice, t + 0.06, scale(3), 0.18, 0.18);
}

function playerPlayed(voice: Voice, t: number, e: Of<'player-played'>) {
  thump(voice, t, 0.28);
  // One note higher per Player in, up to the last one.
  mallet(voice, t + 0.01, scale(e.count - 3), 0.1, 0.16);
}

function uiClick(voice: Voice, t: number) {
  noise(voice, {
    t,
    dur: 0.01,
    g: 0.09,
    filter: { type: 'bandpass', f: 2500, q: 1 }
  });
  tone(voice, { t, f: 1000, f2: 640, dur: 0.02, g: 0.08 });
}

// The last seconds of this Player's own turn, higher as they run out.
function tick(voice: Voice, t: number, e: Of<'tick'>) {
  const urgency = Math.max(0, 5 - e.secondsLeft);
  mallet(voice, t, scale(urgency), 0.13 + urgency * 0.015, 0.09);
}

// --- The Round -------------------------------------------------------------

function gameStart(voice: Voice, t: number) {
  const end = riffle(voice, t, 11, 0.034, 0.12);
  thump(voice, end, 0.26);
  mallet(voice, end, scale(0), 0.15, 0.2);
  mallet(voice, end + 0.07, scale(3), 0.17, 0.28);
}

function roundStart(voice: Voice, t: number, e: Of<'round-start'>) {
  const end = riffle(voice, t, 5, 0.026, 0.11);
  mallet(voice, end, scale(-2), 0.14, 0.2);
  // The Judge gets the bench: a tap of wood under the note.
  if (e.isJudge) wood(voice, end + 0.08, 0.2);
}

function judgingStart(voice: Voice, t: number, e: Of<'judging-start'>) {
  // The answers being swept to the middle, then a beat of suspense.
  noise(voice, {
    t,
    dur: 0.24,
    g: 0.16,
    shape: 'swell',
    kind: 'pink',
    filter: { type: 'bandpass', f: 600, f2: 2800, q: 1 }
  });
  thump(voice, t + 0.24, 0.26, 130);
  if (!e.isJudge) return;
  // Their move: a call, a fourth up.
  mallet(voice, t + 0.24, scale(3), 0.13, 0.12);
  mallet(voice, t + 0.31, scale(5), 0.15, 0.2);
}

/** Hard wood on wood. */
function wood(voice: Voice, t: number, g: number) {
  noise(voice, {
    t,
    dur: 0.012,
    g: g * 0.7,
    filter: { type: 'bandpass', f: 2200, q: 0.8 }
  });
  tone(voice, { t, f: 210, f2: 120, dur: 0.1, g });
  [520, 1130, 1790].forEach((f, i) =>
    tone(voice, { t, f, dur: 0.06 - i * 0.014, g: g * 0.4 * 0.6 ** i })
  );
}

function gavel(voice: Voice, t: number, e: Of<'gavel'>) {
  voice.setWet(0.34);
  wood(voice, t, e.strike === 0 ? 0.32 : 0.38);
}

function roundWon(voice: Voice, t: number, e: Of<'round-won'>) {
  // Rises out of the gavel's hit.
  const at = t + GAVEL_HIT + 0.03;
  const run = e.isSelf ? [0, 2, 3, 5] : [0, 2, 3];
  const g = e.isSelf ? 0.2 : 0.14;
  run.forEach((step, i) => bell(voice, at + i * 0.058, scale(step), g, 0.2));
  const last = at + run.length * 0.058;
  bell(voice, last, scale(e.isSelf ? 7 : 5), g * 1.1, e.isSelf ? 0.6 : 0.42);
  if (!e.isSelf) return;
  voice.setWet(0.28);
  // This Player's own point: the chord under it, and a glint on top.
  [0, 2, 3].forEach((step, i) =>
    bell(voice, last + i * 0.012, scale(step), g * 0.4, 0.5)
  );
  bell(voice, last + 0.09, scale(10), g * 0.35, 0.4);
}

function roundAborted(voice: Voice, t: number) {
  // Two notes down: a shrug, not a punishment.
  mallet(voice, t, scale(1), 0.17, 0.14);
  mallet(voice, t + 0.11, scale(-3), 0.2, 0.26);
  thump(voice, t + 0.11, 0.16, 140);
}

function gameEnd(voice: Voice, t: number, e: Of<'game-end'>) {
  const win = e.isSelfWinner;
  const run = win ? [0, 2, 3, 5, 7, 8] : [0, 2, 3, 5];
  const g = win ? 0.15 : 0.13;
  run.forEach((step, i) => bell(voice, t + i * 0.066, scale(step), g, 0.24));
  const at = t + run.length * 0.066 + 0.03;
  thump(voice, at, 0.3);
  // Strummed, so the notes don't stack into one peak.
  const chord = win ? [0, 2, 3, 5, 7] : [0, 3, 5];
  chord.forEach((step, i) =>
    bell(voice, at + i * 0.014, scale(step), g * 0.42, win ? 1.05 : 0.7)
  );
  voice.setWet(win ? 0.3 : 0.22);
  if (!win) return;
  [10, 12].forEach((step, i) =>
    bell(voice, at + 0.12 + i * 0.09, scale(step), g * 0.28, 0.4)
  );
}

/**
 * Schedules the sound of one event on `voice` at time `t`. The switch is
 * exhaustive: a new FxEvent type fails to compile here until it has a recipe.
 * @example renderEvent(voice, ctx.currentTime, { type: 'ui-click' });
 */
export function renderEvent(voice: Voice, t: number, event: FxEvent) {
  switch (event.type) {
    case 'card-deal':
      return cardDeal(voice, t);
    case 'card-slide':
      return cardSlide(voice, t);
    case 'card-flip':
      return cardFlip(voice, t, event);
    case 'card-hover':
      return cardHover(voice, t);
    case 'card-select':
      return cardSelect(voice, t);
    case 'toy-hit':
      return toyHit(voice, t, event);
    case 'toy-grab':
      return toyGrab(voice, t);
    case 'player-join':
      return playerJoin(voice, t);
    case 'player-ready':
      return playerReady(voice, t);
    case 'game-start':
      return gameStart(voice, t);
    case 'round-start':
      return roundStart(voice, t, event);
    case 'player-played':
      return playerPlayed(voice, t, event);
    case 'judging-start':
      return judgingStart(voice, t, event);
    case 'gavel':
      return gavel(voice, t, event);
    case 'round-won':
      return roundWon(voice, t, event);
    case 'round-aborted':
      return roundAborted(voice, t);
    case 'game-end':
      return gameEnd(voice, t, event);
    case 'tick':
      return tick(voice, t, event);
    case 'ui-click':
      return uiClick(voice, t);
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

// Whatever carries a note keeps its pitch; effects get a little random detune.
const EFFECTS = new Set<FxEvent['type']>([
  'card-deal',
  'card-slide',
  'card-hover',
  'card-select',
  'toy-hit',
  'toy-grab',
  'gavel',
  'ui-click'
]);

/** Pitch jitter amount for an event type (fraction, e.g. 0.05 = ±5%). */
export function pitchJitter(type: FxEvent['type']) {
  return EFFECTS.has(type) ? 0.05 : 0;
}
