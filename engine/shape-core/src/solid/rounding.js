/*
  Rounding gives a convex solid rounded edges, as a real part has: light catches on
  them, where a knife edge shows nothing.

  Each edge where two faces meet at an angle gets a few narrow faces of its own.
  Each lies on a plane which touches a rod of the given radius, lying in the corner
  along the edge, so together they follow the rod round. Since every one is a plane
  the solid stays convex, and cutting works as before. Their normals bend along the
  rod, so the light runs over them smoothly.

  Steps is how many narrow faces an edge gets: one is a bevel. Faces which meet
  almost flat, as on a sphere, are left alone. The radius is never more than a third
  of how thick the solid is, so a thin plate keeps its faces.

  How many steps each quality of edges (see draw/quality.js) takes is in STEPS.

  The edges where a cut meets the outside are not rounded, as they belong to neither
  solid alone. The edges of the cut itself are, which rounds the corners inside it.
*/

import { add, cross, dot, length, scale, subtract, unit } from "../space/vector.js";
import { Face } from "./face.js";
import { Solid } from "./solid.js";

export const STEPS = { full: 3, fewer: 1, none: 0 };

const FLAT = Math.cos(25 * Math.PI / 180);
const SHARE = 1 / 3;
const EPSILON = 1e-5;
const PRECISION = 1e4;
const SMALLEST = 1e-8;

export function rounded(solid, radius, steps) {
  if (radius <= EPSILON || steps < 1) return solid;

  const reach = Math.min(radius, thickness(solid.faces) * SHARE);

  if (reach <= EPSILON) return solid;

  const bends = edgesOf(solid.faces).filter(isSharp).flatMap(edge => bendsOf(edge, reach, steps));

  if (!bends.length) return solid;

  const size = spanOf(solid.faces) * 2;
  const cutters = bends.map(bend => bend.plane);
  const kept = solid.faces.map(face => clipped(face, cutters)).filter(isUsable);

  const added = bends.map((bend, index) => {
    const others = [...solid.faces.map(face => face.plane), ...cutters.filter((_, at) => at !== index)];
    const face = clipped(wide(bend, size), others);

    return face && new Face(face.points, face.points.map(point => bend.normalAt(point)), bend.plane);
  }).filter(isUsable);

  return new Solid([...kept, ...added], solid.surface, solid.cuts);
}

function thickness(faces) {
  const points = faces.flatMap(face => face.points);

  return Math.min(...faces.map(({ plane }) => Math.max(...points.map(point => plane.reach - dot(point, plane.direction)))));
}

function spanOf(faces) {
  const points = faces.flatMap(face => face.points);
  const low = [0, 1, 2].map(axis => Math.min(...points.map(point => point[axis])));
  const high = [0, 1, 2].map(axis => Math.max(...points.map(point => point[axis])));

  return length(subtract(high, low)) + 1;
}

function edgesOf(faces) {
  const edges = new Map();

  for (const face of faces) {
    face.points.forEach((start, index) => {
      const end = face.points[(index + 1) % face.points.length];
      const key = [keyOf(start), keyOf(end)].sort().join("|");

      if (keyOf(start) === keyOf(end)) return;

      const edge = edges.get(key) ?? { start, end, faces: [] };

      edge.faces.push(face);
      edges.set(key, edge);
    });
  }

  return [...edges.values()].filter(edge => edge.faces.length === 2);
}

function isSharp({ faces: [first, second] }) {
  return dot(first.plane.direction, second.plane.direction) < FLAT;
}

function bendsOf({ start, end, faces: [first, second] }, radius, steps) {
  const one = first.plane.direction;
  const other = second.plane.direction;
  const near = dot(one, other);
  const angle = Math.acos(Math.max(-1, Math.min(1, near)));
  const middle = subtract(start, scale(add(one, other), radius / (1 + near)));
  const along = unit(subtract(end, start));

  return Array.from({ length: steps }, (_, index) => {
    const share = (index + 1) / (steps + 1);
    const direction = unit(add(scale(one, Math.sin((1 - share) * angle)), scale(other, Math.sin(share * angle))));

    return new Bend({ direction, reach: dot(direction, middle) + radius }, middle, along);
  });
}

class Bend {
  constructor(plane, middle, along) {
    this.plane = plane;
    this.middle = middle;
    this.along = along;
  }

  normalAt(point) {
    const away = subtract(point, this.middle);
    const across = subtract(away, scale(this.along, dot(away, this.along)));

    return length(across) < SMALLEST ? this.plane.direction : unit(across);
  }
}

function wide({ plane, along, middle: rod }, size) {
  const across = cross(plane.direction, along);
  const middle = add(rod, scale(plane.direction, plane.reach - dot(plane.direction, rod)));
  const corner = (forward, side) => add(middle, add(scale(along, forward * size), scale(across, side * size)));
  const points = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];

  return new Face(points, points.map(() => plane.direction), plane);
}

function clipped(face, planes) {
  let rest = face;

  for (const plane of planes) {
    const heights = rest.heights(plane);

    if (Math.max(...heights) <= EPSILON) continue;
    if (Math.min(...heights) >= -EPSILON) return null;

    rest = rest.split(heights).back;
  }

  return rest;
}

function isUsable(face) {
  if (!face || face.points.length < 3) return false;

  const [first, ...rest] = face.points;
  let area = [0, 0, 0];

  for (let index = 0; index < rest.length - 1; index++) {
    area = add(area, cross(subtract(rest[index], first), subtract(rest[index + 1], first)));
  }

  return length(area) > SMALLEST;
}

function keyOf(point) {
  return point.map(value => Math.round(value * PRECISION)).join();
}
