/*
  The materials of the shape. The five standard ones are always there. Until they are
  changed they are the usual ones, and come from whatever the shape is put in.

  Below its colors and pattern, a material has its finish: how metal, rough,
  lacquered, clear and glowing it is. Its condition is how worn and grimy, and its
  edges how rounded. Presets set the finish or the condition in one go, and leave
  the rest, such as the colors, as they are. A preset is lit up while the material
  matches it.
*/

import { isStandard, LARGEST_EDGE, PATTERNS } from "../../../shape-core/src/index.js";
import { button, colorInput, el, field, heading, note, sliderField, textField } from "../panels/ui.js";
import { Floating } from "./floating.js";

const COLOR_COUNTS = { solid: 1, panels: 2, rivets: 2, brushed: 2, camo: 3, stripes: 2, hex: 2, grille: 2 };

const FINISHES = {
  "Matte paint": { metal: 0, rough: 0.8, lacquer: 0, clear: 0, glow: 0 },
  "Factory paint": { metal: 0, rough: 0.55, lacquer: 0.2, clear: 0, glow: 0 },
  "Gloss paint": { metal: 0, rough: 0.35, lacquer: 0.8, clear: 0, glow: 0 },
  "Bare metal": { metal: 1, rough: 0.4, lacquer: 0, clear: 0, glow: 0 },
  "Polished": { metal: 1, rough: 0.15, lacquer: 0, clear: 0, glow: 0 },
  "Chrome": { metal: 1, rough: 0.03, lacquer: 0, clear: 0, glow: 0 },
  "Rubber": { metal: 0, rough: 0.95, lacquer: 0, clear: 0, glow: 0 },
  "Glass": { metal: 0, rough: 0.05, lacquer: 0, clear: 0.85, glow: 0 },
  "Light": { metal: 0, rough: 0.3, lacquer: 0, clear: 0, glow: 1 }
};

const CONDITIONS = {
  "New": { wear: 0, grime: 0 },
  "Used": { wear: 0.25, grime: 0.2 },
  "Battered": { wear: 0.6, grime: 0.4 },
  "Filthy": { wear: 0.3, grime: 0.9 },
  "Wreck": { wear: 1, grime: 0.8 }
};

const FINISH_SLIDERS = [
  ["Metal", "metal", "Painted at 0, bare metal at 1. Metal reflects in its own color."],
  ["Roughness", "rough", "Smooth and mirror-like at 0, dull at 1."],
  ["Lacquer", "lacquer", "A clear, glossy coat over the paint."],
  ["Clear", "clear", "How much can be seen through it, like glass."],
  ["Glow", "glow", "How much it shines by itself, like a light."]
];

const CONDITION_SLIDERS = [
  ["Wear", "wear", "Paint chipped off where it sticks out, showing bare steel. The program needs to have baked the shape to show it."],
  ["Grime", "grime", "Dirt in creases and corners, then everywhere. The program needs to have baked the shape to show it."]
];

export class Materials extends Floating {
  #workshop;
  #name = "primary";

  constructor(parent, workshop) {
    super(parent, { title: "Materials", width: 320, className: "materials" });

    this.#workshop = workshop;
  }

  choose(name) {
    this.#name = name;
    this.open();
  }

