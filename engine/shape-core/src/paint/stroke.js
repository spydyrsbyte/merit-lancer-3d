/*
  A Stroke is paint sprayed onto a shape: what was meant, never the pixels it
  became, so it can be drawn as finely as any machine can, now and later.

    on         what it landed on: the id of a placement in the shape, or a path of
               them through shapes inside of shapes ("id/id"). Empty is the shape's
               own triangles. The paint moves with that piece as it bends.
    brush      round, soft, mist, splatter or streak
    color      a color, or the name of a material, whose first color it then takes,
               so the paint changes with the colors of whoever carries it
    size       how wide the spray is, in units
    flow       how much paint each part of the stroke lays down, from 0 to 1
    hardness   how sharp its edge is, from 0 to 1
    erase      takes paint off instead, back to the material under it
    seed       the random number which makes a splatter fall the same way each time
    direction  which way the paint flew, in the space of what it landed on
    points     where it landed, in that same space: x, y, z and the pressure from 0
               to 1, in the order they were sprayed

  Strokes cover each other in the order of the list.
*/

import { uuid } from "../file/uuid.js";
import { list, number, path, text, vector } from "../input/clean.js";
import { isColor } from "./material.js";

export const BRUSHES = ["round", "soft", "mist", "splatter", "streak"];

export const MOST_POINTS = 20000;

const DOWN = [0, 0, -1];
const LARGEST = 1000;
const SMALLEST = 0.01;

export class Stroke {
  constructor(json = {}) {
    this.id = text(json.id, "") || uuid();
    this.on = path(json.on);
    this.brush = BRUSHES.includes(json.brush) ? json.brush : "round";
    this.color = isColor(json.color) ? json.color.toLowerCase() : text(json.color, "primary");
    this.size = number(json.size, 2, SMALLEST, LARGEST);
    this.flow = number(json.flow, 1, 0, 1);
    this.hardness = number(json.hardness, 0.5, 0, 1);
    this.erase = json.erase === true;
    this.seed = Math.round(number(json.seed, 1, 0, 2 ** 31));
    this.direction = vector(json.direction, DOWN);
    this.points = list(json.points).slice(0, MOST_POINTS).filter(Array.isArray).map(readPoint);
  }

  get isColor() {
    return isColor(this.color);
  }

  toJSON() {
    const { id, on, brush, color, size, flow, hardness, seed, direction, points } = this;

    return { id, on, brush, color, size, flow, hardness, ...this.erase ? { erase: true } : {}, seed, direction, points };
  }
}

function readPoint(point) {
  return [...vector(point, [0, 0, 0]), number(point[3], 1, 0, 1)];
}
