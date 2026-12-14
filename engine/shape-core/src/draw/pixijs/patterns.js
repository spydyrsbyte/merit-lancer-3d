/*
  The Pixi material bit uses the same procedural pattern functions as WebGL.
  Pattern coordinates and facing are carried per corner. The derivative of the
  coordinates estimates a pixel footprint for perspective as well as orthographic
  views. Both shader languages are needed by Pixi's two rendering backends.
*/

import { PATTERN_CODE } from "../patterns.js";

const names = ["hash", "noise", "line", "panels", "rivets", "brushed", "camo", "stripes", "hexes", "grille", "pattern", "average", "detail"];
const glPatterns = names.reduce((code, name) => code.replace(new RegExp(`\\b${name}\\b`, "g"), `csg_${name}`), PATTERN_CODE);

const gpuPatterns = `
fn csg_hash(spot: vec2<f32>) -> f32 {
  var p = fract(spot * vec2<f32>(0.1031, 0.1030));
  p += vec2<f32>(dot(p, p.yx + vec2<f32>(33.33)));
  return fract((p.x + p.y) * p.x);
}
fn csg_noise(spot: vec2<f32>) -> f32 {
  let cell = floor(spot);
  let inside = spot - cell;
  let ease = inside * inside * (vec2<f32>(3.0) - 2.0 * inside);
  let bottom = mix(csg_hash(cell), csg_hash(cell + vec2<f32>(1.0, 0.0)), ease.x);
  let top = mix(csg_hash(cell + vec2<f32>(0.0, 1.0)), csg_hash(cell + vec2<f32>(1.0, 1.0)), ease.x);
  return mix(bottom, top, ease.y);
}
fn csg_line(distance: f32, width: f32, pixel: f32) -> f32 {
  return 1.0 - smoothstep(width - pixel, width + pixel, distance);
}
fn csg_pattern(id: i32, spot: vec2<f32>, pixel: f32) -> vec3<f32> {
  if (id == 1) {
    let cell = floor(spot);
    let inside = spot - cell;
    let edge = vec2<f32>(0.5) - abs(inside - vec2<f32>(0.5));
    let split = csg_hash(cell + vec2<f32>(3.0));
    var gap = min(edge.x, edge.y);
    var half_ = 0.0;
    if (split < 0.33) {
      gap = min(gap, abs(inside.x - 0.6));
      half_ = step(0.6, inside.x);
    } else if (split < 0.66) {
      gap = min(gap, abs(inside.y - 0.35));
      half_ = step(0.35, inside.y);
    }
    let groove = csg_line(gap, 0.025, pixel);
    let plate = step(0.78, csg_hash(cell + vec2<f32>(half_ * 0.37 + 11.0)));
    return vec3<f32>(groove, plate * (1.0 - groove), smoothstep(0.0, 0.07, gap));
  }
  if (id == 2) {
    let edge = vec2<f32>(0.5) - abs(fract(spot) - vec2<f32>(0.5));
    let rivet = length(edge - vec2<f32>(0.17));
    let seam = min(edge.x, edge.y);
    let color = max(csg_line(rivet, 0.07, pixel), csg_line(seam, 0.02, pixel));
    let dome = sqrt(max(0.0, 1.0 - rivet * rivet / 0.0064));
    return vec3<f32>(color, 0.0, smoothstep(0.0, 0.05, seam) * 0.6 + dome * 0.12);
  }
  if (id == 3) {
    let wide = csg_noise(vec2<f32>(spot.x * 1.5, spot.y * 22.0));
    let fine = csg_noise(vec2<f32>(spot.x * 4.0, spot.y * 47.0));
    let streak = wide * 0.6 + fine * 0.4;
    return vec3<f32>(streak, 0.0, streak * 0.12);
  }
  if (id == 4) {
    let bent = spot + 0.35 * vec2<f32>(csg_noise(spot * 1.7 + vec2<f32>(9.0)), csg_noise(spot * 1.7 + vec2<f32>(4.0)));
    let second = csg_noise(bent) * 0.7 + csg_noise(bent * 2.3 + vec2<f32>(17.0)) * 0.3;
    let third = csg_noise(bent + vec2<f32>(51.0)) * 0.7 + csg_noise(bent * 2.3 + vec2<f32>(31.0)) * 0.3;
    return vec3<f32>(smoothstep(0.52 - pixel, 0.52 + pixel, second), smoothstep(0.6 - pixel, 0.6 + pixel, third), 0.0);
  }
  if (id == 5) {
    let middle = abs(fract((spot.x + spot.y) * 0.5) - 0.5);
    let blur = pixel * 0.7;
    return vec3<f32>(smoothstep(0.25 - blur, 0.25 + blur, middle), 0.0, 0.0);
  }
  if (id == 6) {
    let grid = vec2<f32>(1.0, 1.7320508);
    let even = spot - grid * floor(spot / grid) - grid * 0.5;
    let shifted = spot - grid * 0.5;
    let odd = shifted - grid * floor(shifted / grid) - grid * 0.5;
    let near = abs(select(odd, even, dot(even, even) < dot(odd, odd)));
    let edge = 0.5 - max(near.x, dot(near, vec2<f32>(0.5, 0.8660254)));
    return vec3<f32>(csg_line(edge, 0.05, pixel), 0.0, smoothstep(0.0, 0.12, edge));
  }
  if (id == 7) {
    let bar = abs(fract(spot.y * 2.0) - 0.5) * 0.5;
    return vec3<f32>(csg_line(bar, 0.11, pixel), 0.0, smoothstep(0.06, 0.16, bar));
  }
  return vec3<f32>(0.0);
}
fn csg_average(id: i32) -> vec2<f32> {
  if (id == 0) { return vec2<f32>(0.0); }
  if (id == 1) { return vec2<f32>(0.12, 0.2); }
  if (id == 2) { return vec2<f32>(0.14, 0.0); }
  if (id == 4) { return vec2<f32>(0.45, 0.3); }
  if (id == 6) { return vec2<f32>(0.18, 0.0); }
  return vec2<f32>(0.5, 0.0);
}
fn csg_flat(axis: i32, p: vec3<f32>) -> vec2<f32> {
  if (axis == 0) { return p.yz; }
  if (axis == 1) { return p.xz; }
  return p.xy;
}
fn csg_full(axis: i32, p: vec2<f32>) -> vec3<f32> {
  if (axis == 0) { return vec3<f32>(0.0, p); }
  if (axis == 1) { return vec3<f32>(p.x, 0.0, p.y); }
  return vec3<f32>(p, 0.0);
}
`;

