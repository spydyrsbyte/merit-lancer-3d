/*
  The Pixi material bit for spray paint: the coat of a piece (see paint/coat.js),
  read through the atlas and laid over the color the pattern bit gave, as paint
  which is a little rough and not metal. The coat holds its color multiplied by
  how much paint there is, so that is divided out first.

  It comes before wear (see wear.js), so wear takes it off with the rest. Lacquer
  stays over it, as Pixi 3D sets up its clear coat later, and so does what is
  clear under it.
*/

export const SPRAY_ROUGH = 0.5;

export const sprayBit = {
  name: "csgSpray",
  textures: ["csgSpray"],
  gl: {
    fragment: {
      material: `
  {
    vec4 sprayed = sampleCsgSpray(vUV);
    albedo = mix(albedo, decodeColor(sprayed.rgb / max(sprayed.a, 0.004)), sprayed.a);
    metallic = mix(metallic, 0.0, sprayed.a);
    roughness = mix(roughness, ${SPRAY_ROUGH.toFixed(2)}, sprayed.a);
    fresnelF0 = mix(vec3(0.04), albedo, metallic);
  }`
    }
  },
  gpu: {
    fragment: {
      material: `
  {
    let sprayed = sampleCsgSpray(input.vUV);
    albedo = mix(albedo, decodeColor(sprayed.rgb / max(sprayed.a, 0.004)), sprayed.a);
    metallic = mix(metallic, 0.0, sprayed.a);
    roughness = mix(roughness, ${SPRAY_ROUGH.toFixed(2)}, sprayed.a);
    fresnelF0 = mix(vec3<f32>(0.04), albedo, metallic);
  }`
    }
  }
};
