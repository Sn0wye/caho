'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  LatheGeometry,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { merge, painted } from '../merge';
import { useWarm } from '../scene/warm-up';
import { FLOOR_Y, nearCameraFade, type Seat3D, type Vec3 } from '../space';
import { fx, useTable3D } from '../store';
import {
  badge,
  drawMedallion,
  drawNameplate,
  LABEL_PX,
  PLATE_CAP_PX,
  PLATE_PAD,
  PLATE_ROW,
  useFontsReady,
  type NameplateTag
} from './labels';

// What a pawn is doing, derived from the game by Players3D.
export type PawnMood =
  | 'idle'
  | 'waiting'
  | 'ready'
  | 'thinking'
  | 'played'
  | 'winner'
  | 'champion';

export type PawnRole = {
  mood: PawnMood;
  hasCrown: boolean;
  tag: NameplateTag;
};

type PawnProps = {
  seat: Seat3D;
  role: PawnRole;
  // Seconds to wait before dropping in (staggers the first mount).
  dropDelay: number;
  isLeaving: boolean;
  // Where to look instead of its own cursor (e.g. the Round's winner).
  focus: Vec3 | null;
};

// Pawn-local heights, from the floor up. The head clears the held Hand.
const HEAD_Y = 1.245;
const HEAD_RADIUS = 0.118;
const NECK_Y = 1.11;
const TOP_Y = HEAD_Y + HEAD_RADIUS;
const DROP_HEIGHT = 1.5;
// Heavier than life: pawns land, they don't float.
const GRAVITY = 14;
const HOP = 1.9;
// The gavel comes down and everyone jumps a little.
const STARTLE = 0.95;
const CHEER = 3;
// A Round's winner jumps this many times; the champion keeps going.
const CHEERS = 3;
const CHAMPION_REST = 0.7;
// How quickly a pawn folds away from the camera or comes back, per second.
// Matches its Hand (see CardWorld).
const FOLD_RATE = 14;
const LEAVE_SECONDS = 0.24;
// Where each pawn stands and how much of it is there, by Player id. PawnShadows
// draws them all at once.
export const footprints = new Map<
  string,
  { x: number; z: number; y: number; size: number }
>();

// Springs run in steps no longer than this, so they feel the same at 60 and
// at 120 frames a second.
const MAX_STEP = 1 / 110;

function bodyProfile(): Vector2[] {
  const points = [
    [0, 0],
    [0.21, 0],
    [0.222, 0.02],
    [0.215, 0.05],
    [0.19, 0.072],
    [0.175, 0.095],
    [0.18, 0.115],
    [0.165, 0.135]
  ];
  // A concave skirt: flares at the foot, slim up to the collar.
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    points.push([0.05 + 0.11 * (1 - t) ** 2.6, 0.145 + t * 0.915]);
  }
  points.push(
    [0.07, 1.075],
    [0.115, 1.095],
    [0.122, 1.11],
    [0.115, 1.125],
    [0.07, 1.138],
    [0.05, 1.16],
    [0, 1.17]
  );
  return points.map(([r, y]) => new Vector2(r, y));
}

// Shared by every pawn, each a single draw call.
const BODY = mergeGeometries([
  new LatheGeometry(bodyProfile(), 40),
  new SphereGeometry(HEAD_RADIUS, 32, 22).translate(0, HEAD_Y, 0)
]);
const COLLAR = new TorusGeometry(0.123, 0.011, 8, 40).rotateX(Math.PI / 2);
const MEDALLION = medallionGeometry();
const PLANE = new PlaneGeometry(1, 1);
const DOT = new SphereGeometry(0.0115, 10, 6);
const DOTS = 3;
const BUBBLE = mergeGeometries([
  new SphereGeometry(0.0066, 10, 6).translate(-0.05, -0.05, 0),
  new SphereGeometry(0.011, 10, 6).translate(-0.035, -0.032, 0),
  new CapsuleGeometry(0.026, 0.07, 6, 14)
    .rotateZ(Math.PI / 2)
    .translate(0.035, 0, 0)
]);
const CROWN = crownGeometry();

