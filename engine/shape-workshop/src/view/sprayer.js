/*
  The Sprayer sprays paint onto the shape being built, while it is on (see
  shape-core's paint/stroke.js). Its brush is how it sprays: the kind of brush, the
  color or the name of a material, the size in units, the flow, the hardness, and
  whether it erases.

  A drag over the shape sprays along it, toward where the view looks. The points
  land where the pointer meets the shape, in the space of the piece they land on,
  and only once they are a share of the size apart, so a slow drag does not pile
  them up. A pen gives its pressure; a mouse sprays at full. Where the drag goes onto
  another piece, or off the shape, the stroke ends, and a new one begins where it
  lands again, as each stroke is on one piece. A click sprays one dab.

  The paint shows as it is sprayed, once the shape is baked. A built-in shape on
  a joint, such as a bare box, cannot hold paint; problem says why the last piece
  sprayed showed none, as one of the texts BUILTIN and UNBAKED, which a host may
  say in its own words. All strokes of one drag
  are given to done at its end, as one change. Around the pointer, a ring shows how
  wide the spray is.
*/

import { distance, MOST_POINTS, Stroke, unit, uuid } from "../../../shape-core/src/index.js";

const SPACING = 0.15;
const SEEDS = 2 ** 31;
export const BUILTIN = "A built-in shape on a joint cannot hold paint. Make a shape of it first.";
export const UNBAKED = "The paint shows once the shape is baked, a moment after the last change.";

export class Sprayer {
  #view;
  #done;
  #changed;
  #pointer = null;

  constructor(view, { done, changed }) {
    this.#view = view;
    this.#done = done;
    this.#changed = changed;
    this.isOn = false;
    this.brush = { brush: "round", color: "primary", size: 2, flow: 1, hardness: 0.5, erase: false };
    this.problem = "";
  }

  grab(at, event) {
    const hit = this.#view.pick(at);

    if (!hit) return null;

    const drag = { strokes: [], current: null };

    this.problem = "";

    this.#land(drag, hit, event);

    return {
      move: (now, event) => {
        this.#pointer = now;

        const found = this.#view.pick(now);

        if (found) this.#land(drag, found, event);
        else drag.current = null;
      },
      end: () => {
        if (drag.strokes.length) this.#done(drag.strokes.map(({ stroke }) => stroke.toJSON()));
      }
    };
  }

  baked() {
    if (this.problem === UNBAKED) this.problem = "";
  }

  hover(at) {
    this.#pointer = at;
  }

  leave() {
    this.#pointer = null;
  }

  draw(context) {
    if (!this.isOn || !this.#pointer) return;

    const [x, y] = this.#pointer;
    const ratio = this.#view.ratio;

    context.save();
    context.lineWidth = ratio;
    context.strokeStyle = this.brush.erase ? "rgba(255, 120, 120, 0.9)" : "rgba(255, 255, 255, 0.9)";
    context.setLineDash([4 * ratio, 3 * ratio]);
    context.beginPath();
    context.arc(x, y, Math.max(this.brush.size / 2 * this.#view.unit, 2 * ratio), 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  #land(drag, hit, event) {
    const { piece } = hit;
    const back = piece.world.inverse;
    const point = [...back.point(hit.point), pressureOf(event)];
    const current = drag.current;

    if (current?.piece === piece && current.stroke.points.length < MOST_POINTS) {
      const { stroke } = current;

      if (distance(stroke.points.at(-1), point) < stroke.size * SPACING) return;

      stroke.points.push(point);
      this.#show(piece, stroke, stroke.points.length - 1);

      return;
    }

    const stroke = new Stroke({
      ...this.brush,
      id: uuid(),
      on: piece.path.join("/"),
      size: this.brush.size / piece.world.size,
      seed: Math.floor(Math.random() * SEEDS),
      direction: unit(back.direction(this.#view.toward)),
      points: [point]
    });

    drag.current = { piece, stroke };
    drag.strokes.push(drag.current);
    this.#show(piece, stroke, 0);
  }

  #show(piece, stroke, from) {
    const isShown = this.#view.figure.spray(piece, stroke, from);

    if (!isShown) this.problem = piece.shape.builtin || piece.chain.at(-1)?.lumped ? BUILTIN : UNBAKED;

    this.#changed();
  }
}

function pressureOf(event) {
  return event?.pointerType === "pen" && event.pressure > 0 ? event.pressure : 1;
}
