/*
  How wear and grime show on a surface, for the graphics card: once for WebGL
  (WEAR_CODE) and once for WebGPU (WEAR_GPU), with the same numbers.

  What they go by, for each spot, is what the bake left in the maps (see
  bake/baker.js): how near an edge which sticks out, how much light reaches it
  from far and from near, and its grain. A mesh which was not baked has no edges
  and no creases, so only the grain shows.

  Wear rubs the paint off where the surface sticks out first. The more wear, the
  further in from the edge it reaches, and the grain decides where it chips first,
  so it never comes off as an even line. At the most wear, the flat of the surface
  is scratched in places too. Under the paint is bare steel: shinier, with no
  lacquer and no glow. A material which is metal already only gets polished there.
  A thin rim of the paint around each chip is darker, where it broke.

  Grime gathers where little light reaches: creases first, then what is shaded,
  in blotches by the grain. At the most grime, the whole surface has a thin film of
  it. Grime is dark, rough and dull: it takes away shine, lacquer and some glow.

  Soft is how blurred the line of a chip is, wider when the maps are coarse.
  Steel and dirt are their colors, which the caller gives in the color space it
  draws in.
*/

export const WEAR_CODE = `
struct Weathered {
  vec3 base;
  float glow;
  float metal;
  float rough;
  float lacquer;
};

Weathered weathered(Weathered surface, vec4 baked, float grain, float wear, float grime, float soft, vec3 steel, vec3 dirt) {
  float limit = max(1.0 - baked.g * (0.45 + 0.45 * grain) - 0.3 * pow(grain, 5.0), 0.05);
  float reach = wear * 0.85;
  float worn = wear > 0.0 ? smoothstep(limit - soft, limit + soft, reach) : 0.0;
  float rim = wear > 0.0 ? smoothstep(limit - soft - 0.1, limit - soft, reach) * (1.0 - worn) : 0.0;
  vec3 bare = mix(steel, surface.base, surface.metal * 0.6);

  surface.base = mix(surface.base * (1.0 - rim * 0.3), bare, worn);
  surface.glow *= 1.0 - worn;
  surface.metal = mix(surface.metal, 1.0, worn);
  surface.rough = mix(surface.rough, min(surface.rough, 0.32), worn);
  surface.lacquer *= 1.0 - worn;

  float crease = clamp((1.0 - baked.b) * 1.3 + (1.0 - baked.r) * 0.6, 0.0, 1.0);
  float dirty = clamp((crease * 1.2 + (grain - 0.5) * 0.6 + grime * 1.3 - 1.0) * 2.5, 0.0, 1.0) * min(grime * 3.0, 1.0);

  dirty = max(dirty, grime * 0.12);

  surface.base = mix(surface.base, dirt, dirty * 0.9);
  surface.glow *= 1.0 - dirty * 0.5;
  surface.metal *= 1.0 - dirty * 0.8;
  surface.rough = mix(surface.rough, 0.92, dirty);
  surface.lacquer *= 1.0 - dirty;

  return surface;
}
`;

export const WEAR_GPU = `
struct CsgWeathered {
  base: vec3<f32>,
  glow: f32,
  metal: f32,
  rough: f32,
  lacquer: f32,
};

fn csg_weathered(given: CsgWeathered, baked: vec4<f32>, grain: f32, wear: f32, grime: f32, soft: f32, steel: vec3<f32>, dirt: vec3<f32>) -> CsgWeathered {
  var surface = given;
  let limit = max(1.0 - baked.g * (0.45 + 0.45 * grain) - 0.3 * pow(grain, 5.0), 0.05);
  let reach = wear * 0.85;
  let worn = select(0.0, smoothstep(limit - soft, limit + soft, reach), wear > 0.0);
  let rim = select(0.0, smoothstep(limit - soft - 0.1, limit - soft, reach) * (1.0 - worn), wear > 0.0);
  let bare = mix(steel, surface.base, surface.metal * 0.6);

  surface.base = mix(surface.base * (1.0 - rim * 0.3), bare, worn);
  surface.glow *= 1.0 - worn;
  surface.metal = mix(surface.metal, 1.0, worn);
  surface.rough = mix(surface.rough, min(surface.rough, 0.32), worn);
  surface.lacquer *= 1.0 - worn;

  let crease = clamp((1.0 - baked.b) * 1.3 + (1.0 - baked.r) * 0.6, 0.0, 1.0);
  var dirty = clamp((crease * 1.2 + (grain - 0.5) * 0.6 + grime * 1.3 - 1.0) * 2.5, 0.0, 1.0) * min(grime * 3.0, 1.0);

  dirty = max(dirty, grime * 0.12);

  surface.base = mix(surface.base, dirt, dirty * 0.9);
  surface.glow *= 1.0 - dirty * 0.5;
  surface.metal *= 1.0 - dirty * 0.8;
  surface.rough = mix(surface.rough, 0.92, dirty);
  surface.lacquer *= 1.0 - dirty;

  return surface;
}
`;

export const STEEL = [0.56, 0.57, 0.59];
export const DIRT = [0.21, 0.18, 0.14];