// The coin on a pawn's face: the picture, in a rim that takes its colour from
// the picture's own border (see drawMedallion).
function medallionGeometry() {
  const rim = new CylinderGeometry(0.07, 0.072, 0.03, 36).rotateX(Math.PI / 2);
  const uv = rim.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.004);
  const face = new CircleGeometry(0.0605, 36).translate(0, 0, 0.0155);
  return mergeGeometries([rim, face]);
}

// Brass band, five points, a gem on each.
function crownGeometry() {
  const band = new CylinderGeometry(0.062, 0.056, 0.036, 32, 1, true);
  const parts = [painted(band.translate(0, 0.018, 0), '#f0c050')];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const x = Math.sin(angle) * 0.059;
    const z = Math.cos(angle) * 0.059;
    parts.push(
      painted(
        new ConeGeometry(0.014, 0.04, 10).translate(x, 0.054, z),
        '#f0c050'
      ),
      painted(new SphereGeometry(0.009, 8, 6).translate(x, 0.078, z), '#ff3a7d')
    );
  }
  return merge(parts);
}

const CROWN_MATERIAL = new MeshStandardMaterial({
  vertexColors: true,
  metalness: 0.75,
  roughness: 0.24,
  emissive: '#4a320a',
  side: DoubleSide
});
const BUBBLE_MATERIAL = new MeshLambertMaterial({
  color: '#f4f4f5',
  emissive: '#6b6b73'
});
const DOT_MATERIAL = new MeshLambertMaterial({ color: '#18181b' });

const GREY = new Color('#71717a');
const READY_GLOW = new Color('#34d399');
const noRaycast = () => null;
const scratch = new Vector3();
const forward = new Vector3();
const standsAt: Vec3 = [0, 0, 0];
const dotMatrix = new Matrix4();
// Height of the nameplate's bottom above the head top, bare and crowned.
const PLATE_Y = 0.015;
const PLATE_Y_CROWN = 0.1;
// Cap height of a nameplate's name on screen, in CSS px: readable at the far
// side of the table without ballooning for near pawns.
const PLATE_SCREEN_CAP = 14;
const PLATE_SCALE_MIN = 0.55;
const PLATE_SCALE_MAX = 2.2;
// The badge's diameter and its place on the plate's top right corner, in
// canvas px.
const BADGE_PX = 30;

type Spring = { x: number; v: number };

function spring(
  s: Spring,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
) {
  s.v += (stiffness * (target - s.x) - damping * s.v) * dt;
  s.x += s.v * dt;
}

function wrapAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * One other Player standing at the table: a tall glossy pawn in their seat
 * colour, with a medallion face, a nameplate, and whatever their role and mood
 * call for (crown, thinking bubble, check). Moves with springs, never state.
 * Casts no shadow: under a lamp hung over the middle it would fall on the
 * floor behind, where PawnShadows draws it.
 *
 * @example
 * <Pawn seat={seat} role={role} dropDelay={0} isLeaving={false} focus={null} />
 */
