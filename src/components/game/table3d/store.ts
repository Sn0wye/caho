'use client';

import { create } from 'zustand';
import type { CursorPosition } from '@/contracts';
import type { Vec3 } from './space';

// What the 3D table's layers share besides the game itself. Layers never import
// each other; they meet here and in `useGame()`.

export type CameraView = 'seat' | 'top' | 'free';

type Table3DStore = {
  // Whether the curtain is up: false while the table loads and builds its
  // shaders (see scene/warm-up.tsx). Entrances wait for it.
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
  // The answer (index into the sorted answers) under this Player's pointer.
  hoveredAnswer: number | null;
  setHoveredAnswer: (index: number | null) => void;
  // Whether it is on the Round's Black Card, or on one of this Player's picks.
  isRoundHovered: boolean;
  setRoundHovered: (isHovered: boolean) => void;
  // Overrides the broadcast cursor while the pointer is on something that
  // isn't flat on the felt (a Hand card, a lifted answer). See CursorBroadcast.
  cursorPin: CursorPosition | null;
  setCursorPin: (pin: CursorPosition | null) => void;
  // True while something is being dragged (a card, a toy): the camera must not
  // move with the pointer.
  isDragging: boolean;
  setDragging: (isDragging: boolean) => void;
  // The view the camera should hold. 'free' once the Player orbits by hand.
  cameraView: CameraView;
  setCameraView: (view: CameraView) => void;
  isMuted: boolean;
  toggleMuted: () => void;
  // Whether hovering a card on the table shows it in the corner.
  hasPreview: boolean;
  togglePreview: () => void;
};

const MUTED_KEY = 'caho:table3d-muted';
const PREVIEW_KEY = 'caho:table3d-preview';

export const useTable3D = create<Table3DStore>(set => ({
  isOpen: false,
  setOpen: isOpen => set({ isOpen }),
  hoveredAnswer: null,
  setHoveredAnswer: hoveredAnswer => set({ hoveredAnswer }),
  isRoundHovered: false,
  setRoundHovered: isRoundHovered => set({ isRoundHovered }),
  cursorPin: null,
  setCursorPin: cursorPin => set({ cursorPin }),
  isDragging: false,
  setDragging: isDragging => set({ isDragging }),
  cameraView: 'seat',
  setCameraView: cameraView => set({ cameraView }),
  isMuted:
    typeof localStorage !== 'undefined' &&
    localStorage.getItem(MUTED_KEY) === '1',
  toggleMuted: () =>
    set(state => {
      localStorage.setItem(MUTED_KEY, state.isMuted ? '0' : '1');
      return { isMuted: !state.isMuted };
    }),
  hasPreview:
    typeof localStorage === 'undefined' ||
    localStorage.getItem(PREVIEW_KEY) !== '0',
  togglePreview: () =>
    set(state => {
      localStorage.setItem(PREVIEW_KEY, state.hasPreview ? '0' : '1');
      return { hasPreview: !state.hasPreview };
    })
}));

// Shadows are redrawn only when something that casts one on the table moves.
// Whoever moves it says so; the env layer redraws them once per frame at most.
let areShadowsDirty = true;
export const shadows = {
  /**
   * @example
   * if (body.isMoving) shadows.invalidate();
   */
  invalidate() {
    areShadowsDirty = true;
  },
  take() {
    const wasDirty = areShadowsDirty;
    areShadowsDirty = false;
    return wasDirty;
  }
};

// One-shot moments, for sound and particles. Not state: nothing replays them.
export type FxEvent =
  // Cards, emitted by the cards layer where the card is.
  | { type: 'card-deal'; at?: Vec3 }
  | { type: 'card-slide'; at?: Vec3 }
  // `beat`: which answer turned up, 0 first, so the sound can climb.
  | { type: 'card-flip'; at?: Vec3; beat?: number }
  | { type: 'card-hover'; at?: Vec3 }
  | { type: 'card-select'; at?: Vec3 }
  // Toys, emitted by the physics layer; `strength` 0 to 1.
  | {
      type: 'toy-hit';
      toy: 'die' | 'chip' | 'duck';
      strength: number;
      at?: Vec3;
    }
  | { type: 'toy-grab' }
  // Each time the Judge's gavel lands: `strike` 0, then 1.
  | { type: 'gavel'; strike: number; at?: Vec3 }
  // The game, emitted by useGameFx from state changes.
  | { type: 'player-join'; playerId: string }
  | { type: 'player-ready'; playerId: string }
  | { type: 'game-start' }
  // `isJudge`: this Player judges.
  | { type: 'round-start'; isJudge: boolean }
  // `count`: how many have played this Round, this one included.
  | { type: 'player-played'; playerId: string; count: number }
  | { type: 'judging-start'; isJudge: boolean }
  | { type: 'round-won'; playerId: string; isSelf: boolean }
  | { type: 'round-aborted' }
  | { type: 'game-end'; isSelfWinner: boolean }
  // Each of the last seconds of this Player's own turn, emitted by the HUD.
  | { type: 'tick'; secondsLeft: number }
  | { type: 'ui-click' };

type FxListener = (event: FxEvent) => void;

const listeners = new Set<FxListener>();

/**
 * @example
 * fx.emit({ type: 'card-flip', at: [0, 0.1, 0] });
 * useEffect(() => fx.on(event => event.type === 'round-won' && burst()), []);
 */
export const fx = {
  emit(event: FxEvent) {
    for (const listener of listeners) listener(event);
  },
  on(listener: FxListener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
};
