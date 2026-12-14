/*
  The samples of an atlas (see mesh/atlas.js): each dot whose middle is on a
  triangle, where that is on the mesh and which way it faces there, and then each
  corner. Six numbers each: the point and the normal. Dots says which dot of the
  atlas each sample of a triangle is. A picture over the atlas can have more dots
  than the atlas, as the spots run from 0 to 1 whatever its size.

  Gaps are the dots around each chart, which no triangle covers. A picture which is
  smoothed when drawn would bleed into them, so they are filled from the dots next
  to them, a few rings deep. GapsOf works out once which dot is filled from which,
  in an order where each is filled after all of those it is filled from, so a
  picture which changes often is filled again quickly.
*/

import { unit } from "../space/vector.js";

const INSIDE = -1e-4;
const RINGS = 4;
const AROUND = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];

export function samplesOf(mesh, size = mesh.atlas) {
  const owner = new Int32Array(size * size).fill(-1);
  const found = [];

  for (let index = 0; index < mesh.indices.length; index += 3) {
    const corners = [0, 1, 2].map(side => mesh.indices[index + side]);
    const spots = corners.map(corner => mesh.spot(corner).map(value => value * size));

    for (const [dot, weights] of dotsIn(spots, size)) {
      if (owner[dot] >= 0) continue;

      owner[dot] = found.length;
      found.push({ dot, corners, weights });
    }
  }

  const samples = new Float32Array((found.length + mesh.corners) * 6);

  found.forEach(({ corners, weights }, sample) => {
    const point = blend(corners.map(corner => mesh.point(corner)), weights);
    const normal = unit(blend(corners.map(corner => mesh.normal(corner)), weights));

    samples.set([...point, ...normal], sample * 6);
  });

  for (let corner = 0; corner < mesh.corners; corner++) samples.set([...mesh.point(corner), ...mesh.normal(corner)], (found.length + corner) * 6);

  return { samples, dots: found.map(entry => entry.dot) };
}

export function gapsOf(size, dots) {
  const known = new Uint8Array(size * size);
  const gaps = [];

  for (const dot of dots) known[dot] = 1;

  for (let ring = 0; ring < RINGS; ring++) {
    const before = known.slice();

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dot = y * size + x;

        if (before[dot]) continue;

        const from = neighbors(before, size, x, y);

        if (!from.length) continue;

        gaps.push({ dot, from });
        known[dot] = 1;
      }
    }
  }

  return gaps;
}

export function fill(bytes, gaps) {
  for (const { dot, from } of gaps) {
    for (let channel = 0; channel < 4; channel++) {
      let sum = 0;

      for (const at of from) sum += bytes[at * 4 + channel];

      bytes[dot * 4 + channel] = Math.round(sum / from.length);
    }
  }
}

function* dotsIn([a, b, c], size) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

  if (Math.abs(area) < 1e-9) return;

  const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const right = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const top = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const bottom = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));

  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const point = [x + 0.5, y + 0.5];
      const first = side(b, c, point) / area;
      const second = side(c, a, point) / area;
      const third = 1 - first - second;

      if (first >= INSIDE && second >= INSIDE && third >= INSIDE) yield [y * size + x, [first, second, third]];
    }
  }
}

function side(from, to, point) {
  return (to[0] - from[0]) * (point[1] - from[1]) - (to[1] - from[1]) * (point[0] - from[0]);
}

function blend(points, weights) {
  return [0, 1, 2].map(axis => points.reduce((sum, point, index) => sum + point[axis] * weights[index], 0));
}

function neighbors(known, size, x, y) {
  const found = [];

  for (const [dx, dy] of AROUND) {
    const nx = x + dx;
    const ny = y + dy;

    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    if (known[ny * size + nx]) found.push(ny * size + nx);
  }

  return found;
}
