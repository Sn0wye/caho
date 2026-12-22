'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CylinderGeometry,
  MeshStandardMaterial,
  type Group,
  type Mesh
} from 'three';
import { merge, painted } from '../merge';
import { seatPoint, tableToWorld, type Seat3D } from '../space';
import { fx, shadows } from '../store';
import { GAVEL_HIT, GAVEL_REST, GAVEL_STRIKES } from '../tempo';

// The Judge holds no cards: they get the gavel. It rests on its block on the
// felt in front of them and bangs when the Round is decided.

const BLOCK_HEIGHT = 0.024;
const HEAD_LENGTH = 0.085;
// Where the handle's end rests and where the block sits, from the Judge's
// seat: [distance from the centre, to their right].
const PIVOT_SPOT = [0.8, 0.2] as const;
const BLOCK_SPOT = [0.73, 0.02] as const;
const LENGTH = Math.hypot(
  PIVOT_SPOT[0] - BLOCK_SPOT[0],
  PIVOT_SPOT[1] - BLOCK_SPOT[1]
);
// The head stands on the block: the handle slopes up to it.
const REST = Math.asin((BLOCK_HEIGHT + HEAD_LENGTH / 2) / LENGTH);
// One strike: up for the first part of GAVEL_HIT, then down hard.
const RAISE = 0.85;
const WIND_UP = 0.55;
const STRIKE = GAVEL_HIT + GAVEL_REST;
// How fast it comes and goes when the Judge changes, per second.
const SWAP_RATE = 18;
const noRaycast = () => null;

const BLOCK = new CylinderGeometry(0.062, 0.068, BLOCK_HEIGHT, 32);
const HAMMER = merge([
  painted(
    new CylinderGeometry(0.008, 0.011, LENGTH, 12)
      .rotateZ(Math.PI / 2)
      .translate(LENGTH / 2, 0, 0),
    '#5a3420'
  ),
  painted(
    new CylinderGeometry(0.03, 0.03, HEAD_LENGTH, 24).translate(LENGTH, 0, 0),
    '#5a3420'
  ),
  ...[-1, 1].map(side =>
    painted(
      new CylinderGeometry(0.0315, 0.0315, 0.01, 24).translate(
        LENGTH,
        side * HEAD_LENGTH * 0.34,
        0
      ),
      '#d9ac4a'
    )
  )
]);

type GavelProps = {
  // The Judge's seat (this Player's too), or null when nobody judges.
  seat: Seat3D | null;
};

/**
 * @example
 * <Gavel seat={seats.find(seat => seat.player.id === judgeId) ?? null} />
 */
export function Gavel({ seat }: GavelProps) {
  const root = useRef<Group>(null);
  const block = useRef<Mesh>(null);
  const arm = useRef<Group>(null);
  // `at`: the seat it is drawn at, which trails `seat` while it swaps.
  const sim = useRef<{
    at: Seat3D | null;
    shown: number;
    since: number;
    struck: number;
  }>({ at: null, shown: 0, since: -1, struck: 0 });
  const seatRef = useRef(seat);
  useEffect(() => {
    seatRef.current = seat;
  }, [seat]);

  const wood = useMemo(
    () => new MeshStandardMaterial({ color: '#4a2a17', roughness: 0.45 }),
    []
  );
  const painting = useMemo(
    () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }),
    []
  );
  useEffect(
    () => () => {
      wood.dispose();
      painting.dispose();
    },
    [wood, painting]
  );

  useEffect(
    () =>
      fx.on(event => {
        if (event.type !== 'round-won') return;
        sim.current.since = 0;
        sim.current.struck = 0;
      }),
    []
  );

  useFrame((_, delta) => {
    const s = sim.current;
    if (!root.current || !block.current || !arm.current) return;
    const dt = Math.min(delta, 1 / 20);
    const next = seatRef.current;

    // A new Judge: gone here, then up there.
    const isSamePlace =
      next !== null &&
      s.at !== null &&
      next.direction.x === s.at.direction.x &&
      next.direction.y === s.at.direction.y;
    const goal = isSamePlace ? 1 : 0;
    if (s.shown !== goal) {
      s.shown = goal + (s.shown - goal) * Math.exp(-dt * SWAP_RATE);
      if (Math.abs(s.shown - goal) < 0.01) s.shown = goal;
      shadows.invalidate();
    }
    if (!isSamePlace && s.shown === 0) {
      s.at = next;
      if (next) {
        const [bx, , bz] = tableToWorld(seatPoint(next, ...BLOCK_SPOT));
        const [px, , pz] = tableToWorld(seatPoint(next, ...PIVOT_SPOT));
        block.current.position.set(bx, BLOCK_HEIGHT / 2, bz);
        arm.current.position.set(px, 0.01, pz);
        // Turns the arm's local +X from the pivot toward the block.
        arm.current.rotation.set(0, Math.atan2(pz - bz, bx - px), REST, 'YXZ');
      }
    }
    root.current.visible = s.shown > 0;
    if (!root.current.visible) return;
    block.current.scale.setScalar(s.shown);
    arm.current.scale.setScalar(s.shown);

    if (s.since < 0) return;
    s.since += dt;
    const strike = Math.floor(s.since / STRIKE);
    const t = (s.since % STRIKE) / GAVEL_HIT;
    let lift = 0;
    if (strike < GAVEL_STRIKES && t < WIND_UP) {
      lift = Math.sin((t / WIND_UP) * (Math.PI / 2));
    } else if (strike < GAVEL_STRIKES && t < 1) {
      lift = 1 - ((t - WIND_UP) / (1 - WIND_UP)) ** 2;
    }
    arm.current.rotation.z = REST + lift * RAISE;
    shadows.invalidate();
    const landed = Math.min(GAVEL_STRIKES, strike + (t >= 1 ? 1 : 0));
    if (landed > s.struck) {
      const { x, y, z } = block.current.position;
      fx.emit({ type: 'gavel', strike: landed - 1, at: [x, y, z] });
      s.struck = landed;
    }
    if (landed === GAVEL_STRIKES) s.since = -1;
  });

  return (
    <group ref={root} visible={false}>
      <mesh
        ref={block}
        geometry={BLOCK}
        material={wood}
        castShadow
        receiveShadow
        raycast={noRaycast}
      />
      <group ref={arm}>
        <mesh
          geometry={HAMMER}
          material={painting}
          castShadow
          raycast={noRaycast}
        />
      </group>
    </group>
  );
}
