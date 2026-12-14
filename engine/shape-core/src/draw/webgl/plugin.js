/*
  Draws figures. Pieces which share a mesh are drawn together in one call, which
  is called instancing: four legs cost little more than one.

  It draws with a WebGL 2 context, either its own or one it is given, so it can
  draw into the canvas of somebody else. It leaves that as it needs it, so whoever
  shares it has to set up their own state again.

  Its quality (see quality.js) decides what it draws live: how metal and lacquer
  reflect, whether the lamp casts shadows, how patterns are drawn, and whether
  glows shine on what is around them, whether contact comes from the maps a
  mesh was baked with or from its corners, and how wear and grime are drawn: live,
  from the maps, from maps of half the size, or not at all. Spray paint is always
  drawn. Pieces which share a mesh but not their spray paint are
  drawn apart. Resolution is the size of the canvas, which
  belongs to whoever made it. A figure with clear surfaces is drawn twice: first
  what is solid, then what is clear over it.
*/

import { COPY_LAYOUT, copyNumbers, CORNER_LAYOUT } from "../layout.js";
import { Quality } from "../quality.js";
import { CORNER_PROGRAM, DOT_PROGRAM, LAMP, SHADOW_PROGRAM, SPOTLIGHTS } from "../shader.js";
import { DecalTextures, decalBack, DECAL_VERTEX, DECAL_FRAGMENT } from "../decals.js";
import { Stock } from "../stock.js";
import { unit } from "../../space/vector.js";
import { ShadowMap } from "./shadows.js";

const UNIFORMS = [
  "uView", "uCenter", "uExtent", "uDepth", "uPixel", "uPalette", "uCount", "uLights",
  "uTarget", "uShine", "uMiddle", "uLightTurn", "uHalf", "uLight", "uLightCenter", "uLightExtent",
  "uLightDepth", "uLamp", "uUp", "uShineMode", "uPatterns", "uPass", "uShadowReach", "uShadowSpread",
  "uShadowBias", "uShadowMap", "uMaps", "uContact", "uHasMaps", "uPaint", "uSoft", "uSpray", "uHasSpray"
];

const SHADOW_UNIFORMS = ["uView", "uCenter", "uExtent", "uDepth", "uCount"];
const SHINE_MODES = { simple: 0, baked: 1, live: 2, sharp: 3 };
const PATTERN_MODES = { flat: 0, live: 1, bumped: 2 };
const NO_LIGHT = { light: [1, 0, 0, 0, 1, 0, 0, 0, 1], center: [0, 0], extent: [1, 1], depth: 1 };
const PASSES = { all: 0, solid: 1, clear: 2 };
const CONTACT = { none: 0, points: 1, maps: 2 };
const PAINT = { off: 0, small: 1, baked: 1, live: 2 };
const SOFT = { off: 0, small: 0.12, baked: 0.08, live: 0.03 };

export class WebGLPlugin {
  #gl;
  #program;
  #uniforms;
  #decalProgram;
  #decalUniforms;
  #shadowProgram;
  #shadowUniforms;
  #shadows;

  constructor(gl) {
    this.#gl = gl;
    this.#program = this.#build();
    this.#uniforms = Object.fromEntries(UNIFORMS.map(name => [name, gl.getUniformLocation(this.#program, name)]));

    this.#decalProgram = this.#build(DECAL_VERTEX, DECAL_FRAGMENT);
    this.#decalUniforms = Object.fromEntries(["uView", "uCenter", "uExtent", "uDepth", "uPixel", "uBack", "uOrigin", "uArt", "uSize", "uOpacity", "uGlow", "uWear"].map(name => [name, gl.getUniformLocation(this.#decalProgram, name)]));
    this.#shadowProgram = this.#build(CORNER_PROGRAM, SHADOW_PROGRAM);
    this.#shadowUniforms = Object.fromEntries(SHADOW_UNIFORMS.map(name => [name, gl.getUniformLocation(this.#shadowProgram, name)]));
    this.#shadows = new ShadowMap(gl);
    this.decals = new DecalTextures(gl);
    this.stock = new Stock(gl);
    this.quality = new Quality();
    this.shine = true;
    this.calls = 0;
  }

