'use client';

// The physics toys: dice, poker chips and a rubber duck you can grab, flick
// and throw. The simulation is local to each client: nothing here is synced
// over the network, so every Player has their own toys.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  Physics,
  useAfterPhysicsStep,
  useBeforePhysicsStep
} from '@react-three/rapier';
import type { Group } from 'three';
import { useWarm } from '../scene/warm-up';
import { shadows } from '../store';
import { useSeats } from '../use-table';
import { Chips } from './chips';
import { Dice } from './dice';
import { Duck } from './duck';
import { TableColliders } from './table-colliders';
import { toySpots } from './toy-spots';
import { GRAVITY, ToyWorld, ToyWorldProvider } from './toy-world';

export default function Toys3D() {
  const [isAwake, setAwake] = useState(true);
  // Suspends while Rapier loads its WASM.
  return (
    <Physics
      gravity={[0, GRAVITY, 0]}
      colliders={false}
      // Costs nothing while every toy is at rest (see ToyWorld.wake).
      paused={!isAwake}
      // One step per frame at 120 fps: a held toy stays right under the
      // pointer.
      timeStep={1 / 120}
      // Toys are centimetre-sized in a world where 1 unit is the table's
      // radius: scale Rapier's tolerances and sleep thresholds to match.
      lengthUnit={0.1}
      // Stiffer contacts: a stack of light chips otherwise sinks into the
      // felt and into itself under its own weight.
      contactNaturalFrequency={60}
    >
      <ToyTable onAwake={setAwake} />
    </Physics>
  );
}

function ToyTable({ onAwake }: { onAwake: (isAwake: boolean) => void }) {
  const world = useMemo(() => new ToyWorld(), []);
  const get = useThree(state => state.get);
  const canvas = useThree(state => state.gl.domElement);

  useEffect(() => {
    world.getCamera = () => get().camera;
    world.canvas = canvas;
    world.onAwake = onAwake;
    // Never leave the camera thinking a toy is still in hand.
    return () => world.release();
  }, [world, get, canvas, onAwake]);

  useBeforePhysicsStep(step => world.beforeStep(step.timestep));
  useAfterPhysicsStep(step => world.afterStep(step.timestep));

  const { seats, self } = useSeats();
  const spots = useMemo(() => toySpots(seats, self), [seats, self]);

  // They arrive after the rest of the table: shown once their shaders exist.
  const group = useRef<Group>(null);
  const isWarm = useWarm(group);
  useFrame(() => {
    if (!group.current || group.current.visible || !isWarm.current) return;
    group.current.visible = true;
    shadows.invalidate();
  });

  return (
    <ToyWorldProvider value={world}>
      <group ref={group} visible={false}>
        <TableColliders />
        <Dice spot={spots.dice} />
        <Chips spot={spots.chips} />
        <Duck spot={spots.duck} />
      </group>
    </ToyWorldProvider>
  );
}
