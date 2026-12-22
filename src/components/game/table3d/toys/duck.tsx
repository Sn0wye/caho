'use client';

import { useEffect, useMemo } from 'react';
import {
  BallCollider,
  RigidBody,
  RoundCuboidCollider
} from '@react-three/rapier';
import {
  Euler,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry
} from 'three';
import { merge, painted } from '../merge';
import type { Vec3 } from '../space';
import type { ToySpot } from './toy-spots';
import { useToy } from './use-toy';

const RUBBER = '#ffe03a';
const WING = '#ffd21c';
const BEAK = '#f2781e';
const EYE = '#0c0a0a';
const GLINT = '#ffffff';

// One squashed ball of the duck.
function ball(
  color: string,
  position: Vec3,
  scale: Vec3,
  rotation: Vec3 = [0, 0, 0],
  detail = 14
): BufferGeometry {
  return painted(
    new SphereGeometry(1, detail * 2, detail).applyMatrix4(
      new Matrix4().compose(
        new Vector3(...position),
        new Quaternion().setFromEuler(new Euler(...rotation)),
        new Vector3(...scale)
      )
    ),
    color
  );
}

// A rubber duck from primitives, facing local +X, in one geometry. The body is
// a lathe with a flat bottom so it stands.
function duckGeometry(): BufferGeometry {
  const profile = [
    [0, 0],
    [0.03, 0],
    [0.04, 0.004],
    [0.047, 0.013],
    [0.05, 0.025],
    [0.048, 0.036],
    [0.04, 0.047],
    [0.024, 0.055],
    [0, 0.058]
  ].map(([r, y]) => new Vector2(r, y));
  return merge([
    painted(
      new LatheGeometry(profile, 36).scale(1.2, 1, 1).translate(-0.006, 0, 0),
      RUBBER
    ),
    ball(RUBBER, [-0.052, 0.044, 0], [0.026, 0.012, 0.022], [0, 0, -0.55], 10),
    ball(RUBBER, [0.028, 0.08, 0], [0.033, 0.031, 0.032]),
    ball(BEAK, [0.062, 0.076, 0], [0.021, 0.0072, 0.017], [0, 0, -0.12], 8),
    ball(BEAK, [0.057, 0.069, 0], [0.016, 0.0055, 0.013], [0, 0, 0.1], 8),
    ...[1, -1].flatMap(side => [
      ball(
        WING,
        [-0.012, 0.036, side * 0.043],
        [0.031, 0.014, 0.008],
        [side * -0.35, side * 0.12, 0.3],
        8
      ),
      ball(
        EYE,
        [0.05, 0.092, side * 0.018],
        [0.0058, 0.0062, 0.0058],
        undefined,
        7
      ),
      ball(
        GLINT,
        [0.0545, 0.095, side * 0.0205],
        [0.0016, 0.0016, 0.0016],
        undefined,
        4
      )
    ])
  ]);
}

/**
 * The table's rubber duck, at `spot`, looking at the centre.
 *
 * @example
 * <Duck spot={spots.duck} />
 */
export function Duck({ spot }: { spot: ToySpot }) {
  const geometry = useMemo(duckGeometry, []);
  const material = useMemo(
    () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }),
    []
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );
  const { point } = spot;
  const home: Vec3 = [point.x, 0, point.y];
  const { bodyRef, handlers } = useToy('duck', home);
  // Beak toward the centre, turned a little to show its profile.
  const yaw = Math.atan2(point.y, -point.x) + 0.7;

  return (
    <RigidBody
      ref={bodyRef}
      colliders={false}
      position={home}
      rotation={[0, yaw, 0]}
      ccd
      linearDamping={0.2}
      angularDamping={0.7}
    >
      <RoundCuboidCollider
        args={[0.042, 0.015, 0.034, 0.013]}
        position={[-0.004, 0.028, 0]}
        density={600}
        friction={0.7}
        restitution={0.3}
      />
      <BallCollider
        args={[0.032]}
        position={[0.028, 0.08, 0]}
        density={150}
        friction={0.7}
        restitution={0.3}
      />
      <mesh
        geometry={geometry}
        material={material}
        castShadow
        receiveShadow
        {...handlers}
      />
    </RigidBody>
  );
}
