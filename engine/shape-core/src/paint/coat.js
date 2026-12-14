/*
  A Coat is the spray paint on one mesh: a picture over its atlas (see
  mesh/atlas.js), four bytes for each dot, the color of the paint and how much of
  it there is, the color multiplied by that amount, so the picture can be smoothed
  when drawn without dark edges. It is worked out from the strokes (see stroke.js). It has twice as
  many dots across as the atlas, up to LARGEST, as paint has sharper edges than
  light. Only a mesh which is laid out in an atlas can be sprayed.

  The spray flies along the direction of its stroke, so it lands as a band around
  the path of the points, as wide as the stroke, wider where the pressure is high
  and narrower where it is low. Measured across that direction, a slanted surface
  gets a longer mark, as it would. It lands only on what faces it, thinner where
  that is at a slant, and not much further in front of or behind the path than it
  is wide, so the far side of a plate stays clean.

  The brushes:
    round     a band with an edge as sharp as the hardness
    soft      a wider band which fades from its middle
    mist      a grainy haze, thick in the middle and thinner outward
    splatter  drops of all sizes thrown around each point, no band
    streak    a band, and paint running down from it in drips, down being down in
              the space of what it landed on, as that was built

  Where parts of one stroke cross, they do not add up: a stroke is as thick as
  its thickest part. Each stroke covers what is under it by its flow; erasing takes
  that much away.

  A stroke can be sprayed a few points at a time, while it is being made, which
  only works out the new part. Transform takes the points of a stroke into the
  space of the mesh.

  Coated gives the coat of a mesh with these strokes on it. Coats are kept for the
  last few lists of strokes of each mesh; one which adds strokes to a list it
  knows starts from that. What it gives is shared: copy it before spraying more.
*/

import { fill, gapsOf, samplesOf } from "../bake/samples.js";
import { Transform } from "../space/transform.js";
import { cross, unit } from "../space/vector.js";

const CELLS = 48;
const REACH = { round: 1, soft: 1.5, mist: 1.3, splatter: 1.9, streak: 1 };
const DEPTH = 1.5;
const LEAST_WIDTH = 0.4;
const FACING = [0.02, 0.3];
const SPECK = 3;
const DROPS = [6, 8];
const DRIPS = 0.4;
const KEPT = 8;
const FINER = 2;
const LARGEST = 1024;

const layouts = new WeakMap();
const kept = new WeakMap();

export class Coat {
  #layout;
  #paint;
  #bytes;
  #under = null;
  #cover = null;
  #current = null;
  #marks;
  #call = 0;
  #dirty = false;

  constructor(mesh) {
    if (!Coat.fits(mesh)) throw new Error("Only a mesh laid out in an atlas can be sprayed");

    this.#layout = layoutOf(mesh);
    this.#paint = new Float32Array(this.#layout.count * 4);
    this.#bytes = new Uint8Array(this.size * this.size * 4);
    this.#marks = new Int32Array(this.#layout.count);
    this.version = 0;
  }

  static fits(mesh) {
    return Boolean(mesh.spots) && mesh.indices.length > 0;
  }

  get size() {
    return this.#layout.size;
  }

