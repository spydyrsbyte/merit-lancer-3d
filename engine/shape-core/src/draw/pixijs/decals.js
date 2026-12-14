/*
  Decal textures use the same artwork, palette and dimensions as the WebGL
  backend. A decal is drawn over its carrying piece, clipped by its projection
  box and facing. Both backends offset the overlay toward the camera.
*/

import { decalCanvas } from "../../decal/picture.js";
import { STANDARD_NAMES } from "../../paint/material.js";

export class PixiDecals {
  #Texture;
  #entries = new Map();
  #closed = false;

  constructor(Texture) {
    this.#Texture = Texture;
    this.changed = () => {};
  }

  entry(figure, place) {
    if (!place.decal.art) return null;
    if (this.#closed) throw new Error("The PixiJS decal cache is closed.");
    if (!this.#Texture) throw new Error("PixiPlugin requires Pixi's Texture class to draw decals.");

    const colors = Object.fromEntries(STANDARD_NAMES.map(name => [name, figure.material(name).colors[0]]));
    const ratio = place.decal.size[0] / place.decal.size[2];
    const width = Math.max(1, Math.round(256 * Math.min(ratio, 1)));
    const height = Math.max(1, Math.round(256 / Math.max(ratio, 1)));
    const key = JSON.stringify([place.decal.art, colors, place.decal.values, width, height]);

    if (this.#entries.has(key)) return this.#entries.get(key);

    const entry = { texture: null, error: null, promise: null };

    entry.promise = decalCanvas(place.decal.art, colors, place.decal.values, width, height).then(canvas => {
      if (this.#closed) return;

      entry.texture = this.#Texture.from(canvas, true);
      this.changed();
    });
    entry.promise.catch(error => { entry.error = error; });
    this.#entries.set(key, entry);

    return entry;
  }

  async prepare(figure) {
    await Promise.all(figure.decals.map(place => this.entry(figure, place)?.promise));
  }

  close() {
    this.#closed = true;
    for (const entry of this.#entries.values()) entry.texture?.destroy(true);
    this.#entries.clear();
  }
}

export const decalBit = {
  name: "csgDecal",
  attributes: { aColor: "float32x4", aColor1: "float32x4" },
  interStage: { vCsgPoint: "vec3<f32>", vCsgFacing: "vec3<f32>" },
  bindings: { material: { csgDecalSize: "vec3<f32>", csgOpacity: "f32", csgWear: "f32", csgGlow: "f32" } },
  textures: ["csgDecal"],
  gl: {
    vertex: { afterTransform: `
  vCsgPoint = aColor1.xyz;
  vCsgFacing = aColor.xyz;
  gl_Position.z -= gl_Position.w * 0.00002;` },
    fragment: { material: `
  {
    vec2 uv = vec2(0.5 - vCsgPoint.x / material.csgDecalSize.x, 0.5 - vCsgPoint.z / material.csgDecalSize.z);
    vec4 art = sampleCsgDecal(uv);
    float wear = fract(sin(dot(floor(uv * 150.0), vec2(12.9898, 78.233))) * 43758.5453);
    if (any(greaterThan(abs(vCsgPoint), material.csgDecalSize * 0.5)) || normalize(vCsgFacing).y < 0.12 || wear < material.csgWear * material.csgWear) discard;
    albedo = decodeColor(art.rgb / max(art.a, 0.001));
    alpha = art.a * material.csgOpacity;
  }`, end: "if (material.csgGlow > 0.5) finalColor = albedo;" }
  },
  gpu: {
    vertex: { afterTransform: `
  output.vCsgPoint = input.aColor1.xyz;
  output.vCsgFacing = input.aColor.xyz;
  clipPosition.z -= clipPosition.w * 0.00002;` },
    fragment: { material: `
  {
    let uv = vec2<f32>(0.5 - input.vCsgPoint.x / material.csgDecalSize.x, 0.5 - input.vCsgPoint.z / material.csgDecalSize.z);
    let art = sampleCsgDecal(uv);
    let wear = fract(sin(dot(floor(uv * 150.0), vec2<f32>(12.9898, 78.233))) * 43758.5453);
    if (any(abs(input.vCsgPoint) > material.csgDecalSize * 0.5) || normalize(input.vCsgFacing).y < 0.12 || wear < material.csgWear * material.csgWear) { discard; }
    albedo = decodeColor(art.rgb / max(art.a, 0.001));
    alpha = art.a * material.csgOpacity;
  }`, end: "if (material.csgGlow > 0.5) { finalColor = albedo; }" }
  }
};
