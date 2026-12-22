import {
  Color,
  Matrix4,
  Quaternion,
  Vector3,
  type Camera,
  type Material,
  type Mesh,
  type MeshBasicMaterial
} from 'three';
import type { WhiteCard } from '@/schemas';
import { faceKey, type CardFace, type CardKind, type FaceSpec } from './art';
import { makeTarget, type Target } from './poses';

// One physical card. It never teleports: each frame it chases the target of
// its active step, flying in an arc on real trips and springing on small
// moves (hover, a Hand closing up).

export type FrameContext = {
  now: number;
  dt: number;
  camera: Camera & { fov?: number; aspect?: number };
  // Updated from the Room each frame (cursors, hover), never React state.
  hoveredHandId: string | null;
  hoveredHandSlot: number | null;
  hoveredAnswer: number | null;
  liftedAnswer: number | null;
  chosenAnswer: number | null;
  // Other Players' Hand slot under their cursor, by Player id.
  heldLift: Map<string, number>;
  // How much of each other Player's Hand is up (`nearCameraFade`), by id.
  seatShown: Map<string, number>;
};

export type Aim = (ctx: FrameContext, out: Target) => void;

export type CardFx =
  | 'card-deal'
  | 'card-slide'
  | 'card-flip'
  | 'card-hover'
  | 'card-select';

// A step starts at `at` (seconds, same clock as FrameContext.now) and holds
// until the next one. A leaving step flies the card off and shrinks it away.
export type Step = {
  at: number;
  aim: Aim;
  // Its target moves with the camera: once there, the card sticks to it. Any
  // spring in between would make it swim while the camera turns.
  isRigid?: boolean;
  isLeaving?: boolean;
  fx?: CardFx;
  // How far into a sequence it is, for a sound that climbs.
  beat?: number;
};

export type Glow = { color: string; strength: number } | null;

// What the card is for, which decides what pointer input does to it.
export type Role =
  | {
      type: 'hand';
      slot: number;
      size: number;
      isHoverable: boolean;
      isSelectable: boolean;
    }
  | { type: 'staged'; isClickable: boolean }
  | { type: 'answer'; index: number }
  // The Round's Black Card while playing.
  | { type: 'hero' }
  | null;

type Flight = {
  from: Vector3;
  fromQuaternion: Quaternion;
  fromScale: number;
  start: number;
  duration: number;
  arc: number;
};

// How fast a card closes in on its target once it is there or thereabouts:
// the time constant of a critically damped spring, in seconds. Cards settle,
// they don't bounce. This Player's Hand answers the pointer at once, like
// flicking through real cards.
const SETTLE = 0.05;
const HAND_SETTLE = 0.022;
// Every trip on the table fits in this window: long enough to follow with the
// eye, short enough that nobody waits for it.
const FLIGHT_MIN = 0.13;
const FLIGHT_MAX = 0.34;
// Closer than this to where it is going, a card is there.
const REST_DISTANCE = 0.00002;

