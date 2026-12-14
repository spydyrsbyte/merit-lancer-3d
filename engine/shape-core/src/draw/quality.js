/*
  Quality is how much of a shape a machine draws live, and how much it takes from
  the bake. A powerful machine draws everything as it was meant; a weak one draws
  what a stronger machine baked for it, so it still looks close.

  Each switch has its choices from most to least:
    shine       sharp, live, baked, simple: metal and lacquer against their
                surroundings, live or from a baked environment
    shadows     sharp, live, soft, off: shadows which move with the figures
    contact     live, baked, points: shadows in corners and seams, baked and then
                also worked out on the screen, baked only, or baked per point
                instead of per texture dot
    edges       full, fewer, none: rounded edges, in every step or in fewer
    paint       live, baked, small, off: wear and grime, drawn live or from a
                baked texture, or a smaller one. Spray paint is drawn in every
                step, as it is part of how a shape looks
    patterns    bumped, live, flat: patterns with their bump, without, or as their
                first color only
    glow        bloom, glow, off: glowing surfaces, with light bleeding around them
    resolution  1, 0.75, 0.5: how many dots are drawn, as a share of the screen

  Steps are the usual sets of switches, from ultra to lowest. Any switch can be set
  on its own afterwards; its step is then custom.

  Measured picks a step from how fast a machine baked the test mesh (see
  bake/baker.js): a machine which cannot bake on its graphics card gets low, one
  which can gets more the faster it was. The times are first guesses, to be set
  again once enough machines have been measured.
*/

import { record } from "../input/clean.js";

export const SWITCHES = {
  shine: ["sharp", "live", "baked", "simple"],
  shadows: ["sharp", "live", "soft", "off"],
  contact: ["live", "baked", "points"],
  edges: ["full", "fewer", "none"],
  paint: ["live", "baked", "small", "off"],
  patterns: ["bumped", "live", "flat"],
  glow: ["bloom", "glow", "off"],
  resolution: [1, 0.75, 0.5]
};

export const STEPS = {
  ultra: { shine: "sharp", shadows: "sharp", contact: "live", edges: "full", paint: "live", patterns: "bumped", glow: "bloom", resolution: 1 },
  high: { shine: "live", shadows: "live", contact: "live", edges: "full", paint: "live", patterns: "bumped", glow: "bloom", resolution: 1 },
  medium: { shine: "baked", shadows: "soft", contact: "baked", edges: "full", paint: "baked", patterns: "live", glow: "glow", resolution: 1 },
  low: { shine: "baked", shadows: "off", contact: "baked", edges: "fewer", paint: "small", patterns: "flat", glow: "glow", resolution: 0.75 },
  lowest: { shine: "simple", shadows: "off", contact: "points", edges: "none", paint: "off", patterns: "flat", glow: "off", resolution: 0.5 }
};

export const STEP_NAMES = Object.keys(STEPS);

const FASTER = [["ultra", 250], ["high", 600], ["medium", Infinity]];
const NO_CARD = "low";
const USUAL = "high";
const CUSTOM = "custom";

export class Quality {
  constructor(json = {}) {
    const given = record(json);
    const step = STEPS[given.step] ?? STEPS[USUAL];

    for (const [name, choices] of Object.entries(SWITCHES)) {
      this[name] = choices.includes(given[name]) ? given[name] : step[name];
    }
  }

  static of(step) {
    return new Quality({ step });
  }

  static measured({ card, milliseconds }) {
    if (!card) return Quality.of(NO_CARD);

    return Quality.of(FASTER.find(([, most]) => milliseconds < most)[0]);
  }

  get step() {
    const same = ([, switches]) => Object.keys(SWITCHES).every(name => switches[name] === this[name]);

    return Object.entries(STEPS).find(same)?.[0] ?? CUSTOM;
  }

  with(changes) {
    return new Quality({ ...this.toJSON(), ...record(changes) });
  }

  toJSON() {
    return Object.fromEntries(Object.keys(SWITCHES).map(name => [name, this[name]]));
  }
}
