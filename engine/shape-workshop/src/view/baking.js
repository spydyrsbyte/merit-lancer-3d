/*
  Baking gives the shapes being shown what the bake works out (see shape-core's
  bake/baker.js): the shadows where parts meet, and the edges and creases wear and
  grime follow. It waits until nothing has changed for a moment, so dragging is
  never slowed, then bakes in the background, one mesh after the other.

  A mesh which changed again while it was being baked is not given the old bake;
  it waits for the next pause, and what was baked before the change is still
  shown. Built-in shapes and lumps are not baked. When something was baked, it
  says so, and whoever shows the figures shows them anew.
*/

import { BackgroundBaker, seeThrough } from "../../../shape-core/src/index.js";

const PAUSE = 500;

export class Baking {
  #baker = new BackgroundBaker();
  #baked;
  #timer = null;
  #round = 0;
  #closed = false;

  constructor(baked) {
    this.#baked = baked;
  }

  wait(figures) {
    clearTimeout(this.#timer);

    const round = ++this.#round;

    this.#timer = setTimeout(() => this.#bake(figures, round), PAUSE);
  }

  close() {
    clearTimeout(this.#timer);
    this.#closed = true;
    this.#baker.close();
  }

  async #bake(figures, round) {
    const shapes = new Set(figures.flatMap(figure => figure?.pieces ?? []).filter(isBakeable).map(piece => piece.shape));

    let isAny = false;

    for (const shape of shapes) {
      if (round !== this.#round || this.#closed) break;

      const mesh = shape.mesh;
      const baked = await this.#baker.bake(mesh, { open: seeThrough(shape) }).catch(() => null);

      if (baked && shape.mesh === mesh && shape.accept(baked)) isAny = true;
    }

    if (isAny && !this.#closed) this.#baked();
  }
}

function isBakeable(piece) {
  const { shape, mesh } = piece;

  return !shape.builtin && mesh === shape.mesh && !mesh.isBaked && mesh.indices.length > 0;
}
