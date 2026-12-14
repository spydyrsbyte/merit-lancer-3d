/*
  The shader: two programs which run on the graphics card. The first runs for each
  corner of a triangle and puts it on the screen. The second runs for each dot and
  gives it a color. What the first sends out, the second reads.

  Normals go through the cross products of the axes (see space/transform.js).

  A pattern is projected onto a shape from its front, its side and its top, and
  the three are mixed by how much the surface faces each. So it needs no map of
  where a pattern goes, and is the same on the inside of a cut. Where it is too
  small for the dots on the screen, it fades to its average.

  Its height tilts the normal, which makes it look deep. The slope is measured
  over more than a dot, so it does not shimmer.

  Light comes from the sky and from a lamp at the upper left, with a soft rim.
  Paint takes it in; metal reflects it, tinted by its own color. The rougher a
  surface, the more blurred what it reflects, and the wider the gleam of the lamp.
  Lacquer is a second, sharp reflection over the paint. Everything reflects more
  where it is seen at a slant. What is reflected is the default surroundings: a
  sky which is lighter at the horizon, and darker ground. At quality sharp the lamp
  shows in it as a sun.

  A clear surface lets through what is behind it, except where it reflects. It is
  drawn in a pass of its own, after everything solid.

  Contact is the light which reaches a spot at all, as it was baked (see
  bake/baker.js): from the maps of its mesh, or from its corners at the lowest
  quality. It darkens what comes from the sky and what is reflected, and the lamp a
  little, since the lamp has its own shadows. Far shadow and near creases are
  mixed, so corners and seams darken most. What is clear takes less of it, since
  its far side shows through.

  Spray paint (see paint/coat.js) covers the material before wear and grime, as
  paint which is a little rough and not metal, so it wears off with the rest, and
  makes what is clear under it solid.

  Wear and grime change the paint before it is lit (see wear.js). Live, the grain
  they follow is worked out for each dot from where it is on the mesh; baked, it
  comes from the maps, which is cheaper and coarser.

  The lamp casts shadows when the quality has them. Its shadow map is the figure
  seen from the lamp: where something is nearer to the lamp than a dot, the dot is
  in shadow. Several taps around the spot soften the edge.

  A spotlight shines from the nearest spot of its box, so a long strip lights
  along all of its length. Surfaces beside it still get half, so a vent warms
  the plate it is set in. Nothing blocks it.
*/

import { GRAIN_CODE } from "../bake/grain.js";
import { PATTERN_CODE } from "./patterns.js";
import { DIRT, STEEL, WEAR_CODE } from "./wear.js";

export const SPOTLIGHTS = 8;

export const LAMP = [-0.5, 0.6, 0.62];

const TURN_CODE = `
vec3 turn(vec4 by, vec3 point) {
  return point + 2.0 * cross(by.xyz, cross(by.xyz, point) + by.w * point);
}

vec4 back(vec4 by) {
  return vec4(-by.xyz, by.w);
}
`;

export const CORNER_PROGRAM = `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
in vec3 aLocal;
in vec4 aTurn;
in vec3 aGrain;
in float aSlot;
in float aSurface;
in vec2 aSpot;
in float aContact;
in vec3 aRight;
in vec3 aForward;
in vec3 aUp;
in vec3 aOrigin;
in float aRow;
in float aPiece;

uniform mat3 uView;
uniform vec2 uCenter;
uniform vec2 uExtent;
uniform float uDepth;
uniform int uCount;
uniform vec4 uTarget[${SPOTLIGHTS}];
uniform vec4 uShine[${SPOTLIGHTS}];
uniform mat3 uLight;
uniform vec2 uLightCenter;
uniform vec2 uLightExtent;
uniform float uLightDepth;

out vec3 vNormal;
out vec3 vShadow;
out vec3 vWorld;
out vec3 vLocal;
out vec3 vFacing;
out vec2 vSpot;
out float vContact;
out vec3 vPoint;
flat out vec4 vTurn;
flat out vec3 vGrain;
flat out mat3 vAxes;
flat out float vSize;
flat out int vRow;
flat out vec4 vGlow;
flat out vec4 vBrightGlow;

${TURN_CODE}

void addGlows() {
  vGlow = vec4(0.0);
  vBrightGlow = vec4(0.0);

  for (int i = 0; i < uCount; i++) {
    vec4 target = uTarget[i];
    bool here = abs(target.x - aPiece) < 0.5 && aSurface > target.y - 0.5 && aSurface < target.z + 0.5;

    if (!here) continue;

    vec4 shine = vec4(uShine[i].rgb * uShine[i].a, uShine[i].a);

    if (target.w > 0.5) vBrightGlow += shine;
    else vGlow += shine;
  }
}

void main() {
  mat3 axes = mat3(aRight, aForward, aUp);
  mat3 sides = mat3(cross(aForward, aUp), cross(aUp, aRight), cross(aRight, aForward));
  float side = sign(dot(aRight, sides[0]));
  vec3 world = axes * aPosition + aOrigin;
  vec3 seen = uView * world;

  vWorld = world;
  vNormal = uView * (sides * aNormal * side);
  vLocal = aLocal;
  vFacing = turn(back(aTurn), aNormal);
  vSpot = aSpot;
  vContact = aContact;
  vPoint = aPosition;
  vTurn = aTurn;
  vGrain = aGrain;
  vAxes = axes;
  vSize = pow(abs(dot(aRight, sides[0])), 1.0 / 3.0);
  vRow = int(aRow + aSlot + 0.5);

  vec3 fromLamp = uLight * world;

  vShadow = vec3((fromLamp.xy - uLightCenter) / uLightExtent, -fromLamp.z / uLightDepth) * 0.5 + 0.5;

  addGlows();

  gl_Position = vec4((seen.xy - uCenter) / uExtent, -seen.z / uDepth, 1.0);
}`;

