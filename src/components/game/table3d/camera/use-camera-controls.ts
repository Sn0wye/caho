'use client';

import { type RefObject, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { useTable3D } from '../store';
import {
  bake,
  type Channel,
  clamp,
  MAX_DIST,
  MAX_POLAR,
  MIN_DIST,
  MIN_POLAR,
  PAN_RADIUS,
  type Rig
} from './rig';

const ORBIT_SPEED = 0.0055;
const KEY_STEP = Math.PI / 14;
// A trackpad (and most mice on a Mac) sends a stream of small wheel events, but
// a plain wheel's notch is one jump of 100 px or so.
const NOTCH_PX = 50;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  );
}

type Touch = { x: number; y: number };

/**
 * Right-drag orbit, wheel dolly, middle/Shift+right pan, keys and two-finger
 * touch. The mouse steers the camera itself: drag right and it goes right, drag
 * down and it goes down. Fingers turn the table under them instead. Left mouse and single touches belong to cards and toys.
 *
 * @example
 * useCameraControls(rigRef);
 */
export function useCameraControls(rigRef: RefObject<Rig | null>): void {
  const element = useThree(state => state.gl.domElement);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const isBusy = () => useTable3D.getState().isDragging;

    // Any manual move hands the camera to the player.
    const takeControl = () => {
      if (useTable3D.getState().cameraView === 'free') return;
      bake(rig);
      rig.view = 'free';
      useTable3D.getState().setCameraView('free');
    };
    // Under the hand the camera goes exactly where it is told, in the same
    // frame. A lone step would be a jump, so only those are eased.
    const set = (key: Channel, value: number, isStep = false) => {
      if (!isStep) rig.core[key].v += value - rig.goal[key];
      rig.goal[key] = value;
    };
    const orbit = (az: number, pol: number, isStep = false) => {
      takeControl();
      const { goal } = rig;
      set('az', goal.az + az, isStep);
      set('pol', clamp(goal.pol + pol, MIN_POLAR, MAX_POLAR), isStep);
    };
    const zoom = (factor: number, isStep = false) => {
      takeControl();
      const dist = clamp(rig.goal.dist * factor, MIN_DIST, MAX_DIST);
      set('dist', dist, isStep);
    };
    const pan = (dx: number, dy: number) => {
      takeControl();
      const { goal } = rig;
      // Pixels to world units at the target's depth.
      const scale =
        (2 * goal.dist * Math.tan((38 / 2) * (Math.PI / 180))) /
        element.clientHeight;
      const rightX = Math.cos(goal.az);
      const rightZ = -Math.sin(goal.az);
      const forwardX = -Math.sin(goal.az);
      const forwardZ = -Math.cos(goal.az);
      let x = goal.x - (rightX * dx - forwardX * dy) * scale;
      let z = goal.z - (rightZ * dx - forwardZ * dy) * scale;
      const length = Math.hypot(x, z);
      if (length > PAN_RADIUS) {
        x *= PAN_RADIUS / length;
        z *= PAN_RADIUS / length;
      }
      set('x', x);
      set('z', z);
    };

    let mode: 'orbit' | 'pan' | null = null;
    let mouseId = -1;
    // Not `movementX`: that one is in whole pixels.
    let mouse = { x: 0, y: 0 };
    const touches = new Map<number, Touch>();
    let pinch = { cx: 0, cy: 0, gap: 0 };

    const measure = () => {
      const [a, b] = [...touches.values()];
      return {
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        gap: Math.hypot(a.x - b.x, a.y - b.y) || 1
      };
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size === 2) pinch = measure();
        return;
      }
      if (isBusy() || mode) return;
      if (event.button === 1) mode = 'pan';
      else if (event.button === 2) mode = event.shiftKey ? 'pan' : 'orbit';
      else return;
      event.preventDefault();
      mouseId = event.pointerId;
      mouse = { x: event.clientX, y: event.clientY };
      element.setPointerCapture(event.pointerId);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        const touch = touches.get(event.pointerId);
        if (!touch) return;
        touch.x = event.clientX;
        touch.y = event.clientY;
        if (touches.size !== 2 || isBusy()) return;
        const next = measure();
        orbit(
          (pinch.cx - next.cx) * ORBIT_SPEED,
          (pinch.cy - next.cy) * ORBIT_SPEED
        );
        zoom(pinch.gap / next.gap);
        pinch = next;
        return;
      }
      if (!mode || event.pointerId !== mouseId) return;
      const dx = event.clientX - mouse.x;
      const dy = event.clientY - mouse.y;
      mouse = { x: event.clientX, y: event.clientY };
      if (isBusy()) return;
      if (mode === 'orbit') orbit(dx * ORBIT_SPEED, dy * ORBIT_SPEED);
      else pan(dx, dy);
    };

    const onUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        touches.delete(event.pointerId);
        if (touches.size === 2) pinch = measure();
      } else if (event.pointerId === mouseId) {
        mode = null;
        mouseId = -1;
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (isBusy()) return;
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      zoom(
        Math.exp(clamp(pixels, -120, 120) * 0.0014),
        Math.abs(pixels) >= NOTCH_PX
      );
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      const { cameraView, setCameraView } = useTable3D.getState();
      const key = event.key.toLowerCase();
      if (key === ' ' || key === 'spacebar') {
        event.preventDefault();
        if (cameraView !== 'seat') setCameraView('seat');
      } else if (key === 't') {
        if (cameraView !== 'top') setCameraView('top');
      } else if (key === 'q' || key === 'arrowleft') {
        event.preventDefault();
        orbit(KEY_STEP, 0, true);
      } else if (key === 'e' || key === 'arrowright') {
        event.preventDefault();
        orbit(-KEY_STEP, 0, true);
      } else if (key === 'arrowup') {
        event.preventDefault();
        orbit(0, -KEY_STEP * 0.6, true);
      } else if (key === 'arrowdown') {
        event.preventDefault();
        orbit(0, KEY_STEP * 0.6, true);
      }
    };

    element.addEventListener('pointerdown', onDown);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerup', onUp);
    element.addEventListener('pointercancel', onUp);
    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [element, rigRef]);
}
