/*
  An atlas lays every surface of a mesh flat in one square picture, so what is
  worked out once for each spot of a surface, such as how much light reaches it,
  can be kept in that picture and looked up when it is drawn.

  First, triangles longer than a share of the whole are split in two, until none
  are, so that their corners are close enough together to carry such values too.

  Then triangles which touch, have the same surface and face roughly the same way
  are gathered into a chart. A chart is laid flat by looking at it straight on from
  the way its first triangle faces, so a flat side comes out exact and a rounded
  edge only a little squeezed. Corners shared by two charts are made twice, as they
  are at two places in the picture.

  The charts are packed in rows, tallest first, with a gap of a few dots around
  each so that one never bleeds into the next. A dot is about `dot` units wide; a
  mesh too large for the largest picture gets coarser dots.

  Spots are where each corner is in the picture, from 0 to 1 across and down.
*/

import { add, cross, dot, length, scale, subtract, unit } from "../space/vector.js";

const SAME_WAY = Math.cos(35 * Math.PI / 180);
const SPLIT_SHARE = 1 / 10;
const GAP = 3;
const SMALLEST = 16;
const LARGEST = 512;
const GROWTH = 1.25;
const PRECISION = 1e4;

export function laidOut(mesh, { dot: wanted = 1, largest = LARGEST } = {}) {
  const corners = cornersOf(mesh);
  const triangles = split(corners, trianglesOf(mesh), splitLength(corners));
  const charts = chartsOf(corners, triangles);
  const flat = charts.map(chart => flatten(corners, chart));
  const { size, scale: across, places } = pack(flat, wanted, largest);

  return build(mesh, corners, flat, places, size, across);
}

function cornersOf(mesh) {
  return Array.from({ length: mesh.corners }, (_, corner) => ({
    point: mesh.point(corner),
    normal: mesh.normal(corner),
    owner: mesh.owners[corner]
  }));
}

function trianglesOf(mesh) {
  const triangles = [];

  for (let index = 0; index < mesh.indices.length; index += 3) triangles.push(Array.from(mesh.indices.subarray(index, index + 3)));

  return triangles;
}

function splitLength(corners) {
  const points = corners.map(corner => corner.point);

  if (!points.length) return Infinity;

  const low = [0, 1, 2].map(axis => Math.min(...points.map(point => point[axis])));
  const high = [0, 1, 2].map(axis => Math.max(...points.map(point => point[axis])));

  return Math.max(length(subtract(high, low)) * SPLIT_SHARE, 1e-6);
}

function split(corners, triangles, longest) {
  const done = [];
  const waiting = [...triangles];
  const middles = new Map();

  while (waiting.length) {
    const triangle = waiting.pop();
    const sides = [0, 1, 2].map(side => length(subtract(corners[triangle[(side + 1) % 3]].point, corners[triangle[side]].point)));
    const side = sides.indexOf(Math.max(...sides));

    if (sides[side] <= longest) {
      done.push(triangle);
      continue;
    }

    const start = triangle[side];
    const end = triangle[(side + 1) % 3];
    const other = triangle[(side + 2) % 3];
    const middle = middleOf(corners, middles, start, end);

    waiting.push([start, middle, other], [middle, end, other]);
  }

  return done;
}

function middleOf(corners, middles, start, end) {
  const key = start < end ? `${start}/${end}` : `${end}/${start}`;

  if (middles.has(key)) return middles.get(key);

  const one = corners[start];
  const other = corners[end];
  const corner = corners.push({
    point: scale(add(one.point, other.point), 0.5),
    normal: unit(add(one.normal, other.normal)),
    owner: one.owner
  }) - 1;

  middles.set(key, corner);

  return corner;
}

function chartsOf(corners, triangles) {
  const facing = triangles.map(triangle => facingOf(corners, triangle));
  const neighbors = neighborsOf(corners, triangles);
  const chartOf = new Array(triangles.length).fill(-1);
  const charts = [];

  triangles.forEach((_, seed) => {
    if (chartOf[seed] >= 0) return;

    const chart = { way: facing[seed], triangles: [] };
    const waiting = [seed];

    chartOf[seed] = charts.length;

    while (waiting.length) {
      const triangle = waiting.pop();

      chart.triangles.push(triangles[triangle]);

      for (const next of neighbors[triangle]) {
        if (chartOf[next] >= 0 || dot(facing[next], chart.way) < SAME_WAY) continue;

        chartOf[next] = charts.length;
        waiting.push(next);
      }
    }

    charts.push(chart);
  });

  return charts;
}

