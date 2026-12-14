/*
  Card works out on the graphics card how much light reaches each sample of a
  mesh: the same answer as rays.js, many times faster, on any machine whose
  browser has WebGL 2 and can draw into pictures of floating point numbers.

  Light is taken to come from many ways spread evenly around the mesh. For each
  way, the mesh is drawn as seen from there, keeping for each dot how far toward
  the light the mesh reaches: a height map. A sample is shadowed from that way when
  the mesh reaches further than the sample does, by less than the reach. Ways
  behind a sample give it no light, and ways straight out from it the most, as
  light falls.

  Only the part of the mesh nearest the light is kept for each way, so a crease
  hidden under something further away is missed. That makes it a little lighter
  than rays.js there, which is close enough.

  Only the triangles which block light are drawn. Sixteen ways are drawn at once, then each sample adds up what it saw from them,
  and the sums are added on the processor. The answer is two numbers for each
  sample, far and then near, each from 0 for no light to 1 for all of it.

  Open makes one, or gives nothing when the browser cannot. Close frees what it
  holds on the card.
*/

import { cross, unit } from "../space/vector.js";

const BATCH = 16;
const MAP = 512;
const WIDTH = 1024;

const HEIGHT_VERTEX = `#version 300 es
in vec3 aPosition;
uniform vec3 uWay;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uCenter;
uniform float uExtent;
out float vHeight;
void main() {
  vec3 moved = aPosition - uCenter;
  vHeight = dot(moved, uWay);
  gl_Position = vec4(dot(moved, uRight) / uExtent, dot(moved, uUp) / uExtent, -vHeight / uExtent, 1.0);
}`;

const HEIGHT_FRAGMENT = `#version 300 es
precision highp float;
in float vHeight;
out vec4 outHeight;
void main() {
  outHeight = vec4(vHeight, 0.0, 0.0, 1.0);
}`;

