/*
  Portable designs carry a selected piece and all of its shapes and animations.
  Import gives each file a private identity so assigning it to another item cannot
  change the source item. Data-only meshes become embedded data links.
*/

import { Library, Picture, uuid } from "../../engine/shape-core/src/index.js";
import { Finder } from "./finder.js";

export async function readDesignFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const picture = await Picture.read(bytes);
  const finder = await new Finder([]).prepare();
  const json = picture ? null : JSON.parse(new TextDecoder().decode(bytes));

  if (!picture && !Array.isArray(json.shapes) && !json.data?.uri) throw new Error("This file does not contain a shape design");

  const source = picture ?? { read: async key => key === json.id ? json : null, open: uri => finder.open(uri), mesh: () => null };
  const library = new Library([source, finder]);
  const shape = await library.load(picture?.top ?? json.id);

  if (library.warnings.size) throw new Error([...library.warnings].join("; "));

  const records = [...shape.everything].map(one => {
    const record = JSON.parse(JSON.stringify(one));

    if (!one.placements) record.data = { uri: `data:application/octet-stream;base64,${base64(one.mesh.bytes)}` };

    return record;
  });
  const animations = new Map((picture?.animations ?? []).map(json => [json.id, json]));
  const waiting = records.flatMap(record => Object.values(record.animations ?? {}));

  for (const id of waiting) {
    if (animations.has(id)) continue;

    const { animation, reason } = await library.animation(id);

    if (!animation) throw new Error(reason);

    animations.set(id, JSON.parse(JSON.stringify(animation)));
  }

  return forkDesign(shape.id, [...records, ...animations.values()]);
}

export function forkDesign(top, records) {
  const ids = new Map(records.map(record => [record.id, uuid()]));
  const copy = value => {
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copy(child)]));
    if (typeof value !== "string") return value;
    if (ids.has(value)) return ids.get(value);

    for (const [before, after] of ids) {
      if (value.startsWith(`${before}:`)) return `${after}${value.slice(before.length)}`;
      if (value.startsWith(`${before}@`)) return `${after}@1`;
    }

    return value;
  };
  const customization = Object.fromEntries(records.map(record => {
    const json = copy(record);

    json.revision = 1;
    json.author = { ...json.author, ai: 1 };

    for (const placement of json.shapes ?? []) if (placement.revision) placement.revision = 1;

    return [json.id, json];
  }));

  return { csgid: ids.get(top), name: customization[ids.get(top)].name, customization };
}

function base64(bytes) {
  let text = "";

  for (let offset = 0; offset < bytes.length; offset += 16384) text += String.fromCharCode(...bytes.subarray(offset, offset + 16384));

  return btoa(text);
}