const glLook = `
vec3 csgSurfaceNormal;
{
  int id = int(material.csgPattern + 0.5);
  float size = material.csgSize;
  float pixel = max(length(dFdx(vCsgLocal)), length(dFdy(vCsgLocal))) / size;
  float clear = 1.0 - smoothstep(0.2, 0.5, pixel * csg_detail(id));
  vec2 amount = vec2(0.0);
  vec3 slope = vec3(0.0);
  if (id != 0 && clear > 0.0) {
    float cosine = cos(material.csgAngle), sine = sin(material.csgAngle);
    mat2 spin = mat2(cosine, -sine, sine, cosine);
    float reach = max(pixel, 0.015);
    vec3 shares = pow(abs(normalize(vCsgFacing)), vec3(8.0));
    shares /= shares.x + shares.y + shares.z;
    for (int axis = 0; axis < 3; axis++) {
      if (shares[axis] < 0.02) continue;
      vec2 plane = axis == 0 ? vCsgLocal.yz : (axis == 1 ? vCsgLocal.xz : vCsgLocal.xy);
      vec2 spot = spin * plane / size;
      vec3 here = csg_pattern(id, spot, pixel);
      amount += shares[axis] * here.xy;
      if (material.csgBump == 0.0) continue;
      vec2 rise = (vec2(csg_pattern(id, spot + vec2(reach, 0.0), pixel).z,
                        csg_pattern(id, spot + vec2(0.0, reach), pixel).z) - here.z) / reach;
      rise = transpose(spin) * rise;
      slope += shares[axis] * (axis == 0 ? vec3(0.0, rise) : (axis == 1 ? vec3(rise.x, 0.0, rise.y) : vec3(rise, 0.0)));
    }
  }
  amount = mix(csg_average(id), amount, clear);
  vec3 first = material.csgFirst, second = material.csgSecond, third = material.csgThird;
  albedo = decodeColor(mix(mix(first, second, amount.x), third, amount.y));
  vec3 tilt = (vCsgAxisX * slope.x + vCsgAxisY * slope.y + vCsgAxisZ * slope.z) * material.csgBump * clear * 0.12;
  normal = normalize(normal - (tilt - normal * dot(normal, tilt)));
  vec3 ownTilt = (material.csgAxisX * slope.x + material.csgAxisY * slope.y + material.csgAxisZ * slope.z) * material.csgBump * clear * 0.12;
  vec3 ownNormal = normalize(vCsgOwnNormal);
  ownNormal = normalize(ownNormal - (ownTilt - ownNormal * dot(ownNormal, ownTilt)));
  csgSurfaceNormal = vec3(ownNormal.x, -ownNormal.z, ownNormal.y);
}`;

