/*
  Rays works out on the processor how much light reaches each sample of a mesh:
  the slow way, for machines whose graphics card cannot (see card.js).

  From each sample, rays go out over the half of the sky it faces, more of them
  straight out than to the side, as light falls. A ray which hits the mesh within
  the reach is shadowed. Two reaches are asked at once: far, for the shadow one
  part casts on another, and near, for the dark of corners and creases.

  Only the triangles which block light are given; the samples can be anywhere.
  The triangles are kept in a tree of boxes, so a ray only tests the few it might
  hit. Each ray starts a little off the surface, so it does not hit where it starts.

  The answer is two numbers for each sample, far and then near, each from 0 for no
  light to 1 for all of it.
*/

import { cross, dot, subtract, unit } from "../space/vector.js";

const LEAF = 4;
const OFFSET = 1e-3;

export class Rays {
  #tree;
  #triangles;

  constructor(mesh, blocking = mesh.indices) {
    this.#triangles = trianglesOf(mesh, blocking);
    this.#tree = treeOf(this.#triangles);
  }

  lightOf(samples, { far, near, rays }) {
    const count = samples.length / 6;
    const answer = new Float32Array(count * 2);
    const ways = skyOf(rays);
    const lift = far * OFFSET;

    for (let sample = 0; sample < count; sample++) {
      const at = sample * 6;
      const point = [samples[at], samples[at + 1], samples[at + 2]];
      const normal = [samples[at + 3], samples[at + 4], samples[at + 5]];
      const { across, down } = basisOf(normal);
      const start = point.map((value, axis) => value + normal[axis] * lift);

      let farLit = 0;
      let nearLit = 0;

      for (const [x, y, z] of ways) {
        const way = [0, 1, 2].map(axis => across[axis] * x + down[axis] * y + normal[axis] * z);
        const hit = this.#nearest(start, way, far);

        if (hit >= far) farLit++;
        if (hit >= near) nearLit++;
      }

      answer[sample * 2] = farLit / ways.length;
      answer[sample * 2 + 1] = nearLit / ways.length;
    }

    return answer;
  }

  #nearest(start, way, reach) {
    const inverse = way.map(value => 1 / value);
    const waiting = [this.#tree];

    let best = reach;

    while (waiting.length) {
      const node = waiting.pop();

      if (entry(node, start, inverse) >= best) continue;

      if (node.triangles) {
        for (const triangle of node.triangles) best = Math.min(best, hitOf(this.#triangles[triangle], start, way));

        continue;
      }

      waiting.push(node.first, node.second);
    }

    return best;
  }
}

export function skyOf(count) {
  const golden = Math.PI * (3 - Math.sqrt(5));

  return Array.from({ length: count }, (_, index) => {
    const height = Math.sqrt(1 - (index + 0.5) / count);
    const side = Math.sqrt(1 - height * height);
    const turn = index * golden;

    return [Math.cos(turn) * side, Math.sin(turn) * side, height];
  });
}

function basisOf(normal) {
  const pick = Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const across = unit(cross(pick, normal));

  return { across, down: cross(normal, across) };
}

function trianglesOf(mesh, blocking) {
  const triangles = [];

  for (let index = 0; index < blocking.length; index += 3) {
    const [a, b, c] = [0, 1, 2].map(side => mesh.point(blocking[index + side]));
    const low = [0, 1, 2].map(axis => Math.min(a[axis], b[axis], c[axis]));
    const high = [0, 1, 2].map(axis => Math.max(a[axis], b[axis], c[axis]));

    triangles.push({ a, one: subtract(b, a), two: subtract(c, a), low, high, middle: low.map((value, axis) => (value + high[axis]) / 2) });
  }

  return triangles;
}

function treeOf(triangles) {
  return nodeOf(triangles, triangles.map((_, index) => index));
}

function nodeOf(triangles, chosen) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];

  for (const index of chosen) {
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis], triangles[index].low[axis]);
      high[axis] = Math.max(high[axis], triangles[index].high[axis]);
    }
  }

  if (chosen.length <= LEAF) return { low, high, triangles: chosen };

  const sizes = [0, 1, 2].map(axis => high[axis] - low[axis]);
  const axis = sizes.indexOf(Math.max(...sizes));
  const sorted = [...chosen].sort((one, other) => triangles[one].middle[axis] - triangles[other].middle[axis]);
  const half = sorted.length >> 1;

  return { low, high, first: nodeOf(triangles, sorted.slice(0, half)), second: nodeOf(triangles, sorted.slice(half)) };
}

function entry(node, start, inverse) {
  let near = 0;
  let far = Infinity;

  for (let axis = 0; axis < 3; axis++) {
    const one = (node.low[axis] - start[axis]) * inverse[axis];
    const two = (node.high[axis] - start[axis]) * inverse[axis];

    near = Math.max(near, Math.min(one, two));
    far = Math.min(far, Math.max(one, two));
  }

  return near <= far ? near : Infinity;
}

function hitOf({ a, one, two }, start, way) {
  const side = cross(way, two);
  const area = dot(one, side);

  if (Math.abs(area) < 1e-12) return Infinity;

  const inverse = 1 / area;
  const offset = subtract(start, a);
  const u = dot(offset, side) * inverse;

  if (u < 0 || u > 1) return Infinity;

  const up = cross(offset, one);
  const v = dot(way, up) * inverse;

  if (v < 0 || u + v > 1) return Infinity;

  const distance = dot(two, up) * inverse;

  return distance > 0 ? distance : Infinity;
}