  get bytes() {
    if (this.#dirty) fill(this.#bytes, this.#layout.gaps);

    this.#dirty = false;

    return this.#bytes;
  }

  copy() {
    const coat = new Coat(this.#layout.mesh);

    coat.#paint.set(this.#paint);
    coat.#bytes.set(this.#bytes);
    coat.#dirty = this.#dirty;

    return coat;
  }

  spray(stroke, color, transform = new Transform(), from = 0) {
    const { points } = stroke;

    if (from >= points.length) return;
    if (from === 0 || this.#current !== stroke.id) this.#begin(stroke.id);

    const flight = flightOf(stroke, transform);
    const placed = index => placedOf(stroke, transform, flight, index);
    const touched = [];
    const cover = (sample, value) => this.#raise(sample, value * stroke.flow, touched);

    this.#call++;

    for (let index = from; index < points.length; index++) {
      const here = placed(index);

      if (stroke.brush === "splatter") this.#drops(here, index, stroke, flight, cover);
      else this.#band(placed(Math.max(index - 1, 0)), here, stroke, flight, cover);

      if (stroke.brush === "streak") this.#drip(here, index, stroke, flight, cover);
    }

    this.#compose(touched, stroke.erase ? null : color);
  }

  #begin(id) {
    this.#current = id;
    this.#under = this.#paint.slice();
    this.#cover = new Float32Array(this.#layout.count);
  }

  #raise(sample, value, touched) {
    if (value <= this.#cover[sample]) return;

    this.#cover[sample] = value;

    if (this.#marks[sample] === this.#call) return;

    this.#marks[sample] = this.#call;
    touched.push(sample);
  }

  #band(start, end, stroke, flight, cover) {
    const reach = REACH[stroke.brush];
    const widest = Math.max(start.radius, end.radius) * reach;
    const { points, normals } = this.#layout;
    const [dx, dy, dz] = flight.toward;
    const along = [end.point[0] - start.point[0], end.point[1] - start.point[1], end.point[2] - start.point[2]];
    const alongDepth = along[0] * dx + along[1] * dy + along[2] * dz;
    const across = [along[0] - dx * alongDepth, along[1] - dy * alongDepth, along[2] - dz * alongDepth];
    const span = across[0] ** 2 + across[1] ** 2 + across[2] ** 2;

    this.#visit(start.point, end.point, widest * DEPTH, sample => {
      const facing = -(normals[sample * 3] * dx + normals[sample * 3 + 1] * dy + normals[sample * 3 + 2] * dz);

      if (facing <= FACING[0]) return;

      const px = points[sample * 3] - start.point[0];
      const py = points[sample * 3 + 1] - start.point[1];
      const pz = points[sample * 3 + 2] - start.point[2];
      const pointDepth = px * dx + py * dy + pz * dz;
      const share = span > 1e-12 ? clamp(((px - dx * pointDepth) * across[0] + (py - dy * pointDepth) * across[1] + (pz - dz * pointDepth) * across[2]) / span) : 0;
      const ox = px - along[0] * share;
      const oy = py - along[1] * share;
      const oz = pz - along[2] * share;
      const depth = ox * dx + oy * dy + oz * dz;
      const radius = (start.radius + (end.radius - start.radius) * share) * reach;

      if (Math.abs(depth) > radius * DEPTH) return;

      const side = Math.hypot(ox - dx * depth, oy - dy * depth, oz - dz * depth) / radius;

      if (side >= 1) return;

      const value = bandOf(stroke, side, [points[sample * 3], points[sample * 3 + 1], points[sample * 3 + 2]], start.radius);

      cover(sample, value * smooth(FACING[0], FACING[1], facing));
    });
  }

  #drops(here, index, stroke, flight, cover) {
    const count = Math.round(DROPS[0] + DROPS[1] * here.pressure);

