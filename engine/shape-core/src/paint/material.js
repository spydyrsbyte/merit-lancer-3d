/*
  A Material is what a surface looks like: up to three colors, the pattern they
  make, and its finish.

  The finish, each from 0 to 1:
    metal    painted (0) or bare metal (1)
    rough    a mirror (0) or matte (1)
    lacquer  a clear glossy coat over it
    wear     paint chipped off at the edges, showing the metal under it
    grime    dirt settling in corners and seams
    glow     how much it lights itself; at 1 it ignores shading entirely, as lights
             and visors do. Files of version 2.1 and older said bright: true for 1.
    clear    how much can be seen through it, for glass and visors

  Edge is how rounded its edges are, in units. A placement can say otherwise for
  what it places.

  How finely each of these is drawn depends on the machine. See draw/quality.js.

  Five are standard. Every shape can use them, and they come from the outermost
  shape which has them, so a gun takes on the colors of the mech which carries it.
  Of several which are as far out, it is the one placed first.
*/

import { list, number, text } from "../input/clean.js";

export const PATTERNS = ["solid", "panels", "rivets", "brushed", "camo", "stripes", "hex", "grille"];

export const FINISH = ["metal", "rough", "lacquer", "wear", "grime", "glow", "clear"];

export const LARGEST_EDGE = 20;

const HEX = /^#[0-9a-f]{6}$/i;
const COLORS = ["#5a7f9c", "#39495a", "#c8d0d8"];

const PAINTED = { metal: 0, rough: 0.6, lacquer: 0, wear: 0, grime: 0, glow: 0, clear: 0, edge: 0.5 };
const FACTORY_PAINT = { rough: 0.55, lacquer: 0.2 };

const STANDARD = {
  primary: { name: "Primary", colors: ["#5a7f9c"], ...FACTORY_PAINT },
  secondary: { name: "Secondary", colors: ["#c8d0d8"], ...FACTORY_PAINT },
  accent: { name: "Accent", colors: ["#39495a"], ...FACTORY_PAINT },
  metal: { name: "Metal", colors: ["#4a5663"], metal: 1, rough: 0.4 },
  lights: { name: "Lights", colors: ["#6df0d3"], glow: 1, rough: 0.3 }
};

export class Material {
  constructor(json = {}, usual = {}) {
    const given = { ...PAINTED, ...usual, ...json };

    this.name = text(given.name, "Material");
    this.pattern = PATTERNS.includes(given.pattern) ? given.pattern : "solid";
    this.colors = COLORS.map((color, i) => cleanColor(given.colors?.[i], usual.colors?.[i] ?? color));
    this.size = number(given.size, 20, 1, 200);
    this.bump = number(given.bump, 0.5, 0, 1);

    for (const value of FINISH) this[value] = number(given[value], PAINTED[value], 0, 1);

    if (json.glow === undefined && typeof json.bright === "boolean") this.glow = json.bright ? 1 : 0;

    this.edge = number(given.edge, PAINTED.edge, 0, LARGEST_EDGE);
    this.vary = text(given.vary, "none");
    this.choices = list(given.choices).filter(color => HEX.test(color));
  }

  get glows() {
    return this.glow > 0;
  }
}

export const STANDARD_NAMES = Object.keys(STANDARD);

export const isStandard = name => Object.hasOwn(STANDARD, name);

export const standard = (name, json) => new Material(json, STANDARD[name]);

export const isColor = value => HEX.test(value);

export function channels(color) {
  const bits = parseInt(color.slice(1), 16);

  return [bits >> 16 & 255, bits >> 8 & 255, bits & 255];
}

function cleanColor(value, fallback) {
  return HEX.test(value) ? value.toLowerCase() : fallback;
}
