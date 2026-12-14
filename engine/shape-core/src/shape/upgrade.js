/*
  Brings the JSON of a shape in an older version up to this one.

  In version 1 a box had a "material", and every other shape had "paint". Since then
  a box is painted like any other, and its one material is called primary.

  Up to version 2.1 a material was bright or not. Since 2.2 it glows by an amount,
  and bright is a glow of 1.
*/

import { list, record, text } from "../input/clean.js";
import { BUILTINS } from "../solid/builtin.js";

export function upgraded(json, known) {
  const { major, minor } = { ...known, ...record(json.version) };
  const glowing = major < 2 || major === 2 && minor < 2 ? { ...json, materials: glowOf(json.materials) } : json;

  if (major >= 2 || !json.shapes) return glowing;

  return { ...glowing, shapes: list(json.shapes).map(record).map(painted) };
}

function painted({ material, ...placement }) {
  const name = text(material, "primary");

  if (!BUILTINS.has(placement.use) || name === "primary") return placement;

  return { ...placement, paint: { primary: name } };
}

function glowOf(materials) {
  const entries = Object.entries(record(materials)).map(([name, material]) => {
    const { bright, ...rest } = record(material);

    return [name, typeof bright !== "boolean" || "glow" in rest ? rest : { ...rest, glow: bright ? 1 : 0 }];
  });

  return Object.fromEntries(entries);
}
