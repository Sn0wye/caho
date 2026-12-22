'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import {
  CylinderGeometry,
  DynamicDrawUsage,
  Matrix4,
  MeshLambertMaterial,
  Sphere,
  Vector3,
  type InstancedMesh,
  type Object3D
} from 'three';
import type { Vec3 } from '../space';
import type { ToySpot } from './toy-spots';
import { createChipTexture, mapChipFaces } from './toy-textures';
import { useToyWorld, type Toy, type ToyWorld } from './toy-world';
import { useToy } from './use-toy';

const RADIUS = 0.047;
const THICKNESS = 0.0085;

// Two stacks, bottom chip first, in the seat palette.
const STACKS = [
  ['#d1757e', '#d1757e', '#d1757e', '#66ccbe', '#66ccbe', '#c086ea'],
  ['#5c8bd6', '#5c8bd6', '#5c8bd6', '#5c8bd6', '#e5c443', '#e5c443', '#e5c443']
];
const COLORS = [...new Set(STACKS.flat())];

// Chips can land anywhere in the room: never cull or miss them.
const ANYWHERE = new Sphere(new Vector3(), 20);
const UNIT = new Vector3(1, 1, 1);
const matrix = new Matrix4();

// One chip of a set: the toy, and the object its body moves.
type ChipHandle = { toy: Toy; body: Object3D };
type ChipSet = RefObject<(ChipHandle | null)[]>;

/**
 * Two neat stacks of poker chips at `spot`. Every chip is its own physics
 * body; chips of a colour are drawn together.
 *
 * @example
 * <Chips spot={spots.chips} />
 */
export function Chips({ spot }: { spot: ToySpot }) {
  const geometry = useMemo(() => {
    const disc = new CylinderGeometry(RADIUS, RADIUS, THICKNESS, 40, 1);
    mapChipFaces(disc);
    return disc;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { point, tangent } = spot;
  const chips = STACKS.flatMap((stack, stackIndex) => {
    const side = stackIndex === 0 ? -0.056 : 0.054;
    return stack.map((color, index) => ({
      color,
      // Golden-angle twists, so the stripes don't line up.
      twist: index * 2.4 + stackIndex,
      home: [
        point.x + tangent.x * side,
        THICKNESS * (index + 0.5) + index * 0.0002,
        point.y + tangent.y * side
      ] as Vec3
    }));
  });
  return COLORS.map(color => (
    <ChipsOfColor
      key={color}
      color={color}
      geometry={geometry}
      chips={chips.filter(chip => chip.color === color)}
    />
  ));
}

type ChipSpot = { home: Vec3; twist: number };

function ChipsOfColor({
  color,
  geometry,
  chips
}: {
  color: string;
  geometry: CylinderGeometry;
  chips: ChipSpot[];
}) {
  const world = useToyWorld();
  const mesh = useRef<InstancedMesh>(null);
  const handles = useRef<(ChipHandle | null)[]>([]);
  const material = useMemo(
    () => new MeshLambertMaterial({ map: createChipTexture(color) }),
    [color]
  );
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material]
  );
  useEffect(() => {
    if (!mesh.current) return;
    mesh.current.boundingSphere = ANYWHERE;
    mesh.current.instanceMatrix.setUsage(DynamicDrawUsage);
  }, []);

  const isStale = useRef(true);
  useFrame(() => {
    const target = mesh.current;
    // The physics moved the bodies just before this callback. One more pass
    // once it stops, for where they came to rest.
    if (!target || (!world.isAwake && !isStale.current)) return;
    isStale.current = world.isAwake;
    handles.current.forEach((handle, index) => {
      if (!handle) return;
      const { position, quaternion } = handle.body;
      target.setMatrixAt(index, matrix.compose(position, quaternion, UNIT));
    });
    target.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={mesh}
        args={[geometry, material, chips.length]}
        castShadow
        receiveShadow
        dispose={null}
        {...instanceHandlers(world, handles)}
      />
      {chips.map((chip, index) => (
        <Chip key={index} {...chip} index={index} handles={handles} />
      ))}
    </>
  );
}

// The pointer hits the shared mesh: pass it on to the chip under it.
function instanceHandlers(world: ToyWorld, handles: ChipSet) {
  const toyAt = (event: ThreeEvent<MouseEvent>) =>
    handles.current[event.instanceId ?? -1]?.toy;
  return {
    onPointerDown: (event: ThreeEvent<PointerEvent>) => {
      const toy = toyAt(event);
      if (toy) world.handlers(toy).onPointerDown(event);
    },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      const toy = toyAt(event);
      if (toy) world.handlers(toy).onPointerOver(event);
    },
    onPointerOut: () => world.leave(),
    onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation()
  };
}

function Chip({
  home,
  twist,
  index,
  handles
}: ChipSpot & { index: number; handles: ChipSet }) {
  const { toy, bodyRef } = useToy('chip', home);
  const marker = useRef<Object3D>(null);
  useEffect(() => {
    const list = handles.current;
    const body = marker.current?.parent;
    if (body) list[index] = { toy, body };
    return () => {
      list[index] = null;
    };
  }, [toy, index, handles]);

  return (
    <RigidBody
      ref={bodyRef}
      colliders={false}
      position={home}
      rotation={[0, twist, 0]}
      ccd
      linearDamping={0.25}
      angularDamping={0.9}
      additionalSolverIterations={4}
    >
      <CylinderCollider
        args={[THICKNESS / 2, RADIUS]}
        density={1500}
        friction={0.5}
        restitution={0.06}
      />
      <object3D ref={marker} />
    </RigidBody>
  );
}
