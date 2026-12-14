/*
  A Mesh is finished triangles, ready to draw. It is never changed once made.

  The numbers are kept flat, since that is what the graphics card takes:
    positions  three numbers for each corner
    normals    three numbers for each corner
    owners     which surface each corner belongs to
    indices    three corners for each triangle

  Slots are its materials, each once. Surfaces name the slot they use, and what
  a slot looks like is up to whoever draws the mesh.

  A mesh can also be laid out in an atlas (see atlas.js), and then baked (see
  bake/baker.js):
    spots      two numbers for each corner: where it is in the atlas
    atlas      how many dots wide and high the atlas is
    light      a byte for each corner: how much light reaches it, 255 all
    maps       four bytes for each dot of the atlas: how much light reaches it
               from far, how near it is to an edge which sticks out, how much
               from near, and its grain
    baked      how it was baked: on the graphics card or not, and how finely

  Plain is the mesh without its atlas and bake, which is much smaller to keep.

  Small maps are the maps at half their size, each dot the average of four, for
  machines which draw them small.

  The outline is the few points which stick out the furthest, enough to find
  the lowest point of a mesh in any pose without going through all of it.
*/

import { Bounds } from "../space/bounds.js";
import { MeshBuilder } from "./builder.js";
import { laidOut } from "./atlas.js";
import { decode, encode } from "./file.js";

const STEPS = [-2, -1, 0, 1, 2];

const DIRECTIONS = STEPS.flatMap(x => STEPS.flatMap(y => STEPS.map(z => [x, y, z])))
  .filter(direction => direction.some(n => Math.abs(n) === 2));

export class Mesh {
  #bounds;
  #outline;
  #slots;
  #smallMaps;

  constructor({ positions, normals, owners, indices, surfaces, stamp = "", spots = null, atlas = 0, light = null, maps = null, baked = null }) {
    this.positions = positions;
    this.normals = normals;
    this.owners = owners;
    this.indices = indices;
    this.surfaces = surfaces;
    this.stamp = stamp;
    this.spots = spots;
    this.atlas = spots ? atlas : 0;
    this.light = light;
    this.maps = maps;
    this.baked = light ? baked : null;
  }

  static fromSolids(solids) {
    const builder = new MeshBuilder();

    for (const solid of solids) builder.addSolid(solid);

    return new Mesh(builder.finish());
  }

  static fromBytes(bytes) {
    return new Mesh(decode(bytes));
  }

  get bytes() {
    return encode(this);
  }

  get isBaked() {
    return Boolean(this.light);
  }

  laidOut(options) {
    return new Mesh(laidOut(this, options));
  }

  get plain() {
    const { positions, normals, owners, indices, surfaces, stamp } = this;

    return this.spots ? new Mesh({ positions, normals, owners, indices, surfaces, stamp }) : this;
  }

  spot(corner) {
    return [this.spots[corner * 2], this.spots[corner * 2 + 1]];
  }

  get smallMaps() {
    if (!this.maps) return null;

    this.#smallMaps ??= halved(this.maps, this.atlas);

    return this.#smallMaps;
  }

  get corners() {
    return this.owners.length;
  }

  get bounds() {
    this.#bounds ??= Bounds.around(this.points());

    return this.#bounds;
  }

  get slots() {
    this.#slots ??= [...new Set(this.surfaces.map(surface => surface.material))];

    return this.#slots;
  }

  get outline() {
    this.#outline ??= outermost([...this.points()]);

    return this.#outline;
  }

  point(corner) {
    const start = corner * 3;

    return [this.positions[start], this.positions[start + 1], this.positions[start + 2]];
  }

  normal(corner) {
    const start = corner * 3;

    return [this.normals[start], this.normals[start + 1], this.normals[start + 2]];
  }

  *points(wanted = () => true) {
    for (let corner = 0; corner < this.corners; corner++) {
      if (wanted(this.owners[corner])) yield this.point(corner);
    }
  }
}

function halved(bytes, size) {
  const half = size / 2;
  const smaller = new Uint8Array(half * half * 4);

  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      for (let channel = 0; channel < 4; channel++) {
        const at = (dx, dy) => bytes[((y * 2 + dy) * size + x * 2 + dx) * 4 + channel];

        smaller[(y * half + x) * 4 + channel] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) >> 2;
      }
    }
  }

  return smaller;
}

function outermost(points) {
  if (!points.length) return [];

  const furthest = DIRECTIONS.map(direction => {
    let best = points[0];
    let reach = -Infinity;

    for (const point of points) {
      const here = point[0] * direction[0] + point[1] * direction[1] + point[2] * direction[2];

      if (here <= reach) continue;

      best = point;
      reach = here;
    }

    return best;
  });

  return [...new Set(furthest)];
}
