'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry
} from 'three';
import {
  FELT_RADIUS,
  FLOOR_Y,
  type Seat3D,
  TABLE_RADIUS,
  type Vec3
} from '../space';
import { fx } from '../store';
import { GAVEL_HIT } from '../tempo';

const MAX = 700;
const PAPER = new PlaneGeometry(0.024, 0.014);
const EXTRA_COLORS = ['#ffffff', '#f0c050'];
const WHITE = new Color('#ffffff');

const BURST = 180;
// The end of the game: every seat fires a cannon at the middle, twice.
const CANNON = 34;
const VOLLEY_GAP = 0.45;
const VOLLEYS = 2;
// Paper: heavy drag, a low top speed down, and a side-to-side flutter.
const FALL = 4.6;
const DRAG = 2.6;
const TERMINAL = 0.85;
const LANDED_SECONDS = 0.5;

type Particle = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  spin: number;
  flutter: number;
  phase: number;
  age: number;
  life: number;
  isLanded: boolean;
};

// Paper fired from one point, in every direction or toward the centre.
type Shot = {
  wait: number;
  at: Vec3;
  count: number;
  toCentre: boolean;
};

const dummy = new Object3D();
const scratch = new Color();

/**
 * Paper confetti: a burst over the Round's winner as the gavel lands, cannons
 * from every seat when the game ends. One instanced mesh, reused.
 *
 * @example
 * <Confetti seats={seats} />
 */
export function Confetti({ seats }: { seats: Seat3D[] }) {
  const mesh = useRef<InstancedMesh>(null);
  const particles = useRef<Particle[]>([]);
  const shots = useRef<Shot[]>([]);
  const seatsRef = useRef(seats);
  useEffect(() => {
    seatsRef.current = seats;
  }, [seats]);

  const material = useMemo(
    () =>
      new MeshLambertMaterial({
        side: DoubleSide,
        emissive: '#ffffff',
        emissiveIntensity: 0.12
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);

  const palette = useMemo(
    () =>
      [...seats.map(seat => seat.color), ...EXTRA_COLORS].map(
        color => new Color(color)
      ),
    [seats]
  );
  const paletteRef = useRef(palette);
  useEffect(() => {
    paletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    const target = mesh.current;
    if (!target) return;
    target.instanceMatrix.setUsage(DynamicDrawUsage);
    // With colours from the start its shader is ready before the first burst.
    target.setColorAt(0, WHITE);
  }, []);

  useEffect(
    () =>
      fx.on(event => {
        const all = seatsRef.current;
        if (event.type === 'round-won') {
          const seat = all.find(s => s.player.id === event.playerId);
          if (!seat) return;
          const { x, y } = seat.direction;
          shots.current.push({
            wait: GAVEL_HIT,
            at: seat.isSelf
              ? [x * 0.85, 0.35, y * 0.85]
              : [seat.world[0], 0.62, seat.world[2]],
            count: BURST,
            toCentre: false
          });
        } else if (event.type === 'game-end') {
          for (let volley = 0; volley < VOLLEYS; volley++) {
            all.forEach((seat, index) =>
              shots.current.push({
                wait: volley * VOLLEY_GAP + index * 0.03,
                at: [seat.direction.x * 1.2, 0.1, seat.direction.y * 1.2],
                count: CANNON,
                toCentre: true
              })
            );
          }
        }
      }),
    []
  );

  useFrame((_, delta) => {
    const target = mesh.current;
    if (!target) return;
    const list = particles.current;
    if (list.length === 0 && shots.current.length === 0) {
      target.visible = false;
      return;
    }
    const dt = Math.min(delta, 1 / 20);

    shots.current = shots.current.filter(shot => {
      shot.wait -= dt;
      if (shot.wait > 0) return true;
      const colors = paletteRef.current;
      for (let i = 0; i < shot.count && list.length < MAX; i++) {
        list.push(launch(shot));
        const color = colors[Math.floor(Math.random() * colors.length)];
        target.setColorAt(list.length - 1, color);
      }
      return false;
    });

    const drag = Math.exp(-dt * DRAG);
    let alive = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (!p.isLanded) {
        p.vy = Math.max((p.vy - FALL * dt) * Math.exp(-dt * 0.9), -TERMINAL);
        p.vx *= drag;
        p.vz *= drag;
        const sway = Math.sin(p.age * 6 + p.phase) * p.flutter;
        p.x += (p.vx + sway * 0.4) * dt;
        p.y += p.vy * dt;
        p.z += (p.vz + Math.cos(p.age * 5 + p.phase) * p.flutter * 0.3) * dt;
        p.rx += p.spin * dt;
        p.rz += p.spin * 0.7 * dt;
        const r = Math.hypot(p.x, p.z);
        const ground =
          r < FELT_RADIUS ? 0.002 : r < TABLE_RADIUS ? 0.032 : FLOOR_Y;
        if (p.y <= ground) {
          p.y = ground + Math.random() * 0.002;
          p.isLanded = true;
          // Settle flat, keep its heading.
          p.rx = -Math.PI / 2;
          p.rz = 0;
          p.life = Math.min(p.life, p.age + LANDED_SECONDS + Math.random() / 2);
        }
      }
      // Shrink away at the end of its life.
      const size = Math.min(1, (p.life - p.age) / 0.25, p.age / 0.05);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.setScalar(Math.max(0.001, size));
      dummy.updateMatrix();
      if (alive !== i) {
        list[alive] = p;
        target.getColorAt(i, scratch);
        target.setColorAt(alive, scratch);
      }
      target.setMatrixAt(alive, dummy.matrix);
      alive++;
    }
    list.length = alive;
    target.visible = alive > 0;
    target.count = alive;
    target.instanceMatrix.needsUpdate = true;
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[PAPER, material, MAX]}
      count={0}
      visible={false}
      raycast={() => null}
      frustumCulled={false}
    />
  );
}

function launch({ at, toCentre }: Shot): Particle {
  const spread = Math.random() * Math.PI * 2;
  const speed = 0.4 + Math.random() * 1.1;
  let vx = Math.cos(spread) * speed;
  let vz = Math.sin(spread) * speed;
  if (toCentre) {
    const push = 0.9 + Math.random() * 1.6;
    vx = vx * 0.45 - at[0] * push;
    vz = vz * 0.45 - at[2] * push;
  }
  return {
    x: at[0],
    y: at[1],
    z: at[2],
    vx,
    vy: 1.6 + Math.random() * 1.9,
    vz,
    rx: Math.random() * 6,
    ry: Math.random() * 6,
    rz: Math.random() * 6,
    spin: 6 + Math.random() * 10,
    flutter: 0.3 + Math.random() * 0.5,
    phase: Math.random() * 6,
    age: 0,
    life: 1.7 + Math.random() * 0.9,
    isLanded: false
  };
}
