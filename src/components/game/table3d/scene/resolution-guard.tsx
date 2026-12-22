'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTable3D } from '../store';

// A safety net for screens the GPU can't fill in time (a 6K monitor, a laptop
// on battery): when frames keep missing the screen's refresh, draw fewer
// pixels. Never comes back up, so the picture can't flicker between two sizes.

const WINDOW_SECONDS = 1.5;
// Missing one frame in five is slow; two such windows in a row are a pattern.
const SLOW = 1.2;
const SLOW_WINDOWS = 2;
const FASTEST = 1 / 120;
const SLOWEST = 1 / 60;
// A longer gap is a hidden tab, not a slow frame.
const PAUSE = 0.25;

/**
 * @example
 * <ResolutionGuard onSlow={() => setMaxDpr(dpr => Math.max(1, dpr - 0.25))} />
 */
export function ResolutionGuard({ onSlow }: { onSlow: () => void }) {
  const refresh = useRef(SLOWEST);
  const onSlowRef = useRef(onSlow);
  useEffect(() => {
    onSlowRef.current = onSlow;
  }, [onSlow]);

  // How fast the screen refreshes, timed while the table is still closed and
  // nothing is being drawn.
  useEffect(() => {
    const gaps: number[] = [];
    let last = 0;
    let handle = requestAnimationFrame(function tick(now) {
      if (useTable3D.getState().isOpen) return;
      if (last) gaps.push((now - last) / 1000);
      last = now;
      gaps.sort((a, b) => a - b);
      const typical = gaps[Math.floor(gaps.length / 4)];
      if (gaps.length > 8) {
        refresh.current = Math.min(SLOWEST, Math.max(FASTEST, typical));
      }
      handle = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(handle);
  }, []);

  const watch = useRef({ time: 0, frames: 0, slowWindows: 0 });
  useFrame((_, delta) => {
    const w = watch.current;
    if (!useTable3D.getState().isOpen || delta > PAUSE) return;
    w.time += delta;
    w.frames++;
    if (w.time < WINDOW_SECONDS) return;
    const isSlow = w.time / w.frames > refresh.current * SLOW;
    w.slowWindows = isSlow ? w.slowWindows + 1 : 0;
    w.time = 0;
    w.frames = 0;
    if (w.slowWindows < SLOW_WINDOWS) return;
    w.slowWindows = 0;
    onSlowRef.current();
  });
  return null;
}