  content() {
    const { draft } = this.#workshop;

    if (!draft) return [];

    const all = this.#workshop.paints.materials;

    if (!all.some(([name]) => name === this.#name)) this.#name = "primary";

    const material = all.find(([name]) => name === this.#name)[1];
    const isFixed = isStandard(this.#name);
    const isOwn = Object.hasOwn(draft.json.materials, this.#name);

    return [
      heading("Materials", el("span", { className: "count", textContent: String(all.length) })),
      el("div", { className: "swatches", data: { scroll: "swatches" } }, ...all.map(one => this.#swatch(one))),
      el("div", { className: "buttons" },
        button("New", () => this.#add(material), { symbol: "plus", title: "Add a copy of this material" }),
        isFixed
          ? button("As usual", () => this.#remove(), { symbol: "reset", disabled: !isOwn, title: "Takes it from whatever this shape is put in" })
          : button("Delete", () => this.#remove(), { symbol: "trash", title: "Shapes which have it become Primary" })),
      el("div", { className: "buttons apply" }, ...this.#applyButtons()),
      textField("Name", material.name, { key: "material name", done: name => this.#set({ name: name || material.name }) }),
      field("Pattern", el("div", { className: "patterns" }, ...PATTERNS.map(pattern => this.#pattern(material, pattern)))),
      el("div", { className: "colors" }, ...this.#colors(material)),
      ...material.pattern === "solid" ? [] : this.#patternFields(material),
      heading("Finish"),
      this.#presets(FINISHES, material),
      ...FINISH_SLIDERS.map(([label, name, title]) => this.#slider(label, name, material, title)),
      heading("Condition"),
      this.#presets(CONDITIONS, material),
      ...CONDITION_SLIDERS.map(([label, name, title]) => this.#slider(label, name, material, title)),
      heading("Edges"),
      sliderField("Rounding", material.edge, {
        low: 0, high: 5, step: 0.1, title: `How rounded the edges of built-in shapes are, in units, up to ${LARGEST_EDGE}. A placement can round its own differently.`,
        set: edge => this.#live({ edge: Math.min(LARGEST_EDGE, Math.max(0, edge)) }), done: () => this.#workshop.done()
      }),
      isFixed && !isOwn ? note("This is the usual one. Changing it makes it belong to this shape.") : null
    ];
  }

  #presets(presets, material) {
    const buttons = Object.entries(presets).map(([label, values]) => {
      const isCurrent = Object.entries(values).every(([name, value]) => Math.abs(material[name] - value) < 0.001);

      return button(label, () => this.#set(values), { className: isCurrent ? "on" : "" });
    });

    return el("div", { className: "buttons presets" }, ...buttons);
  }

  #slider(label, name, material, title) {
    return sliderField(label, material[name], {
      low: 0, high: 1, step: 0.01, title,
      set: value => this.#live({ [name]: Math.min(1, Math.max(0, value)) }), done: () => this.#workshop.done()
    });
  }

  #swatch([name, material]) {
    const isCurrent = name === this.#name;

    return el("button", {
      type: "button", className: `swatch${isCurrent ? " current" : ""}`,
      on: { click: () => this.choose(name) }
    }, el("img", { src: this.#workshop.swatches.of(material), alt: "" }), el("span", { textContent: material.name, title: material.name }));
  }

  #applyButtons() {
    const { selection } = this.#workshop;
    const isEmpty = !selection.first;

    return [
      button("Apply", () => this.#workshop.paints.apply(this.#name, false), { disabled: isEmpty, title: "Give what is selected this material" }),
      button("Apply to all attached", () => this.#workshop.paints.apply(this.#name, true), { disabled: isEmpty, title: "And everything attached to it" })
    ];
  }

  #pattern(material, pattern) {
    const isCurrent = material.pattern === pattern;

    return el("button", {
      type: "button", className: `swatch${isCurrent ? " current" : ""}`,
      on: { click: () => this.#set({ pattern }) }
    }, el("img", { src: this.#workshop.swatches.of({ ...material, pattern }), alt: "" }), el("span", { textContent: pattern }));
  }

  #colors(material) {
    const count = COLOR_COUNTS[material.pattern] ?? 3;

    return material.colors.slice(0, count).map((color, index) => field(`Color ${index + 1}`, colorInput(color, {
      key: `color ${index}`,
      set: value => this.#live({ colors: this.#now.colors.map((old, i) => i === index ? value : old) }),
      done: () => this.#workshop.done()
    })));
  }

  #patternFields(material) {
    return [
      sliderField("Size", material.size, { low: 2, high: 80, set: size => this.#live({ size }), done: () => this.#workshop.done() }),
      sliderField("Bump", material.bump, { low: 0, high: 1, step: 0.05, set: bump => this.#live({ bump }), done: () => this.#workshop.done() })
    ];
  }

  get #now() {
    return this.#workshop.paints.materials.find(([name]) => name === this.#name)[1];
  }

  #live(values) {
    this.#workshop.paints.live(this.#name, { ...plain(this.#now), ...values });
  }

  #set(values) {
    this.#live(values);
    this.#workshop.done();
  }

  #add(material) {
    this.#name = this.#workshop.paints.add(plain(material));
    this.refresh();
  }

  #remove() {
    const name = this.#name;

    if (!isStandard(name)) this.#name = "primary";

    this.#workshop.paints.remove(name);
  }
}

function plain(material) {
  return JSON.parse(JSON.stringify(material));
}