function facingOf(corners, [a, b, c]) {
  const [first, second, third] = [a, b, c].map(corner => corners[corner].point);
  const normal = cross(subtract(second, first), subtract(third, first));

  return length(normal) > 0 ? unit(normal) : corners[a].normal;
}

function neighborsOf(corners, triangles) {
  const sides = new Map();
  const neighbors = triangles.map(() => []);

  triangles.forEach((triangle, index) => {
    for (let side = 0; side < 3; side++) {
      const start = corners[triangle[side]];
      const end = corners[triangle[(side + 1) % 3]];
      const key = [keyOf(start.point), keyOf(end.point)].sort().join("|") + `/${start.owner}`;
      const known = sides.get(key);

      if (known === undefined) {
        sides.set(key, index);
        continue;
      }

      neighbors[index].push(known);
      neighbors[known].push(index);
    }
  });

  return neighbors;
}

function flatten(corners, { way, triangles }) {
  const pick = Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const across = unit(cross(pick, way));
  const down = cross(way, across);
  const own = new Map();
  const spots = [];

  const local = triangles.map(triangle => triangle.map(corner => {
    if (!own.has(corner)) {
      const point = corners[corner].point;

      own.set(corner, spots.length);
      spots.push([dot(point, across), dot(point, down)]);
    }

    return own.get(corner);
  }));

  const low = [Math.min(...spots.map(spot => spot[0])), Math.min(...spots.map(spot => spot[1]))];
  const placed = spots.map(([x, y]) => [x - low[0], y - low[1]]);
  const width = Math.max(...placed.map(spot => spot[0]));
  const height = Math.max(...placed.map(spot => spot[1]));

  return { corners: [...own.keys()], spots: placed, triangles: local, width, height };
}

function pack(charts, wanted, largest) {
  const area = charts.reduce((sum, chart) => sum + chart.width * chart.height, 0);
  const order = charts.map((_, index) => index).sort((one, other) => charts[other].height - charts[one].height);

  let across = wanted;
  let size = fitting(Math.sqrt(area * 1.4) / across);

  if (size > largest) {
    across = Math.sqrt(area * 1.4) / largest;
    size = largest;
  }

  for (;;) {
    const places = shelves(charts, order, size, across);

    if (places) return { size, scale: across, places };
    if (size < largest) size *= 2;
    else across *= GROWTH;
  }
}

function fitting(dots) {
  return Math.max(SMALLEST, 2 ** Math.ceil(Math.log2(Math.max(dots, 1))));
}

function shelves(charts, order, size, across) {
  const places = new Array(charts.length);
  let x = GAP;
  let y = GAP;
  let row = 0;

  for (const index of order) {
    const width = Math.ceil(charts[index].width / across) + 1;
    const height = Math.ceil(charts[index].height / across) + 1;

    if (x + width + GAP > size) {
      x = GAP;
      y += row + GAP;
      row = 0;
    }

    if (x + width + GAP > size || y + height + GAP > size) return null;

    places[index] = [x, y];
    x += width + GAP;
    row = Math.max(row, height);
  }

  return places;
}

function build(mesh, corners, charts, places, size, across) {
  const positions = [];
  const normals = [];
  const owners = [];
  const spots = [];
  const indices = [];

  charts.forEach((chart, index) => {
    const start = owners.length;
    const [x, y] = places[index];

    chart.corners.forEach((corner, at) => {
      const { point, normal, owner } = corners[corner];
      const [u, v] = chart.spots[at];

      positions.push(...point);
      normals.push(...normal);
      owners.push(owner);
      spots.push((x + 0.5 + u / across) / size, (y + 0.5 + v / across) / size);
    });

    for (const triangle of chart.triangles) indices.push(...triangle.map(corner => start + corner));
  });

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    owners: new Uint16Array(owners),
    indices: new Uint32Array(indices),
    surfaces: mesh.surfaces,
    stamp: mesh.stamp,
    spots: new Float32Array(spots),
    atlas: size
  };
}

function keyOf(point) {
  return point.map(value => Math.round(value * PRECISION)).join();
}