const gpuLook = `
var csgSurfaceNormal: vec3<f32>;
{
  let id = i32(material.csgPattern + 0.5);
  let size = material.csgSize;
  let pixel = max(length(dpdx(input.vCsgLocal)), length(dpdy(input.vCsgLocal))) / size;
  let detail = select(1.0, 12.0, id == 3);
  let clear = 1.0 - smoothstep(0.2, 0.5, pixel * detail);
  var amount = vec2<f32>(0.0);
  var slope = vec3<f32>(0.0);
  if (id != 0 && clear > 0.0) {
    let cosine = cos(material.csgAngle);
    let sine = sin(material.csgAngle);
    let spin = mat2x2<f32>(cosine, -sine, sine, cosine);
    let reach = max(pixel, 0.015);
    var shares = pow(abs(normalize(input.vCsgFacing)), vec3<f32>(8.0));
    shares /= shares.x + shares.y + shares.z;
    for (var axis = 0; axis < 3; axis++) {
      if (shares[axis] < 0.02) { continue; }
      let spot = spin * csg_flat(axis, input.vCsgLocal) / size;
      let here = csg_pattern(id, spot, pixel);
      amount += shares[axis] * here.xy;
      if (material.csgBump == 0.0) { continue; }
      let rise = (vec2<f32>(csg_pattern(id, spot + vec2<f32>(reach, 0.0), pixel).z,
                            csg_pattern(id, spot + vec2<f32>(0.0, reach), pixel).z) - vec2<f32>(here.z)) / reach;
      slope += shares[axis] * csg_full(axis, transpose(spin) * rise);
    }
  }
  amount = mix(csg_average(id), amount, clear);
  albedo = decodeColor(mix(mix(material.csgFirst, material.csgSecond, amount.x), material.csgThird, amount.y));
  let tilt = (input.vCsgAxisX * slope.x + input.vCsgAxisY * slope.y + input.vCsgAxisZ * slope.z) * material.csgBump * clear * 0.12;
  normal = normalize(normal - (tilt - normal * dot(normal, tilt)));
  let ownTilt = (material.csgAxisX * slope.x + material.csgAxisY * slope.y + material.csgAxisZ * slope.z) * material.csgBump * clear * 0.12;
  var ownNormal = normalize(input.vCsgOwnNormal);
  ownNormal = normalize(ownNormal - (ownTilt - ownNormal * dot(ownNormal, ownTilt)));
  csgSurfaceNormal = vec3<f32>(ownNormal.x, -ownNormal.z, ownNormal.y);
}`;

const lightFields = Object.fromEntries(Array.from({ length: 8 }, (_, index) =>
  ["Middle", "Half", "Turn", "Shine"].map(name => [`csg${name}${index}`, "vec4<f32>"])).flat());

const glLights = Array.from({ length: 8 }, (_, index) => `
  {
    vec4 middle = material.csgMiddle${index};
    if (middle.w > 0.0) {
      vec4 turn = material.csgTurn${index};
      vec3 inBox = csg_turn(vec4(-turn.xyz, turn.w), vCsgPosition - middle.xyz);
      vec3 toward = clamp(inBox, -material.csgHalf${index}.xyz, material.csgHalf${index}.xyz) - inBox;
      float distance = length(toward);
      float fade = max(0.0, 1.0 - distance / middle.w);
      vec3 direction = csg_turn(turn, toward / max(distance, 0.001));
      float facing = distance < 0.001 ? 1.0 : dot(csgSurfaceNormal, direction) * 0.5 + 0.5;
      total += material.csgShine${index}.rgb * material.csgShine${index}.a * fade * fade * facing;
    }
  }`).join("");

const gpuLights = Array.from({ length: 8 }, (_, index) => `
  {
    let middle = material.csgMiddle${index};
    if (middle.w > 0.0) {
      let turn = material.csgTurn${index};
      let inBox = csg_turn(vec4<f32>(-turn.xyz, turn.w), input.vCsgPosition - middle.xyz);
      let toward = clamp(inBox, -material.csgHalf${index}.xyz, material.csgHalf${index}.xyz) - inBox;
      let distance = length(toward);
      let fade = max(0.0, 1.0 - distance / middle.w);
      let direction = csg_turn(turn, toward / max(distance, 0.001));
      let facing = select(dot(csgSurfaceNormal, direction) * 0.5 + 0.5, 1.0, distance < 0.001);
      total += material.csgShine${index}.rgb * material.csgShine${index}.a * fade * fade * facing;
    }
  }`).join("");

