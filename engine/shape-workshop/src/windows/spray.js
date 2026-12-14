/*
  Spray paint: while this window is open, a drag over the shape sprays it (see
  view/sprayer.js). Here is the brush, and the strokes the shape has, newest
  first, each of which can be removed.

  The color is a material of the shape, so the paint changes with the colors of
  whoever carries it, or a color of its own.
*/

import { BRUSHES, isColor } from "../../../shape-core/src/index.js";
import { button, checkField, colorInput, el, heading, iconButton, note, selectField, sliderField } from "../panels/ui.js";
import { Floating } from "./floating.js";

const BRUSH_TEXT = {
  round: ["Round", "A band with an edge as sharp as the hardness"],
  soft: ["Soft", "A wider band which fades from its middle"],
  mist: ["Mist", "A grainy haze, thick in the middle"],
  splatter: ["Splatter", "Drops of all sizes thrown around the path"],
  streak: ["Streak", "A band with paint running down from it in drips"]
};

const OWN = "own";
const SHOWN = 200;

export class SprayWindow extends Floating {
  #workshop;
  #own = "#d03030";

  constructor(parent, workshop) {
    super(parent, { title: "Spray paint", width: 320, className: "spray" });

    this.#workshop = workshop;
  }

  open() {
    this.#workshop.spraying(true);
    super.open();
  }

  close() {
    super.close();
    this.#workshop.spraying(false);
  }

  content() {
    const { draft, sprayer } = this.#workshop;

    if (!draft) return [];

    const { brush } = sprayer;
    const strokes = draft.json.spray ?? [];

    return [
      heading("Spray paint"),
      note("Drag over the shape to spray it. A drag which misses the shape turns the view. Each drag is one step of undo."),
      sprayer.problem ? note(sprayer.problem, "hint warning") : null,
      el("div", { className: "buttons" },
        button(sprayer.isOn ? "Spraying" : "Spray", () => this.#workshop.spraying(!sprayer.isOn), { className: sprayer.isOn ? "on" : "", title: "Escape stops" })),
      selectField("Brush", brush.brush, BRUSHES.map(name => [name, BRUSH_TEXT[name][0]]), value => this.#set({ brush: value })),
      note(BRUSH_TEXT[brush.brush][1]),
      ...this.#color(brush),
      checkField("Erase", brush.erase, erase => this.#set({ erase }), "Takes paint off, back to the material under it"),
      sliderField("Size", brush.size, { low: 0.2, high: 30, step: 0.1, title: "How wide the spray is, in units", set: size => this.#set({ size: Math.max(0.01, size) }, false) }),
      sliderField("Flow", brush.flow, { low: 0.05, high: 1, step: 0.05, title: "How much paint each stroke lays down", set: flow => this.#set({ flow: Math.min(1, Math.max(0, flow)) }, false) }),
      sliderField("Hardness", brush.hardness, { low: 0, high: 1, step: 0.05, title: "How sharp the edge of the spray is", set: hardness => this.#set({ hardness: Math.min(1, Math.max(0, hardness)) }, false) }),
      heading("Strokes", el("span", { className: "count", textContent: String(strokes.length) })),
      strokes.length ? el("div", { className: "strokes", data: { scroll: "strokes" } }, ...strokes.slice(-SHOWN).reverse().map(stroke => this.#row(stroke))) : note("Nothing is sprayed yet."),
      strokes.length > SHOWN ? note(`The newest ${SHOWN} are listed.`) : null,
      el("div", { className: "buttons" },
        button("Remove all", () => this.#workshop.removeStrokes(strokes.map(stroke => stroke.id)), { symbol: "trash", disabled: !strokes.length }))
    ];
  }

  #color(brush) {
    const names = this.#workshop.paints.materials.map(([name, material]) => [name, material.name]);
    const chosen = isColor(brush.color) ? OWN : brush.color;
    const choices = [...names, [OWN, "A color of its own"]];

    if (isColor(brush.color)) this.#own = brush.color;

    return [
      selectField("Color", chosen, choices, value => this.#set({ color: value === OWN ? this.#own : value })),
      isColor(brush.color) ? el("label", { className: "field" }, el("span", { textContent: "Own color" }), colorInput(brush.color, { key: "spray color", set: color => this.#set({ color }, false), done: () => this.refresh() })) : null
    ];
  }

  #row(stroke) {
    const color = isColor(stroke.color) ? stroke.color : this.#workshop.view.figure?.material(stroke.color).colors[0] ?? "#808080";
    const what = `${BRUSH_TEXT[stroke.brush ?? "round"]?.[0] ?? stroke.brush}${stroke.erase ? ", erasing" : ""}`;
    const where = stroke.on ? this.#workshop.draft.get(stroke.on.split("/")[0])?.value.name || stroke.on : "the body";

    return el("div", { className: "stroke" },
      el("span", { className: "dot", attributes: { style: `background: ${stroke.erase ? "transparent" : color}` } }),
      el("span", { className: "what", textContent: `${what}, on ${where}`, title: `${stroke.points?.length ?? 0} points` }),
      iconButton("trash", "Remove this stroke", () => this.#workshop.removeStrokes([stroke.id])));
  }

  #set(changes, again = true) {
    Object.assign(this.#workshop.sprayer.brush, changes);

    if (again) this.refresh();
  }
}
