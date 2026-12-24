'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  type Camera,
  InstancedMesh,
  Light,
  type Object3D,
  type Scene,
  type WebGLRenderer
} from 'three';
import { shadows, useTable3D } from '../store';

// The first time the GPU meets a material it stops to build its shader, 10 to
// 100 ms in the middle of a move. So nothing is drawn before its shaders are
// ready: the whole table once, behind a curtain, and later arrivals (a new
// pawn) one by one.

/**
 * Draws everything once, the hidden and the off-screen included: the GPU
 * finishes building a shader only when something is first drawn with it. Runs
 * behind the curtain.
 */
function rehearse(gl: WebGLRenderer, scene: Scene, camera: Camera) {
  // Reading a program's uniforms waits for it to be linked.
  for (const program of gl.info.programs ?? []) program.getUniforms();

  const undo: (() => void)[] = [];
  scene.traverse(object => {
    if (object instanceof Light) return;
    const { visible, frustumCulled } = object;
    object.visible = true;
    object.frustumCulled = false;
    undo.push(() => {
      object.visible = visible;
      object.frustumCulled = frustumCulled;
    });
    if (object instanceof InstancedMesh && object.count === 0) {
      object.count = 1;
      undo.push(() => {
        object.count = 0;
      });
    }
  });
  gl.shadowMap.needsUpdate = true;
  gl.render(scene, camera);
  for (const restore of undo) restore();
  shadows.invalidate();
}

// Frames drawn behind the curtain, for textures and shadows to reach the GPU.
const HIDDEN_FRAMES = 4;

/**
 * Builds every shader in the scene, draws a few hidden frames, then opens the
 * table (`isOpen` in the store). `onBuilt` runs once drawing may start.
 *
 * @example
 * <WarmUp isMounted={areLayersMounted} onBuilt={() => setFrameloop('always')} />
 */
export function WarmUp({
  isMounted,
  onBuilt
}: {
  isMounted: boolean;
  onBuilt: () => void;
}) {
  const gl = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const [isBuilt, setBuilt] = useState(false);
  const onBuiltRef = useRef(onBuilt);
  useEffect(() => {
    onBuiltRef.current = onBuilt;
  }, [onBuilt]);

  useEffect(() => {
    if (!isMounted) return;
    let isCancelled = false;
    void gl.compileAsync(scene, camera).then(() => {
      if (isCancelled) return;
      rehearse(gl, scene, camera);
      setBuilt(true);
      onBuiltRef.current();
    });
    return () => {
      isCancelled = true;
    };
  }, [isMounted, gl, scene, camera]);

  const framesLeft = useRef(HIDDEN_FRAMES);
  useFrame(() => {
    if (!isBuilt || framesLeft.current < 0) return;
    if (framesLeft.current-- === 0) useTable3D.getState().setOpen(true);
  });
  useEffect(() => () => useTable3D.getState().setOpen(false), []);
  return null;
}

/**
 * Whether the shaders of something that joined a running scene are built.
 * Keep it invisible until then.
 *
 * @example
 * const isWarm = useWarm(root);
 * useFrame(() => { root.current.visible = isWarm.current; });
 */
export function useWarm(target: RefObject<Object3D | null>) {
  const gl = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const isWarm = useRef(false);
  useEffect(() => {
    if (!target.current) return;
    let isCancelled = false;
    void gl.compileAsync(target.current, camera, scene).then(() => {
      if (!isCancelled) isWarm.current = true;
    });
    return () => {
      isCancelled = true;
    };
  }, [target, gl, scene, camera]);
  return isWarm;
}