const tmp = makeTarget();
const matrix = new Matrix4();
const inverse = new Matrix4();
const scaleVector = new Vector3();
const delta = new Vector3();
const pull = new Vector3();

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
// Leaves the hand fast and brakes on the felt.
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const smoothstep = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export class CardEntity {
  readonly id: string;
  kind: CardKind;
  face: FaceSpec;
  // Overrides `face` per frame (the hero shows the answer in focus).
  faceFn: ((ctx: FrameContext) => FaceSpec) | null = null;
  glowFn: ((ctx: FrameContext) => Glow) | null = null;
  role: Role = null;
  // This Player's own card behind it, for select / unselect.
  card: WhiteCard | null = null;
  // A freshly dealt card waits on the deck (hidden) until then.
  readyAt = 0;
  // Ignores the pointer until then (an answer still face down in the pile).
  interactiveAt = 0;
  // Where it goes when nothing claims it any more.
  sink: Aim;
  // Dimmed while it can't be played: a Judge's Hand, a waiting one.
  isDimmed = false;
  // The Player holding it, for a Hand that folds away near the camera.
  seatId: string | null = null;
  // Off for a card floating over others that must stay readable.
  castsShadow = true;
  // This Player's Hand draws over the world (see CardMesh).
  isOverlay = false;
  renderOrder = 0;

  steps: Step[] = [];
  private activeStep: Step | null = null;
  private aim: Aim | null = null;

  space: Target['space'] = 'world';
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  scale = 1;
  private readonly velocity = new Vector3();
  private scaleVelocity = 0;
  private flight: Flight | null = null;
  private readonly last = makeTarget();
  private hasLast = false;

  isBorn = false;
  isLeaving = false;
  isGone = false;
  // Shrinks to nothing as the card leaves: 1 whole, 0 gone.
  presence = 1;
  glowOpacity = 0;
  readonly glowColor = new Color();
  // Pose in world space this frame (camera-space cards resolved).
  readonly world = new Matrix4();

  // Whether the last `update` moved it: a card at rest costs nothing.
  hasMoved = true;
  // Whether its mesh has been put where it is since it mounted.
  isPlaced = false;

  mesh: Mesh | null = null;
  glowMesh: Mesh | null = null;
  drawnFace: CardFace | null = null;
  drawnFaceKey: string | null = null;
  // The mesh's [face, back] pair, reused every frame.
  readonly materials: Material[] = [];
  glowMaterial: MeshBasicMaterial | null = null;
  private cachedSpec: FaceSpec | null = null;
  private cachedKey = '';

  constructor(
    id: string,
    kind: CardKind,
    face: FaceSpec,
    spawn: Target,
    sink: Aim
  ) {
    this.id = id;
    this.kind = kind;
    this.face = face;
    this.sink = sink;
    this.space = spawn.space;
    this.position.copy(spawn.position);
    this.quaternion.copy(spawn.quaternion);
    this.scale = spawn.scale;
  }

  // Drawn as one of many identical backs (see CardWorld.backs) rather than as
  // its own mesh: nobody here may read it.
  get isHidden() {
    return this.face.kind === 'hidden';
  }

  // What to draw on the face now, and its key.
  currentFace(ctx: FrameContext): { spec: FaceSpec; key: string } {
    const spec = this.faceFn ? this.faceFn(ctx) : this.face;
    if (spec !== this.cachedSpec) {
      this.cachedSpec = spec;
      this.cachedKey = faceKey(spec);
    }
    return { spec, key: this.cachedKey };
  }

  setSteps(steps: Step[]) {
    this.steps = steps.map(step =>
      step.at < this.readyAt ? { ...step, at: this.readyAt } : step
    );
    this.activeStep = null;
  }

  leave(now: number) {
    if (this.isLeaving) return;
    this.setSteps([{ at: now, aim: this.sink, isLeaving: true }]);
  }

  // Back from the dead: a leaving card claimed again before it vanished.
  revive() {
    this.isLeaving = false;
    this.presence = 1;
  }

  update(ctx: FrameContext) {
    const { now } = ctx;
    let active: Step | null = null;
    for (const step of this.steps) if (step.at <= now) active = step;

    if (active && active !== this.activeStep) {
      this.activeStep = active;
      this.aim = active.aim;
      this.activate(active, ctx);
    }
    this.hasMoved = false;
    if (!this.isBorn) return;

    const aim = this.aim;
    if (aim) {
      aim(ctx, tmp);
      if (tmp.space !== this.space) this.moveToSpace(tmp.space, ctx.camera);
      this.last.space = tmp.space;
      this.last.position.copy(tmp.position);
      this.last.quaternion.copy(tmp.quaternion);
      this.last.scale = tmp.scale;
      this.hasLast = true;
    }
    if (!this.hasLast) return;
    const target = this.last;

    const flight = this.flight;
    if (flight) {
      this.hasMoved = true;
      const t = Math.min(1, (now - flight.start) / flight.duration);
      // No overshoot: a card slides to its place and stops.
      const move = easeOut(t);
      this.position.lerpVectors(flight.from, target.position, move);
      this.position.y += Math.sin(Math.PI * Math.min(1, t * 1.08)) * flight.arc;
      this.quaternion.slerpQuaternions(
        flight.fromQuaternion,
        target.quaternion,
        easeInOut(t)
      );
      this.scale = flight.fromScale + (target.scale - flight.fromScale) * move;
      if (this.isLeaving) this.presence = 1 - smoothstep(0.5, 1, t);
      if (t >= 1) {
        this.flight = null;
        this.velocity.set(0, 0, 0);
        this.scaleVelocity = 0;
        if (this.isLeaving) this.isGone = true;
      }
      return;
    }
    if (this.isLeaving) {
      this.isGone = true;
      return;
    }

    delta.subVectors(this.position, target.position);
    const turn = 1 - Math.abs(this.quaternion.dot(target.quaternion));
    const isAtRest =
      delta.lengthSq() < REST_DISTANCE * REST_DISTANCE &&
      this.velocity.lengthSq() < 1e-6 &&
      Math.abs(this.scale - target.scale) < 0.0002 &&
      turn < 1e-7;
    if (isAtRest) return;
    this.hasMoved = true;

    if (this.activeStep?.isRigid) {
      this.position.copy(target.position);
      this.quaternion.copy(target.quaternion);
      this.scale = target.scale;
      this.velocity.set(0, 0, 0);
      this.scaleVelocity = 0;
      return;
    }

    // The exact solution of a critically damped spring, so a card moves the
    // same at 60 and at 120 frames a second.
    const settle = this.space === 'camera' ? HAND_SETTLE : SETTLE;
    const { dt } = ctx;
    const decay = Math.exp(-dt / settle);
    // x(t) = (d + (v + d/s)·t)·e^(-t/s), v(t) = (v - (v + d/s)·t/s)·e^(-t/s)
    pull
      .copy(delta)
      .multiplyScalar(1 / settle)
      .add(this.velocity);
    this.position
      .copy(target.position)
      .addScaledVector(delta, decay)
      .addScaledVector(pull, dt * decay);
    this.velocity.addScaledVector(pull, -dt / settle).multiplyScalar(decay);
    this.quaternion.slerp(target.quaternion, 1 - Math.exp(-dt / settle));
    const scaleGap = this.scale - target.scale;
    const scalePull = this.scaleVelocity + scaleGap / settle;
    this.scale = target.scale + (scaleGap + scalePull * dt) * decay;
    this.scaleVelocity =
      (this.scaleVelocity - (scalePull * dt) / settle) * decay;
  }

  // Resolves this frame's pose to world space.
  resolve(camera: Camera) {
    scaleVector.setScalar(this.scale * this.presence);
    this.world.compose(this.position, this.quaternion, scaleVector);
    if (this.space === 'camera') {
      this.world.premultiply(camera.matrixWorld);
    }
    return this.world;
  }

  private activate(step: Step, ctx: FrameContext) {
    step.aim(ctx, tmp);
    if (step.isLeaving) this.isLeaving = true;
    else if (this.isLeaving) this.revive();

    if (!this.isBorn) {
      this.isBorn = true;
      this.startFlight(ctx, tmp);
      return;
    }
    const isSame =
      this.hasLast &&
      tmp.space === this.last.space &&
      tmp.position.distanceTo(this.last.position) < 0.012 &&
      tmp.quaternion.angleTo(this.last.quaternion) < 0.12 &&
      Math.abs(tmp.scale - this.last.scale) < 0.04;
    if (!isSame || step.isLeaving) this.startFlight(ctx, tmp);
  }

  // Read and cleared by the world, which throttles and emits it.
  pendingFx: { type: CardFx; beat?: number } | null = null;

  private startFlight(ctx: FrameContext, target: Target) {
    if (target.space !== this.space) this.moveToSpace(target.space, ctx.camera);
    const distance = this.position.distanceTo(target.position);
    const turn = this.quaternion.angleTo(target.quaternion);
    const isFlip = turn > Math.PI * 0.55;
    const isCamera = target.space === 'camera';
    // A low arc: enough to clear the felt, not a throw.
    let arc = distance > 0.14 ? Math.min(0.09, 0.015 + distance * 0.08) : 0;
    if (isFlip)
      arc = Math.max(arc, 0.05 + 0.05 * Math.max(this.scale, target.scale));
    if (isCamera) arc *= 0.25;
    this.flight = {
      from: this.position.clone(),
      fromQuaternion: this.quaternion.clone(),
      fromScale: this.scale,
      start: ctx.now,
      duration: Math.min(
        FLIGHT_MAX,
        FLIGHT_MIN + distance * 0.13 + (isFlip ? 0.06 : 0) + turn * 0.015
      ),
      arc
    };
    const step = this.activeStep;
    if (step?.fx && !this.pendingFx) {
      this.pendingFx = { type: step.fx, beat: step.beat };
    }
  }

  private moveToSpace(space: Target['space'], camera: Camera) {
    scaleVector.setScalar(this.scale);
    matrix.compose(this.position, this.quaternion, scaleVector);
    if (space === 'camera') {
      inverse.copy(camera.matrixWorld).invert();
      matrix.premultiply(inverse);
    } else {
      matrix.premultiply(camera.matrixWorld);
    }
    matrix.decompose(this.position, this.quaternion, scaleVector);
    this.scale = scaleVector.x;
    this.space = space;
    this.velocity.set(0, 0, 0);
    if (this.flight) {
      // Re-express the flight's origin in the new space too.
      scaleVector.setScalar(this.flight.fromScale);
      matrix.compose(this.flight.from, this.flight.fromQuaternion, scaleVector);
      matrix.premultiply(space === 'camera' ? inverse : camera.matrixWorld);
      matrix.decompose(
        this.flight.from,
        this.flight.fromQuaternion,
        scaleVector
      );
      this.flight.fromScale = scaleVector.x;
    }
  }
}
