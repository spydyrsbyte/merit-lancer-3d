/*
  Grain is the unevenness of a surface: noise over the space of its mesh, so it
  sticks to the mesh however that moves. It is what makes wear come off in chips
  instead of an even line, and grime lie in blotches.

  It is the same here and on the graphics card (GRAIN_CODE), so what is baked into
  the maps and what is worked out live while drawing look alike. Both hash whole
  numbers the same way; only the last bits of the blending can differ.

  Three layers of noise are added: blotches about two units wide, then finer ones.
  The sum is spread out again, so it runs from 0 to 1 and not mostly around a half.
*/

const LAYERS = [[0.55, 0.6, 0], [1.7, 0.28, 17], [4.1, 0.12, 41]];
const SPREAD = 1.9;

export function grainAt([x, y, z]) {
  let sum = 0;

  for (const [scale, weight, shift] of LAYERS) sum += noiseAt(x * scale + shift, y * scale + shift, z * scale + shift) * weight;

  return Math.min(1, Math.max(0, (sum - 0.5) * SPREAD + 0.5));
}

function noiseAt(x, y, z) {
  const cell = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = [x - cell[0], y - cell[1], z - cell[2]].map(value => value * value * (3 - 2 * value));
  const corner = (dx, dy, dz) => hashOf(cell[0] + dx, cell[1] + dy, cell[2] + dz);
  const mix = (a, b, share) => a + (b - a) * share;

  const low = mix(mix(corner(0, 0, 0), corner(1, 0, 0), ease[0]), mix(corner(0, 1, 0), corner(1, 1, 0), ease[0]), ease[1]);
  const high = mix(mix(corner(0, 0, 1), corner(1, 0, 1), ease[0]), mix(corner(0, 1, 1), corner(1, 1, 1), ease[0]), ease[1]);

  return mix(low, high, ease[2]);
}

function hashOf(x, y, z) {
  let hash = (Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f)) >>> 0;

  hash = Math.imul(hash ^ hash >>> 16, 0x7feb352d) >>> 0;
  hash = Math.imul(hash ^ hash >>> 15, 0x846ca68b) >>> 0;
  hash = (hash ^ hash >>> 16) >>> 0;

  return hash / 4294967295;
}

export const GRAIN_CODE = `
float grainHash(ivec3 cell) {
  uint hash = uint(cell.x) * 0x8da6b343u ^ uint(cell.y) * 0xd8163841u ^ uint(cell.z) * 0xcb1ab31fu;

  hash = (hash ^ (hash >> 16)) * 0x7feb352du;
  hash = (hash ^ (hash >> 15)) * 0x846ca68bu;
  hash = hash ^ (hash >> 16);

  return float(hash) / 4294967295.0;
}

float grainNoise(vec3 point) {
  vec3 floored = floor(point);
  ivec3 cell = ivec3(floored);
  vec3 inside = point - floored;
  vec3 ease = inside * inside * (3.0 - 2.0 * inside);

  float low = mix(
    mix(grainHash(cell), grainHash(cell + ivec3(1, 0, 0)), ease.x),
    mix(grainHash(cell + ivec3(0, 1, 0)), grainHash(cell + ivec3(1, 1, 0)), ease.x), ease.y);
  float high = mix(
    mix(grainHash(cell + ivec3(0, 0, 1)), grainHash(cell + ivec3(1, 0, 1)), ease.x),
    mix(grainHash(cell + ivec3(0, 1, 1)), grainHash(cell + ivec3(1, 1, 1)), ease.x), ease.y);

  return mix(low, high, ease.z);
}

float grain(vec3 point) {
  float sum = ${LAYERS.map(([scale, weight, shift]) => `grainNoise(point * ${scale.toFixed(2)} + ${shift.toFixed(1)}) * ${weight.toFixed(2)}`).join(" + ")};

  return clamp((sum - 0.5) * ${SPREAD.toFixed(2)} + 0.5, 0.0, 1.0);
}
`;