export function Pawn({ seat, role, dropDelay, isLeaving, focus }: PawnProps) {
  const { player, color } = seat;
  const isFontReady = useFontsReady();

  const root = useRef<Group>(null);
  const isWarm = useWarm(root);
  const body = useRef<Group>(null);
  const lean = useRef<Group>(null);
  const overlay = useRef<Group>(null);
  const billboard = useRef<Group>(null);
  const crown = useRef<Mesh>(null);
  const bubble = useRef<Group>(null);
  const dots = useRef<InstancedMesh>(null);
  const plateGroup = useRef<Group>(null);
  const badgeMesh = useRef<Mesh>(null);

  // Props the frame loop reads.
  const live = useRef({ seat, role, isLeaving, focus });
  useEffect(() => {
    live.current = { seat, role, isLeaving, focus };
  }, [seat, role, isLeaving, focus]);

  const sim = useRef({
    x: { x: seat.world[0], v: 0 },
    z: { x: seat.world[2], v: 0 },
    baseYaw: { x: seat.yaw, v: 0 },
    y: isLeaving ? 0 : DROP_HEIGHT,
    vy: 0,
    isAirborne: !isLeaving,
    delay: dropDelay,
    squash: { x: 0, v: 0 },
    look: { x: 0, v: 0 },
    lean: { x: 0, v: 0 },
    spin: { x: 0, v: 0 },
    spinTarget: 0,
    crown: { x: 0, v: 0 },
    bubble: { x: 0, v: 0 },
    badge: { x: 0, v: 0 },
    pop: 0,
    cheers: 0,
    nextCheer: 0,
    time: 0,
    hop: 0,
    // 1 standing, 0 folded away because the camera is in its place.
    shown: 1
  });

  useEffect(() => {
    const footprint = { x: 0, z: 0, y: 0, size: 0 };
    footprints.set(player.id, footprint);
    return () => {
      if (footprints.get(player.id) === footprint) footprints.delete(player.id);
    };
  }, [player.id]);

  // One-shot hops: played a card, got ready, the gavel fell.
  useEffect(
    () =>
      fx.on(event => {
        if (
          (event.type === 'player-played' || event.type === 'player-ready') &&
          event.playerId === player.id
        ) {
          sim.current.hop = HOP;
        } else if (event.type === 'gavel') sim.current.hop = STARTLE;
        else if (event.type === 'round-won' || event.type === 'game-end') {
          sim.current.cheers = 0;
          sim.current.nextCheer = 0;
        }
      }),
    [player.id]
  );

  const material = useMemo(
    () => new MeshStandardMaterial({ roughness: 0.2, envMapIntensity: 1 }),
    []
  );
  const collarMaterial = useMemo(
    () => new MeshLambertMaterial({ color: '#18161b' }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => collarMaterial.dispose(), [collarMaterial]);

  // A Player who dropped turns to stone until they are back.
  const isInactive = !player.isActive;
  useEffect(() => {
    material.color.set(color);
    if (isInactive) material.color.lerp(GREY, 0.85).multiplyScalar(0.5);
  }, [material, color, isInactive]);

  const isReadyGlow = role.mood === 'ready' || role.mood === 'played';
  useEffect(() => {
    collarMaterial.emissive.copy(isReadyGlow ? READY_GLOW : new Color(color));
    collarMaterial.emissiveIntensity = isReadyGlow ? 1.6 : 0.3;
  }, [collarMaterial, isReadyGlow, color]);

  const medallion = useMemo(
    () => drawMedallion(player.username, color, player.avatarUrl),
    // Redraw once the font is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.username, color, player.avatarUrl, isFontReady]
  );
  useEffect(() => () => medallion.dispose(), [medallion]);

  const plate = useMemo(
    () =>
      drawNameplate({
        name: player.username,
        score: player.score,
        color,
        isHost: player.isHost,
        tag: role.tag
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.username, player.score, color, player.isHost, role.tag, isFontReady]
  );
  useEffect(() => () => plate.texture.dispose(), [plate]);

  const badgeKind =
    role.mood === 'ready' || role.mood === 'played'
      ? 'check'
      : role.mood === 'waiting'
        ? 'wait'
        : null;
  const badgeMap = badge(badgeKind ?? 'check');

  useFrame(({ camera, size }, delta) => {
    const s = sim.current;
    const now = live.current;
    const dt = Math.min(delta, 1 / 20);
    const group = root.current;
    if (!group || !body.current || !lean.current || !overlay.current) return;

    if (s.delay > 0 || !isWarm.current) {
      if (useTable3D.getState().isOpen) s.delay -= dt;
      group.visible = false;
      return;
    }
    s.time += dt;

    const { mood } = now.role;
    const isCheering = mood === 'winner' || mood === 'champion';
    const steps = Math.ceil(dt / MAX_STEP);
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      // Glide to the seat when the table re-arranges.
      spring(s.x, now.seat.world[0], 90, 18, step);
      spring(s.z, now.seat.world[2], 90, 18, step);
      const yawGap = wrapAngle(now.seat.yaw - s.baseYaw.x);
      spring(s.baseYaw, s.baseYaw.x + yawGap, 90, 18, step);

      // Jumps: one-shot hops, and the winner's cheer.
      if (!s.isAirborne) {
        if (s.hop > 0) {
          s.vy = s.hop;
          s.hop = 0;
          s.isAirborne = true;
          s.squash.v -= 3;
        } else if (isCheering && (mood === 'champion' || s.cheers < CHEERS)) {
          s.nextCheer -= step;
          if (s.nextCheer <= 0) {
            s.vy = CHEER;
            s.isAirborne = true;
            s.squash.v -= 5;
            // One twirl, on the first jump.
            if (s.cheers === 0) s.spinTarget += Math.PI * 2;
            s.cheers++;
            s.nextCheer = mood === 'champion' ? CHAMPION_REST : 0.05;
          }
        }
      }
      if (s.isAirborne) {
        s.vy -= GRAVITY * step;
        s.y += s.vy * step;
        if (s.y <= 0 && s.vy < 0) {
          const impact = -s.vy;
          s.y = 0;
          s.squash.v += impact * 2.2;
          if (impact > 2.6) s.vy = impact * 0.22;
          else {
            s.vy = 0;
            s.isAirborne = false;
          }
        }
      }
      spring(s.squash, 0, 420, 17, step);
      spring(s.spin, s.spinTarget, 70, 15, step);
      // Only a celebration turns a pawn: everyone looks at the winner.
      let look = 0;
      let leaning = 0;
      if (now.focus) {
        const angle = Math.atan2(now.focus[0] - s.x.x, now.focus[2] - s.z.x);
        const relative = wrapAngle(angle - s.baseYaw.x);
        look = Math.max(-0.7, Math.min(0.7, relative)) * 0.55;
        leaning = 0.03;
      }
      spring(s.look, look, 90, 16, step);
      spring(s.lean, leaning, 90, 16, step);
      spring(s.crown, now.role.hasCrown ? 1 : 0, 220, 18, step);
      spring(s.bubble, mood === 'thinking' ? 1 : 0, 260, 20, step);
      spring(s.badge, badgeKind ? 1 : 0, 300, 18, step);
    }

    // Pop away when leaving.
    let scale = 1;
    if (now.isLeaving) {
      s.pop = Math.min(1, s.pop + dt / LEAVE_SECONDS);
      scale =
        s.pop < 0.3 ? 1 + s.pop * 0.6 : 1.18 * (1 - (s.pop - 0.3) / 0.7) ** 2;
    }
    // Next to the camera a pawn would wall off the felt: it folds away into
    // the floor. Checked every frame, the camera orbits.
    standsAt[0] = s.x.x;
    standsAt[2] = s.z.x;
    const goal = nearCameraFade(camera.position, standsAt) > 0.5 ? 1 : 0;
    if (s.shown !== goal) {
      const shown = goal + (s.shown - goal) * Math.exp(-dt * FOLD_RATE);
      s.shown = Math.abs(shown - goal) < 0.004 ? goal : shown;
    }
    scale *= s.shown;
    group.visible = scale > 0.004;
    const footprint = footprints.get(now.seat.player.id);
    if (footprint) {
      footprint.x = s.x.x;
      footprint.z = s.z.x;
      footprint.y = s.y;
      footprint.size = group.visible ? scale : 0;
    }
    if (!group.visible) return;

    const stretch = s.isAirborne ? Math.min(0.12, Math.abs(s.vy) * 0.03) : 0;
    const scaleY = 1 - s.squash.x + stretch;
    const scaleXZ = 1 + s.squash.x * 0.55 - stretch * 0.5;
    group.position.set(s.x.x, FLOOR_Y, s.z.x);
    group.scale.setScalar(scale);
    body.current.position.y = s.y;
    body.current.rotation.y = s.baseYaw.x + s.look.x + s.spin.x;
    body.current.scale.set(scaleXZ, scaleY, scaleXZ);
    lean.current.rotation.x = s.lean.x;

    // Overlays follow the head without squashing.
    const top = overlay.current.position;
    const reach = Math.sin(s.lean.x) * TOP_Y;
    top.set(
      reach * Math.sin(body.current.rotation.y),
      s.y + TOP_Y * scaleY,
      reach * Math.cos(body.current.rotation.y)
    );
    if (billboard.current && plateGroup.current) {
      billboard.current.quaternion.copy(camera.quaternion);
      // Hold the plate at a fixed size on screen: world units per screen px
      // at its depth, from the vertical field of view.
      scratch.copy(top).multiplyScalar(scale).add(group.position);
      const depth = Math.max(
        0.5,
        scratch.sub(camera.position).dot(camera.getWorldDirection(forward))
      );
      const fov = 'fov' in camera ? (camera.fov as number) : 38;
      const pixelsPerUnit =
        size.height / (2 * depth * Math.tan((fov * Math.PI) / 360));
      const labelScale = Math.min(
        PLATE_SCALE_MAX,
        Math.max(
          PLATE_SCALE_MIN,
          PLATE_SCREEN_CAP / (PLATE_CAP_PX * LABEL_PX * pixelsPerUnit)
        )
      );
      plateGroup.current.scale.setScalar(labelScale);
      plateGroup.current.position.y =
        PLATE_Y +
        (PLATE_Y_CROWN - PLATE_Y) * Math.max(0, Math.min(1, s.crown.x));
    }

    if (crown.current) {
      const c = Math.max(0, s.crown.x);
      crown.current.visible = c > 0.01;
      crown.current.scale.setScalar(c * 1.3);
    }
    if (bubble.current) {
      const b = Math.max(0, s.bubble.x);
      bubble.current.visible = b > 0.01;
      bubble.current.scale.setScalar(b * 0.75);
      if (bubble.current.visible && dots.current) {
        for (let i = 0; i < DOTS; i++) {
          const bounce = Math.max(0, Math.sin(s.time * 7 - i * 0.9)) * 0.011;
          dotMatrix.makeTranslation(
            0.035 + (i - 1) * 0.026,
            bounce - 0.004,
            0.024
          );
          dots.current.setMatrixAt(i, dotMatrix);
        }
        dots.current.instanceMatrix.needsUpdate = true;
      }
    }
    if (badgeMesh.current) {
      const b = Math.max(0, s.badge.x);
      badgeMesh.current.visible = b > 0.01;
      badgeMesh.current.scale.setScalar(BADGE_PX * LABEL_PX * b);
    }
  });

  const plateHeight = plate.height * LABEL_PX;
  const rowWidth = (plate.rowWidth ?? plate.width) * LABEL_PX;

  return (
    <group ref={root} visible={false}>
      <group ref={body}>
        <group ref={lean}>
          <mesh geometry={BODY} material={material} raycast={noRaycast} />
          <mesh
            geometry={COLLAR}
            material={collarMaterial}
            position-y={NECK_Y}
            raycast={noRaycast}
          />
          <mesh
            geometry={MEDALLION}
            position={[0, HEAD_Y - 0.004, HEAD_RADIUS - 0.012]}
            raycast={noRaycast}
          >
            <meshLambertMaterial
              map={medallion}
              emissiveMap={medallion}
              emissive="#ffffff"
              emissiveIntensity={isInactive ? 0.1 : 0.4}
            />
          </mesh>
        </group>
      </group>

      <group ref={overlay}>
        <mesh
          ref={crown}
          geometry={CROWN}
          material={CROWN_MATERIAL}
          position-y={-0.022}
          rotation-z={0.12}
          visible={false}
          raycast={noRaycast}
        />
        <group ref={billboard}>
          <group ref={plateGroup}>
            <mesh
              geometry={PLANE}
              position={[0, plateHeight / 2 - PLATE_PAD * LABEL_PX, 0]}
              scale={[plate.width * LABEL_PX, plateHeight, 1]}
              raycast={noRaycast}
              renderOrder={2}
            >
              <meshBasicMaterial
                map={plate.texture}
                opacity={isInactive ? 0.6 : 1}
                transparent
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
            <mesh
              ref={badgeMesh}
              geometry={PLANE}
              position={[
                rowWidth / 2 - 2 * LABEL_PX,
                (PLATE_ROW - PLATE_PAD + 2) * LABEL_PX,
                0.002
              ]}
              visible={false}
              raycast={noRaycast}
              renderOrder={3}
            >
              <meshBasicMaterial
                map={badgeMap}
                transparent
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          </group>
          <group ref={bubble} position={[0.125, -0.055, 0.05]} visible={false}>
            <mesh
              geometry={BUBBLE}
              material={BUBBLE_MATERIAL}
              raycast={noRaycast}
            />
            <instancedMesh
              ref={dots}
              args={[DOT, DOT_MATERIAL, DOTS]}
              frustumCulled={false}
              raycast={noRaycast}
              dispose={null}
            />
          </group>
        </group>
      </group>
    </group>
  );
}
