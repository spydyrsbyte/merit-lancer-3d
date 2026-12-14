/*
  How much this machine draws: a step from ultra to lowest, and each switch on its
  own (see shape-core's draw/quality.js). Changing a switch makes the step custom.

  Test this machine bakes a small test shape, and picks the step from how fast that
  was. Which quality was chosen is the host's to remember.
*/

import { Quality, STEP_NAMES, SWITCHES } from "../../../shape-core/src/index.js";
import { button, el, heading, note, selectField } from "../panels/ui.js";
import { Floating } from "./floating.js";

const SWITCH_TEXT = {
  shine: ["Shine", "How metal and lacquer reflect. Sharp shows the sun in them; simple reflects only an even light."],
  shadows: ["Shadows", "Shadows the light casts, which move with the shape. Sharp is the crispest; soft is cheaper and blurred."],
  contact: ["Contact shadows", "Darkening where parts meet and in corners. Live adds what the screen shows on top, where the program can; points is the cheapest."],
  edges: ["Rounded edges", "How finely edges are rounded: in full, in fewer steps, or not at all."],
  paint: ["Wear and grime", "Live works out every chip and blotch for each dot; baked and small read them from a picture; off draws neither."],
  patterns: ["Patterns", "Bumped patterns catch the light; live draws them flat; flat shows only their first color."],
  glow: ["Glow", "Bloom lets glowing parts bleed light around them, where the program can; off keeps glows from lighting what is near."],
  resolution: ["Sharpness", "How many dots the shape is drawn with, as a share of the screen."]
};

const RESOLUTION_NAMES = { 1: "Full", 0.75: "Three quarters", 0.5: "Half" };

export class QualityWindow extends Floating {
  #workshop;
  #measured = "";

  constructor(parent, workshop) {
    super(parent, { title: "Quality", width: 340, className: "quality" });

    this.#workshop = workshop;
  }

  content() {
    const { quality } = this.#workshop;
    const steps = STEP_NAMES.map(name => [name, capital(name)]);
    const choices = quality.step === "custom" ? [...steps, ["custom", "Custom"]] : steps;

    return [
      heading("Quality"),
      note("How much this machine draws. A weaker machine draws less, so it stays smooth, and takes more from what a stronger one baked."),
      selectField("Step", quality.step, choices, step => this.#set(Quality.of(step))),
      ...Object.entries(SWITCHES).map(([name, values]) => this.#switch(quality, name, values)),
      el("div", { className: "buttons" },
        button("Test this machine", () => this.#test(), { title: "Bakes a small test shape, and picks the step from how fast that was" })),
      this.#measured ? note(this.#measured) : null
    ];
  }

  #switch(quality, name, values) {
    const [label, title] = SWITCH_TEXT[name];
    const choices = values.map(value => [String(value), name === "resolution" ? RESOLUTION_NAMES[value] : capital(value)]);
    const field = selectField(label, String(quality[name]), choices, value => this.#set(quality.with({ [name]: name === "resolution" ? Number(value) : value })));

    field.title = title;

    return field;
  }

  #set(quality) {
    this.#workshop.quality = quality;
  }

  #test() {
    const { card, milliseconds } = this.#workshop.testMachine();
    const where = card ? "on its graphics card" : "without its graphics card";

    this.#measured = `This machine baked the test in ${Math.round(milliseconds)} ms, ${where}: ${capital(this.#workshop.quality.step)}.`;
    this.refresh();
  }
}

function capital(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
