import { Color, MathUtils, Vector3 } from 'three';
import { FLOOR_Y, TABLE_RADIUS } from '../space';

// The room's light, in one place. What moves (cards, pawns, toys) is lit live
// by LIVE_LIGHTS; the room itself never moves, so its light is computed once
// per vertex by `roomLight` and stored in the mesh (see static-batch.tsx).
// Same formulas as three's shaders, so baked and live surfaces match.

export const LAMP = {
  position: new Vector3(0, 1.69, 0),
  color: '#ffdcb0',
  intensity: 9.5,
  // Wide and soft: full light to the felt's edge, then a pool fading across
  // the rug around the table.
  angle: 0.95,
  penumbra: 0.62,
  decay: 2
} as const;

// Warm-neutral fill: lifts the panelling, floor and props out of the black
// without tinting what sits on the table.
export const FILL = {
  sky: '#5a4a46',
  ground: '#1c1412',
  intensity: 1.9
} as const;

// The lamp's light bounced off the felt and the players: the only thing that
// reaches the backs of held cards and the pawns' fronts, which face the centre
// and away from the lamp.
export const BOUNCE = {
  position: new Vector3(0, 0.95, 0),
  color: '#ffd9b0',
  intensity: 0.55,
  distance: 3.2,
  decay: 1.6
} as const;

type PointLight = {
  position: Vector3;
  color: Color;
  intensity: number;
  distance: number;
  decay: number;
};

// Signs and bar lights. They die out well before the table, where the warm
// lamp must own the colours, so only the baked room ever sees them.
const ROOM_LIGHTS: PointLight[] = [
  {
    position: new Vector3(0, 0.3, -4.2),
    color: new Color('#ff2f9e'),
    intensity: 4.2,
    distance: 3,
    decay: 1.5
  },
  {
    position: new Vector3(0, 0.55, 3.4),
    color: new Color('#ffad55'),
    intensity: 3,
    distance: 3,
    decay: 1.6
  },
  { ...BOUNCE, color: new Color(BOUNCE.color) }
];

const sky = new Color(FILL.sky);
const ground = new Color(FILL.ground);
const lampColor = new Color(LAMP.color);
// Stands in for the reflections' faint diffuse light.
const AMBIENT = 0.035;

const toLight = new Vector3();
const mixed = new Color();

function falloff(distance: number, cutoff: number, decay: number): number {
  const base = 1 / Math.max(distance ** decay, 0.01);
  if (cutoff <= 0) return base;
  const edge = MathUtils.clamp(1 - (distance / cutoff) ** 4, 0, 1);
  return base * edge * edge;
}

// How much of the lamp gets past the table top to a point below it.
function pastTable(point: Vector3): number {
  if (point.y >= 0) return 1;
  const { y } = LAMP.position;
  const crossing = (Math.hypot(point.x, point.z) * y) / (y - point.y);
  return MathUtils.smoothstep(
    crossing,
    TABLE_RADIUS - 0.03,
    TABLE_RADIUS + 0.06
  );
}

/**
 * Light leaving a white matte surface at `point` facing `normal`, all the
 * room's lights summed: multiply it by the surface's own colour.
 *
 * @example
 * roomLight(position, normal, out); // out.r may exceed 1 next to a sign
 */
export function roomLight(point: Vector3, normal: Vector3, out: Color): Color {
  const up = 0.5 * normal.y + 0.5;
  mixed.lerpColors(ground, sky, up);
  out.setRGB(
    mixed.r * FILL.intensity + AMBIENT,
    mixed.g * FILL.intensity + AMBIENT,
    mixed.b * FILL.intensity + AMBIENT
  );
  for (const light of ROOM_LIGHTS) {
    toLight.subVectors(light.position, point);
    const distance = toLight.length();
    const facing = Math.max(0, toLight.dot(normal) / distance);
    const strength =
      facing * light.intensity * falloff(distance, light.distance, light.decay);
    out.r += light.color.r * strength;
    out.g += light.color.g * strength;
    out.b += light.color.b * strength;
  }
  toLight.subVectors(LAMP.position, point);
  const distance = toLight.length();
  const cone = MathUtils.smoothstep(
    toLight.y / distance,
    Math.cos(LAMP.angle),
    Math.cos(LAMP.angle * (1 - LAMP.penumbra))
  );
  if (cone > 0) {
    const strength =
      cone *
      Math.max(0, toLight.dot(normal) / distance) *
      LAMP.intensity *
      falloff(distance, 0, LAMP.decay) *
      pastTable(point);
    out.r += lampColor.r * strength;
    out.g += lampColor.g * strength;
    out.b += lampColor.b * strength;
  }
  return out.multiplyScalar(1 / Math.PI);
}

/**
 * Where something `height` above the felt at `radius` from the centre throws
 * its shadow on the floor, as a distance from the centre: the lamp hangs over
 * the middle, so every shadow runs straight outward.
 *
 * @example
 * floorShadowReach(1.36, 0.56); // a pawn's head lands ~3 from the centre
 */
export function floorShadowReach(radius: number, height: number): number {
  const { y } = LAMP.position;
  return (radius * (y - FLOOR_Y)) / (y - height);
}