  static on(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, depth: true });

    if (!gl) throw new Error("WebGL 2 is not available");

    return new WebGLPlugin(gl);
  }

  clear() {
    const gl = this.#gl;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  draw(figure, camera, area = this.#whole()) {
    const gl = this.#gl;
    const palette = this.stock.palette(figure);
    const groups = groupsOf(figure);

    this.calls = 0;

    const shadow = this.#castShadows(figure, camera, groups);

    gl.viewport(...area);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.#program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, palette);
    gl.uniform1i(this.#uniforms.uPalette, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#shadows.texture);
    gl.uniform1i(this.#uniforms.uShadowMap, 1);
    gl.uniform1i(this.#uniforms.uMaps, 2);
    gl.uniform1i(this.#uniforms.uSpray, 3);
    gl.activeTexture(gl.TEXTURE0);

    this.#aim(camera, area[2]);
    this.#light(figure.spotlights);
    this.#finish(camera, shadow);

    if (this.stock.isClear(figure)) {
      this.#drawPass(PASSES.solid, groups, figure);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.#drawPass(PASSES.clear, groups, figure);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    } else {
      this.#drawPass(PASSES.all, groups, figure);
    }

    this.#drawDecals(figure, camera, area[2]);
    gl.bindVertexArray(null);
  }

  #drawPass(pass, groups, figure) {
    this.#gl.uniform1i(this.#uniforms.uPass, pass);

    for (const { mesh, coat, pieces } of groups) {
      this.#baked(mesh);
      this.#sprayed(coat, figure);
      this.#drawCopies(mesh, figure, pieces);
    }
  }

  #baked(mesh) {
    const gl = this.#gl;
    const { paint, contact } = this.quality;
    const needed = paint !== "off" || contact !== "points";

    gl.activeTexture(gl.TEXTURE2);

    const maps = needed ? this.stock.maps(mesh, paint === "small") : null;
    const points = mesh.light ? CONTACT.points : CONTACT.none;

    gl.uniform1i(this.#uniforms.uContact, maps && contact !== "points" ? CONTACT.maps : points);
    gl.uniform1i(this.#uniforms.uPaint, PAINT[paint]);
    gl.uniform1f(this.#uniforms.uSoft, SOFT[paint]);
    gl.uniform1i(this.#uniforms.uHasMaps, maps ? 1 : 0);

    if (maps) gl.bindTexture(gl.TEXTURE_2D, maps);

    gl.activeTexture(gl.TEXTURE0);
  }

  #sprayed(coat, figure) {
    const gl = this.#gl;

    gl.uniform1i(this.#uniforms.uHasSpray, coat ? 1 : 0);

    if (!coat) return;

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.stock.spray(coat, figure));
    gl.activeTexture(gl.TEXTURE0);
  }

  #castShadows(figure, camera, groups) {
    const settings = ShadowMap.settings(this.quality.shadows);
    const aim = settings.reach < 0 ? null : this.#shadows.aim(figure, camera);

    if (!aim) return null;

    const gl = this.#gl;
    const uniforms = this.#shadowUniforms;
    const previous = this.#shadows.begin(settings.size);

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.#shadowProgram);
    gl.uniformMatrix3fv(uniforms.uView, false, aim.light);
    gl.uniform2fv(uniforms.uCenter, aim.center);
    gl.uniform2fv(uniforms.uExtent, aim.extent);
    gl.uniform1f(uniforms.uDepth, aim.depth);
    gl.uniform1i(uniforms.uCount, 0);

    for (const { mesh, pieces } of groups) this.#drawCopies(mesh, figure, pieces);

    this.#shadows.end(previous);

    return { ...aim, ...settings, bias: this.#shadows.bias(aim, settings.size) };
  }

  #finish(camera, shadow) {
    const gl = this.#gl;
    const uniforms = this.#uniforms;
    const aim = shadow ?? NO_LIGHT;

    gl.uniform3fv(uniforms.uLamp, unit(LAMP));
    gl.uniform3fv(uniforms.uUp, camera.view.slice(6, 9));
    gl.uniform1i(uniforms.uShineMode, SHINE_MODES[this.quality.shine]);
    gl.uniform1i(uniforms.uPatterns, PATTERN_MODES[this.quality.patterns]);
    gl.uniformMatrix3fv(uniforms.uLight, false, aim.light);
    gl.uniform2fv(uniforms.uLightCenter, aim.center);
    gl.uniform2fv(uniforms.uLightExtent, aim.extent);
    gl.uniform1f(uniforms.uLightDepth, aim.depth);
    gl.uniform1i(uniforms.uShadowReach, shadow ? shadow.reach : -1);
    gl.uniform1f(uniforms.uShadowSpread, shadow ? shadow.spread : 1);
    gl.uniform1f(uniforms.uShadowBias, shadow ? shadow.bias : 0);
  }

  #whole() {
    const { width, height } = this.#gl.canvas;

    return [0, 0, width, height];
  }

  #aim(camera, width) {
    const gl = this.#gl;
    const { uView, uCenter, uExtent, uDepth, uPixel } = this.#uniforms;

    gl.uniformMatrix3fv(uView, false, camera.view);
    gl.uniform2fv(uCenter, camera.center);
    gl.uniform2fv(uExtent, camera.extent);
    gl.uniform1f(uDepth, camera.depth);
    gl.uniform1f(uPixel, camera.extent[0] * 2 / width);
  }

  #light(spotlights) {
    const gl = this.#gl;
    const { uCount, uLights, uTarget, uShine, uMiddle, uLightTurn, uHalf } = this.#uniforms;
    const count = Math.min(spotlights.length, SPOTLIGHTS);

    gl.uniform1i(uCount, count);
    gl.uniform1i(uLights, this.shine && this.quality.glow !== "off" ? count : 0);

    if (!count) return;

    const numbers = read => new Float32Array(spotlights.slice(0, count).flatMap(read));

    gl.uniform4fv(uTarget, numbers(({ piece, first, last, bright }) => [piece, first, last, bright ? 1 : 0]));
    gl.uniform4fv(uShine, numbers(({ color, strength }) => [...color, strength]));
    gl.uniform4fv(uMiddle, numbers(({ middle, reach }) => [...middle, reach]));
    gl.uniform4fv(uLightTurn, numbers(({ turn }) => turn.numbers));
    gl.uniform3fv(uHalf, numbers(({ half }) => half));
  }

  #drawCopies(mesh, figure, pieces) {
    if (!mesh.indices.length) return;

    const gl = this.#gl;
    const { array, copies, count } = this.stock.mesh(mesh);

    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, copies);
    gl.bufferData(gl.ARRAY_BUFFER, copyNumbers(figure, pieces), gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0, pieces.length);

    this.calls++;
  }

  close() {
    this.decals.close();
    this.stock.close();
    this.#shadows.close();
    this.#gl.deleteProgram(this.#shadowProgram);
    this.#gl.deleteProgram(this.#program);
    this.#gl.deleteProgram(this.#decalProgram);
  }

  #drawDecals(figure, camera, width) {
    if (!figure.decals.some(place => place.decal.art)) return;
    const gl = this.#gl;
    const previous = this.#uniforms;

    gl.useProgram(this.#decalProgram);
    this.#uniforms = this.#decalUniforms;
    this.#aim(camera, width);
    this.#uniforms = previous;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -1);

    const uniforms = this.#decalUniforms;

    for (const place of figure.decals) {
      const entry = this.decals.entry(figure, place);

      if (!entry?.texture) continue;

      const back = decalBack(place);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.uniform1i(uniforms.uArt, 0);
      gl.uniformMatrix3fv(uniforms.uBack, false, back.axes.flat());
      gl.uniform3fv(uniforms.uOrigin, place.world.origin);
      gl.uniform3fv(uniforms.uSize, place.decal.size);
      gl.uniform1f(uniforms.uOpacity, place.decal.opacity);
      gl.uniform1f(uniforms.uGlow, place.decal.glow ? 1 : 0);
      gl.uniform1f(uniforms.uWear, place.decal.wear);
      this.#drawCopies(place.piece.mesh, figure, [place.piece]);
    }

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  #build(vertex = CORNER_PROGRAM, fragment = DOT_PROGRAM) {
    const gl = this.#gl;
    const program = gl.createProgram();

    gl.attachShader(program, this.#compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, this.#compile(gl.FRAGMENT_SHADER, fragment));

    for (const { name, slot } of [...CORNER_LAYOUT.attributes, ...COPY_LAYOUT.attributes]) {
      gl.bindAttribLocation(program, slot, name);
    }

    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

    return program;
  }

  #compile(type, source) {
    const gl = this.#gl;
    const shader = gl.createShader(type);

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));

    return shader;
  }
}

function groupsOf(figure) {
  const groups = new Map();

  for (const piece of figure.pieces) {
    const coat = figure.coatOf(piece);
    const key = coat ?? piece.mesh;

    if (!groups.has(key)) groups.set(key, { mesh: piece.mesh, coat, pieces: [] });

    groups.get(key).pieces.push(piece);
  }

  return [...groups.values()];
}
