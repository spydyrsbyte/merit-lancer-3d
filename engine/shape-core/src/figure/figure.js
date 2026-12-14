/*
  A Figure is a shape standing somewhere, in a pose and in its colors. Many figures
  can be made of one shape, and they share its meshes.

  A pose is added to how it stands by itself. It can be placed somewhere, which shows
  with the next pose.

  Its spotlights are the glows of the pose, worked out for drawing: which surfaces
  light up, in what color, and the box they shine from.

  A glow is on a joint, on a placement by its id, or on a socket, which means what is
  attached there.

  How its pieces stand on each other is its rig.

  One glow can light up several places, such as both hands. Each is a spotlight,
  and there are never more than LIMIT.

  The coat of a piece is the spray paint on it (see paint/coat.js), from the strokes
  of the shape and of the shapes in it, in its colors: a stroke which names a
  material takes the first color of that material as this figure has it. Pieces
  whose mesh is not laid out in an atlas, such as built-in shapes and lumps, have
  none. Figures with the same strokes on the same mesh share a coat. Spray adds to
  the coat of one piece while a stroke is being made, with the points in the space
  of its mesh; that piece then has a coat of its own.

  Renew takes the meshes its shapes have now, such as baked ones which came in
  after it was made, and works out what depends on them again.
*/

import { Coat, coated } from "../paint/coat.js";
import { channels, isColor, isStandard, Material, standard } from "../paint/material.js";
import { Palette } from "../paint/palette.js";
import { Bounds } from "../space/bounds.js";
import { add, scale } from "../space/vector.js";
import { Pose } from "./pose.js";
import { Rig } from "./rig.js";

const LIMIT = 8;

export class Figure {
  #owners = new Map();
  #standards = new Map();
  #boxes = new Map();
  #coats = new Map();
  #own = new Set();
  #paint;

  constructor(shape, paint = {}, posed = true) {
    this.shape = shape;
    this.palette = new Palette();
    this.spotlights = [];
    this.repaints = 0;

    this.#paint = paint;
    this.#know(shape);
    this.#findStandards(shape);
    this.rig = new Rig(shape, posed);

    for (const piece of this.pieces) piece.row = this.palette.reserve(piece.mesh.slots.map(slot => piece.materialOf(slot)));

    this.take(new Pose());
  }

  get decals() {
    return this.rig.decals;
  }

  get sockets() {
    return this.rig.sockets;
  }

  get pieces() {
    return this.rig.pieces;
  }

  get bounds() {
    const points = this.pieces.flatMap(piece => piece.mesh.outline.map(point => piece.world.point(point)));

    return Bounds.around(points);
  }

  find(thing) {
    return this.rig.find(thing);
  }

