/*
  Edges finds where a mesh sticks out, so wear can rub through the paint there
  first, as it does on anything which is used.

  An edge sticks out where two triangles meet at more than a slight angle, and the
  second bends away behind the first. Edges where a mesh folds in, such as the
  bottom of a groove, do not count: those collect grime instead (see rays.js).
  Each step of a rounded edge counts, so the whole rounding wears.

  Nearness is 1 on such an edge, and falls to 0 at the reach.

  The edges are kept in a grid of cells as wide as the reach, so a sample only
  measures against the few in and around its own cell.
*/

import { add, cross, dot, length, scale, subtract, unit } from "../space/vector.js";

const BENT = Math.cos(15 * Math.PI / 180);
const PRECISION = 1e4;

export class Edges {
  #reach;
  #cells = new Map();

  constructor(mesh, reach) {
    this.#reach = reach;
    this.count = 0;

    for (const edge of outwardOf(mesh)) this.#add(edge);
  }

  nearness(samples) {
    const count = samples.length / 6;
    const answer = new Float32Array(count);

    for (let sample = 0; sample < count; sample++) {
      const at = sample * 6;
      const point = [samples[at], samples[at + 1], samples[at + 2]];

      answer[sample] = Math.max(0, 1 - this.#distance(point) / this.#reach);
    }

    return answer;
  }

  #add(edge) {
    const low = this.#cell(edge.start.map((value, axis) => Math.min(value, edge.end[axis])));
    const high = this.#cell(edge.start.map((value, axis) => Math.max(value, edge.end[axis])));

    this.count++;

    for (let x = low[0]; x <= high[0]; x++) {
      for (let y = low[1]; y <= high[1]; y++) {
        for (let z = low[2]; z <= high[2]; z++) {
          const key = `${x},${y},${z}`;

          if (!this.#cells.has(key)) this.#cells.set(key, []);

          this.#cells.get(key).push(edge);
        }
      }
    }
  }

  #distance(point) {
    const [x, y, z] = this.#cell(point);

    let best = Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const edge of this.#cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) best = Math.min(best, distanceTo(point, edge));
        }
      }
    }

    return best;
  }

  #cell(point) {
    return point.map(value => Math.floor(value / this.#reach));
  }
}

function outwardOf(mesh) {
  const sides = new Map();
  const edges = [];

  for (let index = 0; index < mesh.indices.length; index += 3) {
    const corners = [0, 1, 2].map(side => mesh.point(mesh.indices[index + side]));
    const facing = cross(subtract(corners[1], corners[0]), subtract(corners[2], corners[0]));

    if (length(facing) === 0) continue;

    const triangle = { corners, facing: unit(facing) };

    for (let side = 0; side < 3; side++) {
      const start = corners[side];
      const end = corners[(side + 1) % 3];
      const key = [keyOf(start), keyOf(end)].sort().join("|");
      const other = sides.get(key);

      if (!other) {
        sides.set(key, { triangle, far: corners[(side + 2) % 3] });
        continue;
      }

      sides.delete(key);

      if (isOutward(other, triangle, corners[(side + 2) % 3])) edges.push({ start, end });
    }
  }

  return edges;
}

function isOutward(first, second, far) {
  if (dot(first.triangle.facing, second.facing) > BENT) return false;

  return dot(first.triangle.facing, subtract(far, first.triangle.corners[0])) < 0;
}

function distanceTo(point, { start, end }) {
  const along = subtract(end, start);
  const size = dot(along, along);
  const share = size > 0 ? Math.min(1, Math.max(0, dot(subtract(point, start), along) / size)) : 0;

  return length(subtract(point, add(start, scale(along, share))));
}

function keyOf(point) {
  return point.map(value => Math.round(value * PRECISION)).join();
}
