/*
  The Baker works out once, for a finished mesh, what is too slow to work out each
  time it is drawn, and keeps it in the mesh (see mesh/mesh.js):
    light   how much light reaches each corner
    maps    a picture, four bytes for each dot of the atlas:
              red     how much light reaches it from far: the shadow one part
                      casts on another
              green   how near it is to an edge which sticks out, where wear
                      rubs through first (see edges.js)
              blue    how much light reaches it from near: dark in corners and
                      creases, where grime gathers
              alpha   its grain, the unevenness wear and grime follow (see
                      grain.js)

  A mesh which has no atlas yet is laid out first (see mesh/atlas.js).

  The light is worked out on the graphics card where the browser allows it (see
  card.js), and on the processor where it does not (see rays.js). The processor
  sends fewer rays, so its answer is a little grainier, but close enough. Card can
  be true, false or auto; rays is how many ways the light is looked for in.

  The reaches grow with the mesh: far is a quarter of its size, near a twenty
  fifth, and edges wear a unit in from where they stick out, but never more than a
  twentieth of the mesh.

  Open says which surfaces let light through, such as glass: they get light, but
  cast no shadow.

  Each dot of the atlas whose middle is on a triangle is a sample, as is each
  corner, and the gaps around each chart are filled (see samples.js).

  Measure bakes a fixed test mesh and says how long it took, and whether on the
  graphics card. It is how a machine is ranked (see draw/quality.js).
*/

import { Mesh } from "../mesh/mesh.js";
import { Card } from "./card.js";
import { Edges } from "./edges.js";
import { grainAt } from "./grain.js";
import { Rays } from "./rays.js";
import { fill, gapsOf, samplesOf } from "./samples.js";

const CARD_RAYS = 128;
const PROCESSOR_RAYS = 32;
const FAR = 1 / 4;
const NEAR = 1 / 25;
const WEAR = 1;
const MOST_WEAR = 1 / 20;

export class Baker {
  #card;
  #wanted;
  #rays;
  #layout;

  constructor({ card = "auto", rays = null, dot = 1, largest = 512 } = {}) {
    this.#wanted = card;
    this.#rays = rays;
    this.#layout = { dot, largest };
  }

  get usesCard() {
    return Boolean(this.#open());
  }

  bake(mesh, { open = () => false } = {}) {
    const laid = mesh.spots ? mesh : mesh.laidOut(this.#layout);
    const blocking = blockingOf(laid, open);
    const size = laid.atlas;
    const { samples, dots } = samplesOf(laid);
    const reach = reachOf(laid);
    const card = this.#open();
    const rays = this.#rays ?? (card ? CARD_RAYS : PROCESSOR_RAYS);
    const lit = card ? card.lightOf(laid, blocking, samples, { ...reach, rays }) : new Rays(laid, blocking).lightOf(samples, { ...reach, rays });
    const near = new Edges(laid, reach.edge).nearness(samples);
    const maps = new Uint8Array(size * size * 4);

    dots.forEach((dot, sample) => {
      const point = [samples[sample * 6], samples[sample * 6 + 1], samples[sample * 6 + 2]];

      maps.set([byte(lit[sample * 2]), byte(near[sample]), byte(lit[sample * 2 + 1]), byte(grainAt(point))], dot * 4);
    });

    fill(maps, gapsOf(size, dots));

    const corners = dots.length;
    const light = Uint8Array.from({ length: laid.corners }, (_, corner) => byte(lit[(corners + corner) * 2]));
    const baked = { card: Boolean(card), rays, ...reach };

    return new Mesh({ ...laid, light, maps, baked });
  }

  close() {
    this.#card?.close();
    this.#card = null;
  }

  static measure() {
    const baker = new Baker();
    const mesh = testMesh();
    const start = performance.now();

    baker.bake(mesh);

    const milliseconds = performance.now() - start;
    const card = baker.usesCard;

    baker.close();

    return { card, milliseconds };
  }

  #open() {
    if (this.#wanted === false) return null;
    if (this.#card === undefined) this.#card = Card.open();
    if (!this.#card && this.#wanted === true) throw new Error("This browser cannot bake on the graphics card");

    return this.#card;
  }
}

function blockingOf(mesh, open) {
  const kept = [];

  for (let index = 0; index < mesh.indices.length; index += 3) {
    if (!open(mesh.owners[mesh.indices[index]])) kept.push(mesh.indices[index], mesh.indices[index + 1], mesh.indices[index + 2]);
  }

  return new Uint32Array(kept);
}

function reachOf(mesh) {
  const { low, high } = mesh.bounds;
  const size = Math.hypot(...high.map((value, axis) => value - low[axis])) || 1;

  return { far: size * FAR, near: size * NEAR, edge: Math.min(WEAR, size * MOST_WEAR) };
}

function byte(value) {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

function testMesh() {
  const positions = [];
  const normals = [];
  const indices = [];
  const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];

  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      const middle = [x * 3, y * 3, (x + y) % 3];

      for (const [axis, sign] of faces) {
        const start = positions.length / 3;
        const one = (axis + 1) % 3;
        const two = (axis + 2) % 3;

        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const point = [...middle];
          const normal = [0, 0, 0];

          point[axis] += sign;
          point[one] += u * sign;
          point[two] += v;
          normal[axis] = sign;
          positions.push(...point);
          normals.push(...normal);
        }

        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      }
    }
  }

  return new Mesh({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    owners: new Uint16Array(positions.length / 3),
    indices: new Uint32Array(indices),
    surfaces: []
  });
}