export const patternBit = {
  name: "csgPattern",
  attributes: { aColor: "float32x4", aColor1: "float32x4" },
  interStage: { vCsgLocal: "vec3<f32>", vCsgFacing: "vec3<f32>", vCsgAxisX: "vec3<f32>", vCsgAxisY: "vec3<f32>", vCsgAxisZ: "vec3<f32>", vCsgOwnNormal: "vec3<f32>", vCsgPosition: "vec3<f32>" },
  bindings: { material: {
    csgFirst: "vec3<f32>", csgSecond: "vec3<f32>", csgThird: "vec3<f32>",
    csgAxisX: "vec3<f32>", csgAxisY: "vec3<f32>", csgAxisZ: "vec3<f32>",
    csgPattern: "f32", csgSize: "f32", csgAngle: "f32", csgBump: "f32", csgBright: "f32",
    csgGlow: "vec4<f32>", csgBrightGlow: "vec4<f32>", ...lightFields
  } },
  gl: {
    vertex: { afterTransform: `
  vCsgLocal = aColor1.xyz;
  vCsgFacing = aColor.xyz;
  vCsgOwnNormal = aNormal.xyz;
  vCsgPosition = vec3(aPosition.x, -aPosition.z, aPosition.y);
  vCsgAxisX = mat3(modelMatrix) * material.csgAxisX / length(modelMatrix[0].xyz);
  vCsgAxisY = mat3(modelMatrix) * material.csgAxisY / length(modelMatrix[0].xyz);
  vCsgAxisZ = mat3(modelMatrix) * material.csgAxisZ / length(modelMatrix[0].xyz);` },
    fragment: { header: `${glPatterns}
vec3 csg_turn(vec4 q, vec3 point) { return point + 2.0 * cross(q.xyz, cross(q.xyz, point) + q.w * point); }`, material: glLook, end: `
{
  vec3 total = vec3(0.0);
  ${glLights}
  finalColor = mix(finalColor + (albedo + 0.05) * total * 0.9, albedo, material.csgBright);
  vec4 glow = material.csgGlow + material.csgBrightGlow * material.csgBright;
  if (glow.a > 0.0) {
    vec3 shine = decodeColor(glow.rgb / glow.a);
    finalColor = mix(finalColor, shine, min(glow.a, 1.0) * 0.85) + shine * max(glow.a - 1.0, 0.0) * 0.5;
  }
}` }
  },
  gpu: {
    header: `${gpuPatterns}
fn csg_turn(q: vec4<f32>, point: vec3<f32>) -> vec3<f32> { return point + 2.0 * cross(q.xyz, cross(q.xyz, point) + q.w * point); }`,
    vertex: { afterTransform: `
  output.vCsgLocal = input.aColor1.xyz;
  output.vCsgFacing = input.aColor.xyz;
  output.vCsgOwnNormal = input.aNormal.xyz;
  output.vCsgPosition = vec3<f32>(input.aPosition.x, -input.aPosition.z, input.aPosition.y);
  let csgScale = length(modelMatrix[0].xyz);
  output.vCsgAxisX = (modelMatrix * vec4<f32>(material.csgAxisX, 0.0)).xyz / csgScale;
  output.vCsgAxisY = (modelMatrix * vec4<f32>(material.csgAxisY, 0.0)).xyz / csgScale;
  output.vCsgAxisZ = (modelMatrix * vec4<f32>(material.csgAxisZ, 0.0)).xyz / csgScale;` },
    fragment: { material: gpuLook, end: `
{
  var total = vec3<f32>(0.0);
  ${gpuLights}
  finalColor = mix(finalColor + (albedo + vec3<f32>(0.05)) * total * 0.9, albedo, material.csgBright);
  let glow = material.csgGlow + material.csgBrightGlow * material.csgBright;
  if (glow.a > 0.0) {
    let shine = decodeColor(glow.rgb / glow.a);
    finalColor = mix(finalColor, shine, min(glow.a, 1.0) * 0.85) + shine * max(glow.a - 1.0, 0.0) * 0.5;
  }
}` }
  }
};