    for (let drop = 0; drop < count; drop++) {
      const far = here.radius * REACH.splatter * Math.sqrt(random(stroke.seed, index, drop * 4));
      const angle = Math.PI * 2 * random(stroke.seed, index, drop * 4 + 1);
      const size = here.radius * (0.08 + 0.35 * random(stroke.seed, index, drop * 4 + 2) ** 2);
      const middle = [0, 1, 2].map(axis => here.point[axis] + flight.right[axis] * far * Math.cos(angle) + flight.up[axis] * far * Math.sin(angle));

      this.#spot(middle, size, here.radius * DEPTH, flight, cover);
    }
  }

  #spot(middle, size, deepest, flight, cover) {
    const { points, normals } = this.#layout;
    const [dx, dy, dz] = flight.toward;

    this.#visit(middle, middle, Math.max(size, deepest), sample => {
      const facing = -(normals[sample * 3] * dx + normals[sample * 3 + 1] * dy + normals[sample * 3 + 2] * dz);

      if (facing <= FACING[0]) return;

      const px = points[sample * 3] - middle[0];
      const py = points[sample * 3 + 1] - middle[1];
      const pz = points[sample * 3 + 2] - middle[2];
      const depth = px * dx + py * dy + pz * dz;

      if (Math.abs(depth) > deepest) return;

      const side = Math.hypot(px - dx * depth, py - dy * depth, pz - dz * depth) / size;

      if (side < 1) cover(sample, smooth(0, 0.2, 1 - side) * smooth(FACING[0], FACING[1], facing));
    });
  }

  #drip(here, index, stroke, flight, cover) {
    if (random(stroke.seed, index, 101) >= DRIPS) return;

    const { points, normals } = this.#layout;
    const [dx, dy, dz] = flight.toward;
    const far = here.radius * 0.7 * Math.sqrt(random(stroke.seed, index, 102));
    const angle = Math.PI * 2 * random(stroke.seed, index, 103);
    const run = here.radius * (1 + 4 * random(stroke.seed, index, 104)) * (0.5 + 0.5 * here.pressure);
    const width = here.radius * (0.06 + 0.06 * random(stroke.seed, index, 105));
    const top = [0, 1, 2].map(axis => here.point[axis] + flight.right[axis] * far * Math.cos(angle) + flight.up[axis] * far * Math.sin(angle));
    const bottom = top.map((value, axis) => value + flight.down[axis] * run);

    this.#visit(top, bottom, width, sample => {
      const facing = -(normals[sample * 3] * dx + normals[sample * 3 + 1] * dy + normals[sample * 3 + 2] * dz);

      if (facing <= 0) return;

      const px = points[sample * 3] - top[0];
      const py = points[sample * 3 + 1] - top[1];
      const pz = points[sample * 3 + 2] - top[2];
      const share = clamp((px * flight.down[0] + py * flight.down[1] + pz * flight.down[2]) / run);
      const off = Math.hypot(px - flight.down[0] * run * share, py - flight.down[1] * run * share, pz - flight.down[2] * run * share);
      const side = off / (width * (1 - 0.6 * share));

      if (side < 1) cover(sample, smooth(0, 0.3, 1 - side));
    });
  }

  #visit(start, end, margin, each) {
    const { low, cell, counts, firsts, members } = this.#layout;
    const from = [0, 1, 2].map(axis => cellOf(Math.min(start[axis], end[axis]) - margin, low[axis], cell, counts[axis]));
    const to = [0, 1, 2].map(axis => cellOf(Math.max(start[axis], end[axis]) + margin, low[axis], cell, counts[axis]));

    for (let x = from[0]; x <= to[0]; x++) {
      for (let y = from[1]; y <= to[1]; y++) {
        for (let z = from[2]; z <= to[2]; z++) {
          const at = (x * counts[1] + y) * counts[2] + z;

          for (let index = firsts[at]; index < firsts[at + 1]; index++) each(members[index]);
        }
      }
    }
  }

  #compose(touched, color) {
    const paint = this.#paint;
    const under = this.#under;
    const bytes = this.#bytes;
    const { dots } = this.#layout;

    for (const sample of touched) {
      const at = sample * 4;
      const amount = this.#cover[sample];
      const below = under[at + 3];
      const total = color ? amount + below * (1 - amount) : below * (1 - amount);

      for (let channel = 0; channel < 3; channel++) {
        const old = under[at + channel];

        paint[at + channel] = color && total > 0 ? (color[channel] * amount + old * below * (1 - amount)) / total : old;
      }

      paint[at + 3] = total;

      const dot = dots[sample] * 4;

      for (let channel = 0; channel < 4; channel++) bytes[dot + channel] = Math.round(Math.min(1, Math.max(0, paint[at + channel] * (channel < 3 ? total : 1))) * 255);
    }

    if (touched.length) {
      this.#dirty = true;
      this.version++;
    }
  }
}

export function coated(mesh, layers) {
  if (!layers.length || !Coat.fits(mesh)) return null;

  const keys = layers.map(keyOf);

  if (!kept.has(mesh)) kept.set(mesh, []);

  const known = kept.get(mesh);
  const same = known.find(entry => entry.keys.length === keys.length && isStart(entry.keys, keys));

  if (same) return same.coat;

  const start = known.filter(entry => entry.keys.length < keys.length && isStart(entry.keys, keys)).sort((a, b) => b.keys.length - a.keys.length)[0];
  const coat = start ? start.coat.copy() : new Coat(mesh);

  for (const { stroke, color, transform } of layers.slice(start?.keys.length ?? 0)) coat.spray(stroke, color, transform);

  known.unshift({ keys, coat });
  known.length = Math.min(known.length, KEPT);

  return coat;
}

