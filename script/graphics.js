/*
  Graphics: how much this player's machine draws (see draw/quality.js of shape-core),
  and the baking which shows contact shadows, wear, grime and spray paint.

  The quality belongs to the player, as it is their machine which draws. The first
  time the module runs, it bakes a small test shape and picks the step from how fast
  that was. Then it is what the player chooses: a step in the settings, where auto
  measures again, or each switch on its own in the Quality window of the Workshop,
  which makes it custom. It is kept in the client setting graphics.

  Rounded edges stay full for mechs on the canvas, whatever the quality says: the
  meshes kept on items are made with them, and fewer would make this machine cut
  every mech anew. The Workshop rounds as the quality says.

  A mech is drawn at once and baked behind that, in a worker where the browser
  allows (see bake/background.js of shape-core), one shape at a time. What was
  baked is kept in the browser, so each machine bakes a mech once. The meshes kept
  on items are never baked, as that would make them several times larger.
*/

import { BackgroundBaker, Baker, Quality, STEP_NAMES } from "../engine/shape-core/src/index.js";
import { ID } from "./module.js";

export const AUTO = "auto";
export const CUSTOM = "custom";
export const STEP_CHOICES = [AUTO, ...STEP_NAMES, CUSTOM];

class Graphics {
  #quality = null;
  #baker = null;
  #queue = Promise.resolve();
  #asked = new WeakSet();

  get quality() {
    this.#quality ??= this.#read();

    return this.#quality;
  }

  async start() {
    if (this.#isEmpty()) await this.measure();
  }

  async measure() {
    const measured = Baker.measure();

    await this.remember(Quality.measured(measured));

    return measured;
  }

  async remember(quality) {
    const json = quality.toJSON();

    if (JSON.stringify(json) === JSON.stringify(game.settings.get(ID, "graphics"))) return;

    await game.settings.set(ID, "graphics", json);
  }

  async chooseStep(step) {
    if (step === AUTO) return this.measure();
    if (STEP_NAMES.includes(step)) return this.remember(Quality.of(step));
  }

  changed() {
    this.#quality = null;
  }

  bake(library, shape) {
    if (this.#asked.has(shape)) return Promise.resolve(false);

    this.#asked.add(shape);

    const baked = this.#queue.then(() => library.bake(shape, this.#worker())).then(() => true, error => {
      console.warn(`${ID} | baking ${shape.name}:`, error);

      return false;
    });

    this.#queue = baked;

    return baked;
  }

  #worker() {
    this.#baker ??= new BackgroundBaker();

    return this.#baker;
  }

  #read() {
    return this.#isEmpty() ? new Quality() : new Quality(game.settings.get(ID, "graphics"));
  }

  #isEmpty() {
    return !Object.keys(game.settings.get(ID, "graphics") ?? {}).length;
  }
}

export const graphics = new Graphics();
