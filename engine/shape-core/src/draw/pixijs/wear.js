/*
  The Pixi material bit for wear and grime: the same look as the WebGL backend
  (see ../wear.js), on top of the color the pattern bit gave. It reads the maps a
  mesh was baked with through the atlas, grain included, so on Pixi live and baked
  look the same; small reads maps of half the size.

  Pixi 3D sets up its clear coat after the material is done, so lacquer stays on
  where the paint wore off, and the glow of a worn spot stays too.
*/

import { DIRT, STEEL, WEAR_CODE, WEAR_GPU } from "../wear.js";

const vector = ([red, green, blue], type) => `${type}(${red}, ${green}, ${blue})`;

export const wearBit = {
  name: "csgWear",
  bindings: { material: { csgWear: "f32", csgGrime: "f32", csgSoft: "f32" } },
  textures: ["csgMaps"],
  gl: {
    fragment: {
      header: WEAR_CODE,
      material: `
  {
    vec4 baked = sampleCsgMaps(vUV);
    Weathered given = Weathered(albedo, 0.0, metallic, roughness, 0.0);
    Weathered worn = weathered(given, baked, baked.a, material.csgWear, material.csgGrime, material.csgSoft, decodeColor(${vector(STEEL, "vec3")}), decodeColor(${vector(DIRT, "vec3")}));
    albedo = worn.base;
    metallic = worn.metal;
    roughness = max(worn.rough, 0.045);
    fresnelF0 = mix(vec3(0.04), albedo, metallic);
  }`
    }
  },
  gpu: {
    header: WEAR_GPU,
    fragment: {
      material: `
  {
    let baked = sampleCsgMaps(input.vUV);
    let given = CsgWeathered(albedo, 0.0, metallic, roughness, 0.0);
    let worn = csg_weathered(given, baked, baked.a, material.csgWear, material.csgGrime, material.csgSoft, decodeColor(${vector(STEEL, "vec3<f32>")}), decodeColor(${vector(DIRT, "vec3<f32>")}));
    albedo = worn.base;
    metallic = worn.metal;
    roughness = max(worn.rough, 0.045);
    fresnelF0 = mix(vec3<f32>(0.04), albedo, metallic);
  }`
    }
  }
};
