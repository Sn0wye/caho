'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CanvasTexture,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry
} from 'three';
import { floorShadowReach } from '../scene/lighting';
import { FLOOR_Y } from '../space';
import { footprints } from './pawn';

// The lamp hangs over the middle, so a pawn's shadow is always the same shape:
// it starts under the pawn and runs straight outward. A soft picture of it on
// the floor costs one draw call for the whole table and no shadow map.

const MAX = 16;
const HEAD_HEIGHT = 0.5;
const WIDTH = 0.62;
const TEXTURE = [64, 128] as const;
// Above the rug, under everything else.
const LIFT = 0.012;

// Lies flat, long side along +X (outward).
const QUAD = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const matrix = new Matrix4();
const noRaycast = () => null;

function shadowTexture(): CanvasTexture {
  const [height, width] = TEXTURE;
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (context) {
    context.filter = 'blur(7px)';
    context.fillStyle = 'rgba(0,0,0,0.75)';
    // Body, then the head farther out.
    context.beginPath();
    context.ellipse(width * 0.36, height / 2, 36, 13, 0, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.ellipse(width * 0.72, height / 2, 20, 12, 0, 0, Math.PI * 2);
    context.fill();
  }
  return new CanvasTexture(element);
}

/**
 * Every pawn's shadow on the floor.
 *
 * @example
 * <PawnShadows />
 */
export function PawnShadows() {
  const ref = useRef<InstancedMesh>(null);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        map: shadowTexture(),
        transparent: true,
        depthWrite: false
      }),
    []
  );
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material]
  );
  useEffect(() => {
    ref.current?.instanceMatrix.setUsage(DynamicDrawUsage);
  }, []);

  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    let count = 0;
    for (const { x, z, y, size } of footprints.values()) {
      if (size < 0.01 || count === MAX) continue;
      const radius = Math.hypot(x, z) || 1;
      const dx = x / radius;
      const dz = z / radius;
      const start = radius - 0.2;
      const reach = (floorShadowReach(radius, HEAD_HEIGHT + y) - start) * size;
      const width = WIDTH * size;
      const middle = start + reach / 2;
      // Columns: outward, up, sideways, position.
      matrix.set(
        dx * reach,
        0,
        -dz * width,
        dx * middle, // prettier-ignore
        0,
        1,
        0,
        FLOOR_Y + LIFT,
        dz * reach,
        0,
        dx * width,
        dz * middle,
        0,
        0,
        0,
        1
      );
      mesh.setMatrixAt(count++, matrix);
    }
    mesh.visible = count > 0;
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={ref}
      args={[QUAD, material, MAX]}
      count={0}
      renderOrder={-2}
      frustumCulled={false}
      raycast={noRaycast}
    />
  );
}