export const DOT_PROGRAM = `#version 300 es
precision highp float;

in vec3 vNormal;
in vec3 vShadow;
in vec3 vWorld;
in vec3 vLocal;
in vec3 vFacing;
in vec2 vSpot;
in float vContact;
in vec3 vPoint;
flat in vec4 vTurn;
flat in vec3 vGrain;
flat in mat3 vAxes;
flat in float vSize;
flat in int vRow;
flat in vec4 vGlow;
flat in vec4 vBrightGlow;

uniform sampler2D uPalette;
uniform mat3 uView;
uniform float uPixel;
uniform int uCount;
uniform int uLights;
uniform vec4 uShine[${SPOTLIGHTS}];
uniform vec4 uMiddle[${SPOTLIGHTS}];
uniform vec4 uLightTurn[${SPOTLIGHTS}];
uniform vec3 uHalf[${SPOTLIGHTS}];
uniform vec3 uLamp;
uniform vec3 uUp;
uniform int uShineMode;
uniform int uPatterns;
uniform int uPass;
uniform int uShadowReach;
uniform float uShadowSpread;
uniform float uShadowBias;
uniform highp sampler2DShadow uShadowMap;
uniform sampler2D uMaps;
uniform sampler2D uSpray;
uniform int uHasSpray;
uniform int uContact;
uniform int uHasMaps;
uniform int uPaint;
uniform float uSoft;

out vec4 color;

const float PI = 3.14159265;
const float CLEAR = 0.004;
const float SPRAY_ROUGH = 0.5;

${TURN_CODE}
${PATTERN_CODE}
${GRAIN_CODE}
${WEAR_CODE}

const vec3 STEEL = vec3(${STEEL.join(", ")});
const vec3 DIRT = vec3(${DIRT.join(", ")});

struct Look {
  vec3 base;
  vec3 slope;
};

vec2 flatSpot(int axis, vec3 point) {
  if (axis == 0) return point.yz;
  if (axis == 1) return point.xz;

  return point.xy;
}

vec3 fullSpot(int axis, vec2 spot) {
  if (axis == 0) return vec3(0.0, spot);
  if (axis == 1) return vec3(spot.x, 0.0, spot.y);

  return vec3(spot, 0.0);
}

Look look(vec4 first, vec4 second, vec4 third) {
  int id = int(first.a * 255.0 + 0.5);
  float bump = uPatterns == 2 ? third.a : 0.0;

  if (id == 0 || uPatterns == 0) return Look(first.rgb, vec3(0.0));

  float size = exp2(second.a * 8.0) * vGrain.y;
  float pixel = uPixel / (size * vSize);
  float clear = 1.0 - smoothstep(0.2, 0.5, pixel * detail(id));
  vec2 amount = vec2(0.0);
  vec3 slope = vec3(0.0);

  if (clear > 0.0) {
    float cosine = cos(vGrain.x);
    float sine = sin(vGrain.x);
    mat2 spin = mat2(cosine, -sine, sine, cosine);
    mat2 unspin = transpose(spin);
    float reach = max(pixel, 0.015);
    vec3 shares = pow(abs(normalize(vFacing)), vec3(8.0));

    shares /= shares.x + shares.y + shares.z;

    for (int axis = 0; axis < 3; axis++) {
      if (shares[axis] < 0.02) continue;

      vec2 spot = spin * flatSpot(axis, vLocal / size);
      vec3 here = pattern(id, spot, pixel);

      amount += shares[axis] * here.xy;

      if (bump == 0.0) continue;

      float beside = pattern(id, spot + vec2(reach, 0.0), pixel).z;
      float above = pattern(id, spot + vec2(0.0, reach), pixel).z;
      vec2 rise = (vec2(beside, above) - here.z) / reach;

      slope += fullSpot(axis, unspin * rise) * shares[axis];
    }
  }

  amount = mix(average(id), amount, clear);

  vec3 base = mix(mix(first.rgb, second.rgb, amount.x), third.rgb, amount.y);

  return Look(base, slope * bump * clear * 0.12);
}

vec3 tilted(vec3 normal, vec3 slope) {
  vec3 own = turn(vTurn, slope * vec3(vGrain.z, 1.0, 1.0));
  vec3 tilt = uView * (vAxes * own) / vSize;

  return normalize(normal - (tilt - normal * dot(normal, tilt)));
}

vec3 surroundings(vec3 direction, float rough) {
  float up = dot(direction, uUp);
  float blur = 0.06 + rough * 0.9;
  vec3 above = mix(vec3(0.96, 0.97, 0.98), vec3(0.62, 0.72, 0.84), smoothstep(0.0, 0.8, up));
  vec3 below = mix(vec3(0.70, 0.68, 0.65), vec3(0.44, 0.42, 0.39), smoothstep(0.0, 0.4, -up));
  vec3 seen = mix(below, above, smoothstep(-blur, blur, up));

  if (uShineMode < 3) return seen;

  float sun = pow(max(dot(direction, uLamp), 0.0), mix(4000.0, 6.0, sqrt(rough)));

  return seen + vec3(1.0, 0.96, 0.88) * sun * mix(6.0, 0.4, rough);
}

float gleam(float facing, float a) {
  float square = a * a;
  float spread = facing * facing * (square - 1.0) + 1.0;

  return square / (PI * spread * spread);
}

float visible(float toLamp, float toEye, float a) {
  float k = a * 0.5;

  return 0.25 / ((toLamp * (1.0 - k) + k) * (toEye * (1.0 - k) + k));
}

vec3 slanted(vec3 straight, float cosine, float rough) {
  return straight + (max(vec3(1.0 - rough), straight) - straight) * pow(1.0 - cosine, 5.0);
}

float shadowed() {
  if (uShadowReach < 0) return 1.0;

  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float lit = 0.0;
  float taps = 0.0;

  for (int x = -2; x <= 2; x++) {
    for (int y = -2; y <= 2; y++) {
      if (abs(x) > uShadowReach || abs(y) > uShadowReach) continue;

      vec2 spot = vShadow.xy + vec2(x, y) * texel * uShadowSpread;

      lit += texture(uShadowMap, vec3(spot, vShadow.z - uShadowBias));
      taps += 1.0;
    }
  }

  return lit / taps;
}

float contact(vec4 baked) {
  if (uContact == 1) return vContact;
  if (uContact == 0) return 1.0;

  return baked.r * mix(1.0, baked.b, 0.6);
}

struct Lit {
  vec3 color;
  float seen;
};

Lit lit(vec3 base, vec3 normal, vec4 finish, float shadow, float reached) {
  float metal = finish.g;
  float rough = max(finish.b, 0.04);
  float lacquer = finish.a;
  vec3 eye = vec3(0.0, 0.0, 1.0);
  vec3 halfway = normalize(uLamp + eye);
  float toEye = max(dot(normal, eye), 0.001);
  float toLamp = max(dot(normal, uLamp), 0.0);
  float facing = max(dot(normal, halfway), 0.0);
  vec3 reflected = reflect(-eye, normal);
  float sky = dot(normal, uUp) * 0.5 + 0.5;
  float rim = pow(1.0 - clamp(normal.z, 0.0, 1.0), 3.0);

  vec3 around = vec3(0.34 + 0.22 * sky) * reached;
  vec3 lamp = vec3(0.62) * toLamp * shadow * mix(1.0, reached, 0.4);
  vec3 straight = mix(vec3(0.04), base, metal);
  vec3 bounce = slanted(straight, toEye, rough);
  float a = rough * rough;
  vec3 reflection = (uShineMode == 0 ? around * 0.6 : surroundings(reflected, rough) * reached);

  vec3 shine = bounce * reflection + bounce * gleam(facing, a) * visible(toLamp, toEye, a) * toLamp * 0.62 * PI * shadow;
  vec3 paint = base * (1.0 - metal) * (around + lamp) * (1.0 - bounce) + vec3(0.05) * rim * (1.0 - metal);
  vec3 color = paint + shine;

  if (lacquer > 0.0) {
    float coat = lacquer * (0.04 + 0.96 * pow(1.0 - toEye, 5.0));
    vec3 gloss = (uShineMode == 0 ? around * 0.6 : surroundings(reflected, 0.05) * reached) + gleam(facing, 0.0025) * visible(toLamp, toEye, 0.0025) * toLamp * 0.62 * PI * shadow;

    color = color * (1.0 - coat) + gloss * coat;
  }

  return Lit(color, max(max(bounce.r, bounce.g), bounce.b));
}

vec3 spotlights(vec3 base, vec3 normal) {
  vec3 total = vec3(0.0);

  for (int i = 0; i < uLights; i++) {
    float reach = uMiddle[i].w;

    if (reach <= 0.0) continue;

    vec3 inBox = turn(back(uLightTurn[i]), vWorld - uMiddle[i].xyz);
    vec3 toward = clamp(inBox, -uHalf[i], uHalf[i]) - inBox;
    float distance = length(toward);
    float fade = max(0.0, 1.0 - distance / reach);

    if (fade <= 0.0) continue;

    vec3 direction = uView * turn(uLightTurn[i], toward / max(distance, 0.001));
    float facing = distance < 0.001 ? 1.0 : dot(normal, direction) * 0.5 + 0.5;

    total += uShine[i].rgb * uShine[i].a * fade * fade * facing;
  }

  return (base + 0.05) * total * 0.9;
}

vec3 glowing(vec3 plain, vec4 glow) {
  if (glow.a <= 0.0) return plain;

  vec3 shine = glow.rgb / glow.a;
  float over = max(glow.a - 1.0, 0.0);

  return mix(plain, shine, min(glow.a, 1.0) * 0.85) + shine * over * 0.5;
}

void main() {
  vec4 first = texelFetch(uPalette, ivec2(0, vRow), 0);
  vec4 second = texelFetch(uPalette, ivec2(1, vRow), 0);
  vec4 third = texelFetch(uPalette, ivec2(2, vRow), 0);
  vec4 finish = texelFetch(uPalette, ivec2(3, vRow), 0);
  vec4 fifth = texelFetch(uPalette, ivec2(4, vRow), 0);
  vec4 sprayed = uHasSpray == 1 ? texture(uSpray, vSpot) : vec4(0.0);
  float clear = fifth.r * (1.0 - sprayed.a);

  if (uPass == 1 && clear > CLEAR) discard;
  if (uPass == 2 && clear <= CLEAR) discard;

  Look seen = look(first, second, third);
  vec3 normal = tilted(normalize(vNormal), seen.slope);
  vec4 baked = uHasMaps == 1 ? texture(uMaps, vSpot) : vec4(1.0, 0.0, 1.0, 0.5);

  if (sprayed.a > 0.0) {
    seen.base = seen.base * (1.0 - sprayed.a) + sprayed.rgb;
    finish = mix(finish, vec4(0.0, 0.0, SPRAY_ROUGH, 0.0), sprayed.a);
  }

  if (uPaint > 0 && clear <= CLEAR && fifth.g + fifth.b > 0.0) {
    float grained = uPaint == 2 ? grain(vPoint) : baked.a;
    Weathered worn = weathered(Weathered(seen.base, finish.r, finish.g, finish.b, finish.a), baked, grained, fifth.g, fifth.b, uSoft, STEEL, DIRT);

    seen.base = worn.base;
    finish = vec4(worn.glow, worn.metal, worn.rough, worn.lacquer);
  }

  float bright = finish.r;
  Lit shaded = lit(seen.base, normal, finish, shadowed(), mix(contact(baked), 1.0, clear));
  vec3 plain = mix(shaded.color + spotlights(seen.base, normal), seen.base, bright);
  float opaque = 1.0 - clear * (1.0 - shaded.seen);

  color = vec4(glowing(plain, vGlow + vBrightGlow * bright), opaque);
}`;

export const SHADOW_PROGRAM = `#version 300 es
precision highp float;

out vec4 color;

void main() {
  color = vec4(1.0);
}`;
