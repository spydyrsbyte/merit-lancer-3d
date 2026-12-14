/*
  Pictures of library entries for the tiles of the Mech Designer. They are drawn when
  they come into view, one at a time, as drawing all of a large library at once would
  take long.

  A picture is small, so it is drawn quickly: without rounded edges, which make a
  shape several times slower to cut, without shadows, wear and bloom. What is cut is
  kept in the browser, and so is each picture, by what it shows: the file of the
  shape, the version of the module, and how it is drawn. So each is drawn once on a
  machine, until one of those changes.

  An image with the id of a shape as data-portrait gets its picture.
*/

import { Disk, hash, Library } from "../../engine/shape-core/src/index.js";
import { graphics } from "../graphics.js";
import { Finder } from "../items/finder.js";
import { ID } from "../module.js";
import { stillBytes } from "../tokens/token-image.js";

const SIZE = 160;
const QUICK = { shadows: "off", edges: "none", paint: "off", glow: "glow", resolution: 1 };
const disk = new Disk(ID);
const drawn = new Map();
const queue = [];

let isDrawing = false;

const observer = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;

    observer.unobserve(target);
    queue.push(target);
  }

  if (!isDrawing && queue.length) drawNext();
}, { rootMargin: "80px" });

export function drawPortraits(element) {
  for (const image of element.querySelectorAll("img[data-portrait]:not([src])")) {
    const known = drawn.get(image.dataset.portrait);

    if (known) image.src = known;
    else observer.observe(image);
  }
}

async function drawNext() {
  const image = queue.shift();

  if (!image) {
    isDrawing = false;

    return;
  }

  isDrawing = true;

  if (image.isConnected && !image.src) {
    const source = await pictureOf(image.dataset.portrait);

    if (source) image.src = source;
    else image.hidden = true;
  }

  requestAnimationFrame(drawNext);
}

async function pictureOf(id) {
  if (drawn.has(id)) return drawn.get(id);

  const bytes = await keptPicture(id).catch(() => null);
  const source = bytes ? URL.createObjectURL(new Blob([bytes], { type: "image/png" })) : "";

  drawn.set(id, source);

  return source;
}

async function keptPicture(id) {
  const finder = new Finder([]);
  const json = await finder.read(id);

  if (!json) return null;

  const quality = graphics.quality.with(QUICK);
  const key = `portrait/${hash(JSON.stringify([json, game.modules.get(ID)?.version, quality, SIZE]))}`;
  const kept = await disk.get(key).catch(() => null);

  if (kept) return kept;

  const shape = await new Library([finder], disk, { edges: QUICK.edges }).load(id);
  const bytes = await stillBytes(shape, SIZE, { quality });

  await disk.put(key, bytes).catch(() => null);

  return bytes;
}
