'use client';

import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent,
  type PointerEvent,
  type ReactNode
} from 'react';
import { Canvas } from '@react-three/fiber';
import { cn } from '@/utils/cn';
import { useGame } from '@/hooks/game';
import { useJudgePick } from '../round/use-judge-pick';
import { ResolutionGuard } from './scene/resolution-guard';
import { WarmUp } from './scene/warm-up';
import {
  CAMERA_DISTANCE,
  CAMERA_FOV,
  CAMERA_HEIGHT,
  CAMERA_TARGET_OFFSET
} from './space';
import { useTable3D } from './store';
import { RESULT_SKIPPABLE } from './tempo';
import { JudgeProvider, useGameFx, useSeats, useStage } from './use-table';

// Each layer is its own chunk behind its own error boundary, so one broken
// layer never takes the table down with it. See README.md for who owns what.
const Environment3D = lazy(() => import('./scene/environment'));
const Cards3D = lazy(() => import('./cards/cards-3d'));
const Players3D = lazy(() => import('./players/players-3d'));
const CameraRig = lazy(() => import('./camera/camera-rig'));
const Toys3D = lazy(() => import('./toys/toys-3d'));
const Hud = lazy(() => import('./hud/hud'));
const Sound = lazy(() => import('./audio/sound'));

// Sharper than this can't be seen on a table; less than the lower bound can.
const MAX_DPR = 2;
const MIN_DPR = 1.25;
const DPR_STEP = 0.25;

// What the table opens with, and how long the curtain waits for each: the game
// doesn't hang on a slow download of the toys' physics or the sounds.
const OPENING_LAYERS: [LayerName, number][] = [
  ['env', 5000],
  ['players', 5000],
  ['cards', 5000],
  ['camera', 5000],
  ['toys', 1500],
  // Opening the audio device holds the page for a moment.
  ['sound', 1500]
];

type LayerName =
  | 'env'
  | 'cards'
  | 'players'
  | 'camera'
  | 'toys'
  | 'hud'
  | 'sound';

/**
 * The WebGL table: one scene for the whole Room, from lobby to podium.
 * `?layers=env,cards` in the URL mounts only those layers (for debugging).
 *
 * @example
 * <GameContextProvider ...><Table3D /></GameContextProvider>
 */
export function Table3D() {
  const judge = useJudgePick();
  const { self } = useSeats();
  useGameFx();

  const enabled = useMemo(() => {
    const only = new URLSearchParams(window.location.search).get('layers');
    return only ? new Set(only.split(',')) : null;
  }, []);
  const [mounted, setMounted] = useState<ReadonlySet<LayerName>>(new Set());
  const markMounted = useCallback(
    (name: LayerName) => setMounted(before => new Set(before).add(name)),
    []
  );
  const layer = (name: LayerName, Layer: ComponentType) =>
    !enabled || enabled.has(name) ? (
      <LayerBoundary name={name} onFail={markMounted}>
        <Suspense fallback={null}>
          <Layer />
          <OnMount name={name} run={markMounted} />
        </Suspense>
      </LayerBoundary>
    ) : null;

  const areLayersMounted = OPENING_LAYERS.every(
    ([name]) => mounted.has(name) || (enabled && !enabled.has(name))
  );
  useEffect(() => {
    const timeouts = OPENING_LAYERS.map(([name, patience]) =>
      setTimeout(() => markMounted(name), patience)
    );
    return () => timeouts.forEach(clearTimeout);
  }, [markMounted]);
  // Nothing is drawn until every shader is built.
  const [isBuilt, setBuilt] = useState(false);
  const isOpen = useTable3D(state => state.isOpen);
  const [maxDpr, setMaxDpr] = useState(MAX_DPR);
  const skipResult = useSkipResult();

  // Where the camera starts, before the rig takes over: seated at this
  // Player's place.
  const direction = self?.direction ?? { x: 0, y: 1 };

  return (
    <JudgeProvider value={judge}>
      <main
        data-testid="table-3d"
        className="relative min-h-0 w-full flex-1 overflow-hidden bg-[#07060a] select-none"
        onContextMenu={event => event.preventDefault()}
        {...skipResult}
      >
        <Canvas
          shadows
          frameloop={isBuilt ? 'always' : 'never'}
          dpr={[1, maxDpr]}
          gl={{
            antialias: true,
            // Opaque: the browser needn't blend the page under it.
            alpha: false,
            powerPreference: 'high-performance'
          }}
          camera={{
            fov: CAMERA_FOV,
            near: 0.05,
            far: 60,
            position: [
              direction.x * CAMERA_DISTANCE,
              CAMERA_HEIGHT,
              direction.y * CAMERA_DISTANCE
            ]
          }}
          onCreated={({ camera }) =>
            camera.lookAt(
              direction.x * CAMERA_TARGET_OFFSET,
              0,
              direction.y * CAMERA_TARGET_OFFSET
            )
          }
        >
          {layer('env', Environment3D)}
          {layer('players', Players3D)}
          {layer('cards', Cards3D)}
          {layer('toys', Toys3D)}
          {layer('camera', CameraRig)}
          <WarmUp isMounted={areLayersMounted} onBuilt={() => setBuilt(true)} />
          <ResolutionGuard
            onSlow={() => setMaxDpr(dpr => Math.max(MIN_DPR, dpr - DPR_STEP))}
          />
        </Canvas>
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-0 bg-[#07060a] transition-opacity duration-200',
            isOpen && 'opacity-0'
          )}
        />
        {/* The only post effect: darker corners, for free. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(0,0,0,0.38)_100%)]"
        />
        {layer('hud', Hud)}
        {layer('sound', Sound)}
      </main>
    </JudgeProvider>
  );
}

// Runs once the layer beside it (inside the same Suspense) is on stage.
function OnMount({
  name,
  run
}: {
  name: LayerName;
  run: (name: LayerName) => void;
}) {
  useEffect(() => run(name), [name, run]);
  return null;
}

// A click on the table (not a drag) sends a result that has been read on its
// way: nobody has to wait for the next Round.
function useSkipResult() {
  const { dismissResult } = useGame();
  const stage = useStage();
  const shownAt = useRef(0);
  const isResult = stage.kind === 'result';
  useEffect(() => {
    if (isResult) shownAt.current = performance.now();
  }, [isResult]);

  const press = useRef({ x: 0, y: 0 });
  return {
    onPointerDown: (event: PointerEvent) => {
      press.current = { x: event.clientX, y: event.clientY };
    },
    onClick: (event: MouseEvent) => {
      const { x, y } = press.current;
      if (
        isResult &&
        event.target instanceof HTMLCanvasElement &&
        Math.hypot(event.clientX - x, event.clientY - y) < 6 &&
        performance.now() - shownAt.current > RESULT_SKIPPABLE * 1000
      ) {
        dismissResult();
      }
    }
  };
}

type LayerBoundaryProps = {
  name: LayerName;
  onFail: (name: LayerName) => void;
  children: ReactNode;
};

class LayerBoundary extends Component<LayerBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`[table3d] layer "${this.props.name}" crashed`, error);
    this.props.onFail(this.props.name);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