  take(pose) {
    this.rig.bend(pose.bends);

    this.spotlights = [...pose.glows].flatMap(([target, glow]) => this.#shine(target, glow)).slice(0, LIMIT);
  }

  place(transform) {
    this.pieces[0].stance = transform;
  }

  land(height = 0, stands = () => true) {
    const lowest = Math.min(...this.pieces.filter(stands).map(piece => piece.lowest()));

    if (!Number.isFinite(lowest)) return;

    const rise = height - lowest;

    for (const piece of this.pieces) piece.shift(rise);
    for (const light of this.spotlights) light.middle = add(light.middle, [0, 0, rise]);
  }

  paint(materials) {
    this.#paint = materials;
    this.#boxes.clear();
    this.#coats.clear();
    this.#own.clear();
    this.repaints++;
  }

  renew() {
    for (const piece of this.pieces) piece.renew();

    this.#boxes.clear();
    this.#coats.clear();
    this.#own.clear();
    this.repaints++;
  }

  coatOf(piece) {
    if (!this.#coats.has(piece)) this.#coats.set(piece, this.#coat(piece));

    return this.#coats.get(piece);
  }

  spray(piece, stroke, from = 0) {
    if (!Coat.fits(piece.mesh)) return false;

    if (!this.#own.has(piece)) {
      this.#coats.set(piece, this.coatOf(piece)?.copy() ?? new Coat(piece.mesh));
      this.#own.add(piece);
    }

    this.#coats.get(piece).spray(stroke, this.#sprayColor(stroke, this.shape), undefined, from);

    return true;
  }

  material(name) {
    if (isStandard(name)) return standard(name, { ...this.#standards.get(name), ...this.#paint[name] });

    const [owner, own] = name.includes(":") ? name.split(":") : ["", name];
    const shape = this.#owners.get(owner) ?? this.shape;

    return new Material({ ...shape.materials[own], ...this.#paint[name] });
  }

  #coat(piece) {
    const marks = this.rig.spray.filter(mark => mark.piece === piece);
    const back = piece.fitting.inverse;

    return coated(piece.mesh, marks.map(({ stroke, holder, transform }) => ({ stroke, color: this.#sprayColor(stroke, holder), transform: back.times(transform) })));
  }

  #sprayColor(stroke, holder) {
    if (stroke.erase) return null;

    const own = isStandard(stroke.color) || holder === this.shape ? stroke.color : `${holder.id}:${stroke.color}`;
    const hex = stroke.isColor ? stroke.color : this.material(own).colors[0];

    return channels(hex).map(channel => channel / 255);
  }

  #know(shape) {
    for (const placement of shape.parts) {
      this.#owners.set(placement.shape.id, placement.shape);
      this.#know(placement.shape);
    }
  }

  #findStandards(top) {
    let level = [top];

    while (level.length) {
      for (const [name, json] of level.flatMap(shape => Object.entries(shape.materials))) {
        if (isStandard(name) && !this.#standards.has(name)) this.#standards.set(name, json);
      }

      level = level.flatMap(shape => shape.parts.map(placement => placement.shape));
    }
  }

  #shine(target, glow) {
    const color = this.#blend(glow.colors);
    const attached = this.pieces.filter(piece => piece.at === target).map(piece => piece.path.at(-1));
    const wanted = [target, ...attached];

    return this.pieces.flatMap((piece, index) => {
      const whole = piece.name === target || wanted.some(id => piece.path.includes(id));
      const runs = runsOf(piece.mesh.surfaces, surface => whole || wanted.some(id => surface.path.includes(id)));

      return runs.flatMap(run => this.#spotlight(piece, index, run, glow, color));
    });
  }

  #spotlight(piece, index, { first, last }, glow, color) {
    const box = this.#box(piece, index, first, last, glow.bright);

    if (box.empty) return [];

    const { world } = piece;
    const half = box.half.map((size, axis) => size * world.lengths[axis]);

    return [{
      piece: index, first, last, color,
      bright: glow.bright,
      strength: glow.strength,
      reach: glow.reach,
      middle: world.point(box.middle),
      turn: world.turn,
      half
    }];
  }

  #box(piece, index, first, last, bright) {
    const key = [index, first, last, bright].join();

    if (this.#boxes.has(key)) return this.#boxes.get(key);

    const { surfaces } = piece.mesh;
    const inside = owner => owner >= first && owner <= last;
    const shining = owner => this.material(piece.materialOf(surfaces[owner].material)).glows;

    const points = piece.mesh.points(owner => inside(owner) && (!bright || shining(owner)));
    const box = Bounds.around(points);

    this.#boxes.set(key, box);

    return box;
  }

  #blend(colors) {
    const parts = colors.map(({ color, share }) => {
      const hex = isColor(color) ? color : this.material(color).colors[0];

      return scale(channels(hex), share / 255);
    });

    return parts.reduce(add, [0, 0, 0]);
  }
}

function runsOf(surfaces, wanted) {
  const runs = [];

  surfaces.forEach((surface, index) => {
    if (!wanted(surface)) return;

    const run = runs.at(-1);

    if (run?.last === index - 1) run.last = index;
    else runs.push({ first: index, last: index });
  });

  return runs;
}
