/*
  A Placement is one use of a shape inside of another: which shape, where, which
  way around and how large. The same shape can be placed any number of times.

  With "at" it is attached to a socket, and its position and rotation start there.
  Without, they start in the middle of the shape it is in. See skeleton.js.

  The size is how many times as large it is, in each direction. A built-in shape is
  1 unit, so for those it is the size in units. A shape with limbs cannot be stretched
  one way, since its bent limbs would come out slanted. It gets the largest of its
  three sizes all around.

  Its name is for people. Its keywords are added to those of the shape.

  Paint swaps materials of the placed shape for ones of the shape it is in. A
  material with the same name in the containing shape inherits that whole material.
  Otherwise a material which the placed shape brought itself becomes "id:name",
  keeping its definition until an outer containing shape supplies that name.

  Grain is how its pattern lies: turned by an angle, zoomed, and mirrored.

  Edge is how rounded the edges of what it places are, in units, instead of what
  their materials say. Null leaves it to the materials. Only built-in shapes are
  rounded here, at the size they are placed; a shape someone built is rounded when
  it is baked (see solid/rounding.js). The material is the one the shape it is in
  gives it, as the shape itself says; what a figure paints over it later does not
  change its edges, as those are part of the mesh.

  The lump is the placed shape as a mesh of its own, at its full size. A box on a joint
  needs one, since its pattern would be stretched if a box of 1 x 1 x 1 were drawn
  larger instead, and so does anything with a grain.
*/

import { uuid } from "../file/uuid.js";
import { number, path, record, text, vector, words } from "../input/clean.js";
import { MeshBuilder } from "../mesh/builder.js";
import { Mesh } from "../mesh/mesh.js";
import { isStandard, LARGEST_EDGE, Material, standard } from "../paint/material.js";
import { rounded, STEPS } from "../solid/rounding.js";
import { BUILTINS, PLACEHOLDER } from "../solid/builtin.js";
import { Transform } from "../space/transform.js";
import { Turn } from "../space/turn.js";

const CENTER = [0, 0, 0];
const SAME = [1, 1, 1];
const SMALLEST = 0.01;

export class Placement {
  #container;

  constructor(json, container = null) {
    this.#container = container;

    const grain = record(json.grain);

    this.id = text(json.id, "") || uuid();
    this.use = text(json.use, "box");
    this.revision = number(json.revision, 0);
    this.name = text(json.name, "");
    this.keywords = words(json.keywords);

    this.at = path(json.at);
    this.plug = text(json.plug, "");
    this.position = vector(json.position, CENTER);
    this.rotation = vector(json.rotation, CENTER);
    this.size = vector(json.size, SAME, SMALLEST);
    this.flip = json.flip === true;
    this.pose = text(json.pose, "");

    this.cut = json.cut === true;
    this.hidden = json.hidden === true;

    this.paint = { ...record(json.paint) };
    this.grain = { angle: number(grain.angle, 0), zoom: number(grain.zoom, 1, 0.01), mirror: grain.mirror === true };
    this.edge = number(json.edge, null, 0, LARGEST_EDGE);

    this.shape = BUILTINS.get(this.use) ?? PLACEHOLDER;
  }

  get key() {
    return this.revision ? `${this.use}@${this.revision}` : this.use;
  }

  get stretched() {
    const [x, y, z] = this.size;

    if (x === y && y === z) return false;

    return this.shape.limbs.length > 0;
  }

  get lumped() {
    const { angle, zoom, mirror } = this.grain;

    return this.shape.elastic || angle !== 0 || zoom !== 1 || mirror;
  }

  get stance() {
    return Transform.at(this.position, Turn.degrees(this.rotation));
  }

  sizing(flip) {
    const even = Math.max(...this.size);
    const [x, y, z] = this.stretched ? [even, even, even] : this.size;

    return Transform.sized([flip ? -x : x, y, z]);
  }

  get rounding() {
    if (!this.shape.builtin) return 0;
    if (this.edge !== null) return this.edge;

    const name = this.materialOf("primary");
    const json = this.#container?.materials?.[name];

    return (isStandard(name) ? standard(name, json) : new Material(json)).edge;
  }

  get isRounded() {
    return this.rounding > 0 && this.#steps > 0;
  }

  solids(transform) {
    const solids = this.shape.solids?.map(solid => solid.moved(transform, this.adopt(solid.surface, transform))) ?? null;

    return solids && this.#round(solids);
  }

  lump(transform) {
    if (this.isRounded) {
      const placed = this.shape.solids.map(solid => solid.moved(transform, solid.surface.placed(transform, this.#pattern(solid.surface, transform))));

      return Mesh.fromSolids(this.#round(placed));
    }

    const builder = new MeshBuilder();

    builder.addMesh(this.shape.mesh, transform, surface => surface.placed(transform, this.#pattern(surface, transform)));

    return new Mesh(builder.finish());
  }

  materialOf(slot) {
    const { shape } = this;

    if (Object.hasOwn(this.paint, slot)) return this.paint[slot];

    const name = slot.slice(slot.lastIndexOf(":") + 1);

    if (Object.hasOwn(this.#container?.materials ?? {}, name)) return name;
    if (isStandard(slot) || !Object.hasOwn(shape.materials, slot)) return slot;

    return `${shape.id}:${slot}`;
  }

  adopt(surface, transform) {
    const material = this.materialOf(surface.material);
    const path = [this.id, ...surface.path];

    return surface.placed(transform, { material, path, ...this.#pattern(surface, transform) });
  }

  toJSON() {
    const { id, use, name, position, rotation, size, paint, grain } = this;
    const json = { id, use, name, position, rotation, size };

    if (this.keywords.length) json.keywords = this.keywords;
    if (this.revision) json.revision = this.revision;
    if (this.at) json.at = this.at;
    if (this.plug) json.plug = this.plug;
    if (this.pose) json.pose = this.pose;
    if (this.flip) json.flip = true;
    if (this.cut) json.cut = true;
    if (this.hidden) json.hidden = true;
    if (Object.keys(paint).length) json.paint = paint;
    if (grain.angle || grain.mirror || grain.zoom !== 1) json.grain = grain;
    if (this.edge !== null) json.edge = this.edge;

    return json;
  }

  get #steps() {
    return STEPS[this.#container?.edges] ?? 0;
  }

  #round(solids) {
    if (!this.isRounded) return solids;

    return solids.map(solid => rounded(solid, this.rounding, this.#steps));
  }

  #pattern(surface, transform) {
    const { angle, zoom, mirror } = this.grain;
    const growth = this.shape.elastic ? 1 : transform.size;

    return { angle: surface.angle + angle, zoom: surface.zoom * zoom * growth, mirror };
  }
}