function layoutOf(mesh) {
  if (layouts.has(mesh)) return layouts.get(mesh);

  const size = Math.min(mesh.atlas * FINER, Math.max(mesh.atlas, LARGEST));
  const { samples, dots } = samplesOf(mesh, size);
  const count = dots.length;
  const points = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);

  for (let sample = 0; sample < count; sample++) {
    points.set(samples.subarray(sample * 6, sample * 6 + 3), sample * 3);
    normals.set(samples.subarray(sample * 6 + 3, sample * 6 + 6), sample * 3);
  }

  const layout = { mesh, size, count, points, normals, dots: Int32Array.from(dots), gaps: gapsOf(size, dots), ...gridOf(mesh, points, count) };

  layouts.set(mesh, layout);

  return layout;
}

function gridOf(mesh, points, count) {
  const { low, high } = mesh.bounds;
  const widest = Math.max(...high.map((value, axis) => value - low[axis]), 1e-3);
  const cell = widest / CELLS;
  const counts = [0, 1, 2].map(axis => Math.max(1, Math.ceil((high[axis] - low[axis]) / cell) + 1));
  const cells = new Int32Array(count);
  const firsts = new Int32Array(counts[0] * counts[1] * counts[2] + 1);

  for (let sample = 0; sample < count; sample++) {
    const [x, y, z] = [0, 1, 2].map(axis => cellOf(points[sample * 3 + axis], low[axis], cell, counts[axis]));

    cells[sample] = (x * counts[1] + y) * counts[2] + z;
    firsts[cells[sample] + 1]++;
  }

  for (let at = 1; at < firsts.length; at++) firsts[at] += firsts[at - 1];

  const filled = firsts.slice(0, -1);
  const members = new Int32Array(count);

  for (let sample = 0; sample < count; sample++) members[filled[cells[sample]]++] = sample;

  return { low, cell, counts, firsts, members };
}

function cellOf(value, low, cell, count) {
  return Math.min(count - 1, Math.max(0, Math.floor((value - low) / cell)));
}

function flightOf(stroke, transform) {
  const toward = unit(transform.direction(stroke.direction));
  const right = unit(cross(toward, Math.abs(toward[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));

  return { toward, right, up: cross(toward, right), down: unit(transform.direction([0, 0, -1])), scale: transform.size };
}

function placedOf(stroke, transform, flight, index) {
  const [x, y, z, pressure] = stroke.points[index];
  const radius = stroke.size / 2 * flight.scale * (LEAST_WIDTH + (1 - LEAST_WIDTH) * pressure);

  return { point: transform.point([x, y, z]), radius, pressure };
}

function bandOf(stroke, side, point, radius) {
  if (stroke.brush === "soft") return (1 - side) ** (1 + 2 * (1 - stroke.hardness));

  if (stroke.brush === "mist") {
    const speck = radius / SPECK;
    const [x, y, z] = point.map(value => Math.floor(value / speck));

    return (1 - side) ** 1.5 * (0.25 + 0.75 * random(stroke.seed + x, y, z));
  }

  return smooth(0, Math.max(1 - stroke.hardness, 0.03), 1 - side);
}

function keyOf({ stroke, color, transform }) {
  const place = [...transform.axes.flat(), ...transform.origin].map(value => value.toFixed(4)).join(",");
  const { id, brush, size, flow, hardness, erase, seed, points } = stroke;

  return [id, brush, size, flow, hardness, erase, seed, points.length, color?.join(",") ?? "", place].join("|");
}

function isStart(start, keys) {
  return start.every((key, index) => key === keys[index]);
}

function random(a, b, c) {
  let hash = (Math.imul(a | 0, 0x8da6b343) ^ Math.imul(b | 0, 0xd8163841) ^ Math.imul(c | 0, 0xcb1ab31f)) >>> 0;

  hash = Math.imul(hash ^ hash >>> 16, 0x7feb352d) >>> 0;
  hash = Math.imul(hash ^ hash >>> 15, 0x846ca68b) >>> 0;

  return ((hash ^ hash >>> 16) >>> 0) / 4294967296;
}

function smooth(from, to, value) {
  const share = clamp((value - from) / (to - from));

  return share * share * (3 - 2 * share);
}

function clamp(value) {
  return Math.min(1, Math.max(0, value));
}
