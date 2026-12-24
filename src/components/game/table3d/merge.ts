import { type BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A prop made of several coloured parts, folded into one geometry: one draw
// call instead of one per part.

/**
 * Colours every vertex of `geometry`, for a material with `vertexColors`.
 *
 * @example
 * merge([painted(new BoxGeometry(), '#f00'), painted(ball, '#00f')]);
 */
export function painted(
  geometry: BufferGeometry,
  color: string
): BufferGeometry {
  const { r, g, b } = new Color(color);
  const { count } = geometry.getAttribute('position');
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Folds parts into one geometry and frees them.
 *
 * @example
 * const geometry = merge([painted(head, '#fc0'), painted(beak, '#f70')]);
 */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  // Mixing indexed and plain parts isn't allowed: flatten them all.
  const flat = parts.map(part => (part.index ? part.toNonIndexed() : part));
  const merged = mergeGeometries(flat);
  for (const part of parts) part.dispose();
  return merged;
}