const GATHER_VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const GATHER_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2D uPoints;
uniform sampler2D uNormals;
uniform sampler2DArray uHeights;
uniform vec3 uWays[${BATCH}];
uniform vec3 uRights[${BATCH}];
uniform vec3 uUps[${BATCH}];
uniform int uCount;
uniform vec3 uCenter;
uniform float uExtent;
uniform float uFar;
uniform float uNear;
uniform float uTexel;
out vec4 outSum;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 point = texelFetch(uPoints, at, 0).xyz - uCenter;
  vec3 normal = texelFetch(uNormals, at, 0).xyz;
  vec4 sum = vec4(0.0);
  for (int index = 0; index < ${BATCH}; index++) {
    if (index >= uCount) break;
    float facing = dot(normal, uWays[index]);
    if (facing <= 0.0) continue;
    vec3 lifted = point + normal * uTexel;
    vec2 spot = vec2(dot(lifted, uRights[index]), dot(lifted, uUps[index])) / uExtent * 0.5 + 0.5;
    float own = dot(lifted, uWays[index]);
    float bias = uTexel * 1.5 / max(facing, 0.2);
    float gap = texture(uHeights, vec3(spot, float(index))).r - own;
    float far = gap > bias && gap < uFar ? 0.0 : 1.0;
    float near = gap > bias && gap < uNear ? 0.0 : 1.0;
    sum += vec4(far, near, 1.0, 0.0) * facing;
  }
  outSum = sum;
}`;

export class Card {
  #gl;
  #height;
  #gather;
  #heights;
  #depth;
  #frame;

  constructor(gl) {
    this.#gl = gl;
    this.#height = programOf(gl, HEIGHT_VERTEX, HEIGHT_FRAGMENT);
    this.#gather = programOf(gl, GATHER_VERTEX, GATHER_FRAGMENT);
    this.#heights = gl.createTexture();
    this.#depth = gl.createRenderbuffer();
    this.#frame = gl.createFramebuffer();

    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#heights);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R32F, MAP, MAP, BATCH);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindRenderbuffer(gl.RENDERBUFFER, this.#depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, MAP, MAP);
  }

  static open() {
    try {
      const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : globalThis.document?.createElement("canvas");
      const gl = canvas?.getContext("webgl2", { antialias: false, depth: false, preserveDrawingBuffer: false });

      if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;

      return new Card(gl);
    } catch {
      return null;
    }
  }

  lightOf(mesh, blocking, samples, { far, near, rays }) {
    const gl = this.#gl;
    const count = samples.length / 6;
    const rows = Math.max(1, Math.ceil(count / WIDTH));
    const { center, extent } = reachOf(mesh);
    const ways = waysOf(rays);
    const shape = this.#upload(mesh, blocking);
    const inputs = inputsOf(gl, samples, rows);
    const output = targetOf(gl, rows);
    const total = new Float32Array(WIDTH * rows * 4);
    const part = new Float32Array(WIDTH * rows * 4);
    const texel = extent * 2 / MAP;

    for (let first = 0; first < ways.length; first += BATCH) {
      const batch = ways.slice(first, first + BATCH);

      this.#drawHeights(shape, batch, center, extent);
      this.#drawGather(inputs, output, batch, { center, extent, far, near, texel, rows });

      gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, part);

      for (let index = 0; index < total.length; index++) total[index] += part[index];
    }

    const answer = new Float32Array(count * 2);

    for (let sample = 0; sample < count; sample++) {
      const weight = total[sample * 4 + 2] || 1;

      answer[sample * 2] = total[sample * 4] / weight;
      answer[sample * 2 + 1] = total[sample * 4 + 1] / weight;
    }

    for (const texture of [inputs.points, inputs.normals, output.texture]) gl.deleteTexture(texture);

    gl.deleteFramebuffer(output.frame);
    gl.deleteBuffer(shape.positions);
    gl.deleteBuffer(shape.indices);
    gl.deleteVertexArray(shape.array);

    return answer;
  }

  close() {
    const gl = this.#gl;

    gl.deleteProgram(this.#height.program);
    gl.deleteProgram(this.#gather.program);
    gl.deleteTexture(this.#heights);
    gl.deleteRenderbuffer(this.#depth);
    gl.deleteFramebuffer(this.#frame);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  #upload(mesh, blocking) {
    const gl = this.#gl;
    const array = gl.createVertexArray();
    const positions = gl.createBuffer();
    const indices = gl.createBuffer();
    const place = gl.getAttribLocation(this.#height.program, "aPosition");

    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, blocking, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    return { array, positions, indices, count: blocking.length };
  }

  #drawHeights(shape, batch, center, extent) {
    const gl = this.#gl;
    const { program, uniform } = this.#height;

    gl.useProgram(program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.#depth);
    gl.viewport(0, 0, MAP, MAP);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.uniform3fv(uniform("uCenter"), center);
    gl.uniform1f(uniform("uExtent"), extent);
    gl.bindVertexArray(shape.array);

    batch.forEach(({ way, right, up }, layer) => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.#heights, 0, layer);
      gl.clearBufferfv(gl.COLOR, 0, [-1e9, 0, 0, 1]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      gl.uniform3fv(uniform("uWay"), way);
      gl.uniform3fv(uniform("uRight"), right);
      gl.uniform3fv(uniform("uUp"), up);
      gl.drawElements(gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0);
    });

    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
  }

  #drawGather(inputs, output, batch, { center, extent, far, near, texel, rows }) {
    const gl = this.#gl;
    const { program, uniform } = this.#gather;

    gl.useProgram(program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, output.frame);
    gl.viewport(0, 0, WIDTH, rows);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, inputs.points);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, inputs.normals);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#heights);

    gl.uniform1i(uniform("uPoints"), 0);
    gl.uniform1i(uniform("uNormals"), 1);
    gl.uniform1i(uniform("uHeights"), 2);
    gl.uniform3fv(uniform("uWays"), batch.flatMap(entry => entry.way));
    gl.uniform3fv(uniform("uRights"), batch.flatMap(entry => entry.right));
    gl.uniform3fv(uniform("uUps"), batch.flatMap(entry => entry.up));
    gl.uniform1i(uniform("uCount"), batch.length);
    gl.uniform3fv(uniform("uCenter"), center);
    gl.uniform1f(uniform("uExtent"), extent);
    gl.uniform1f(uniform("uFar"), far);
    gl.uniform1f(uniform("uNear"), near);
    gl.uniform1f(uniform("uTexel"), texel);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export function waysOf(count) {
  const golden = Math.PI * (3 - Math.sqrt(5));

  return Array.from({ length: count }, (_, index) => {
    const height = 1 - (index + 0.5) / count * 2;
    const side = Math.sqrt(1 - height * height);
    const turn = index * golden;
    const way = [Math.cos(turn) * side, Math.sin(turn) * side, height];
    const pick = Math.abs(height) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const right = unit(cross(pick, way));

    return { way, right, up: cross(way, right) };
  });
}

function reachOf(mesh) {
  const { low, high } = mesh.bounds;
  const center = low.map((value, axis) => (value + high[axis]) / 2);
  const extent = Math.max(Math.hypot(...high.map((value, axis) => value - low[axis])) / 2, 1e-3) * 1.02;

  return { center, extent };
}

function inputsOf(gl, samples, rows) {
  const count = samples.length / 6;
  const points = new Float32Array(WIDTH * rows * 4);
  const normals = new Float32Array(WIDTH * rows * 4);

  for (let sample = 0; sample < count; sample++) {
    points.set(samples.subarray(sample * 6, sample * 6 + 3), sample * 4);
    normals.set(samples.subarray(sample * 6 + 3, sample * 6 + 6), sample * 4);
  }

  return { points: floatTexture(gl, points, rows), normals: floatTexture(gl, normals, rows) };
}

function floatTexture(gl, data, rows) {
  const texture = gl.createTexture();

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, WIDTH, rows, 0, gl.RGBA, gl.FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  return texture;
}

function targetOf(gl, rows) {
  const texture = floatTexture(gl, null, rows);
  const frame = gl.createFramebuffer();

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

  return { texture, frame };
}

function programOf(gl, vertex, fragment) {
  const program = gl.createProgram();

  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));

    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

  const places = new Map();
  const uniform = name => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));

    return places.get(name);
  };

  return { program, uniform };
}
