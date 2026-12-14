/*
  A ShadowMap is the figure seen from the lamp, as how near each dot is to it. A
  dot of the figure which is further from the lamp than what the map holds there is
  in shadow.

  The lamp sits at the upper left of the camera (see shader.js), so it is aimed
  from the camera's view: the map looks along the lamp, just wide enough for the
  figure. Bias keeps a surface from shadowing itself by a hair.

  Quality decides its size, and how many taps around a spot soften the edge:
    sharp  a large map, a small soft edge
    live   a large map, a light soft edge
    soft   a small map, a wide soft edge
*/

import { cross, dot, unit } from "../../space/vector.js";
import { LAMP } from "../shader.js";

const SETTINGS = {
  sharp: { size: 2048, reach: 2, spread: 0.6 },
  live: { size: 2048, reach: 1, spread: 1 },
  soft: { size: 1024, reach: 2, spread: 2.5 }
};

const NONE = { size: 1, reach: -1, spread: 1 };
const MARGIN = 1.05;
const BIAS = 1.5;
const UP = [0, 1, 0];

export class ShadowMap {
  #gl;
  #texture;
  #frame;
  #size = 0;

  constructor(gl) {
    this.#gl = gl;
    this.#texture = gl.createTexture();
    this.#frame = gl.createFramebuffer();
    this.#fit(NONE.size);
  }

  get texture() {
    return this.#texture;
  }

  static settings(shadows) {
    return SETTINGS[shadows] ?? NONE;
  }

  aim(figure, camera) {
    const bounds = figure.bounds;

    if (bounds.empty) return null;

    const light = lightView(camera.view);
    const seen = bounds.corners.map(point => times(light, point));
    const low = [0, 1, 2].map(axis => Math.min(...seen.map(point => point[axis])));
    const high = [0, 1, 2].map(axis => Math.max(...seen.map(point => point[axis])));
    const half = Math.max(high[0] - low[0], high[1] - low[1]) / 2 * MARGIN;

    return {
      light,
      center: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2],
      extent: [half, half],
      depth: Math.max(Math.abs(low[2]), Math.abs(high[2])) + 1,
      texel: half * 2
    };
  }

  begin(size) {
    const gl = this.#gl;
    const previous = { frame: gl.getParameter(gl.FRAMEBUFFER_BINDING), area: gl.getParameter(gl.VIEWPORT) };

    this.#fit(size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.viewport(0, 0, size, size);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    return previous;
  }

  end({ frame, area }) {
    const gl = this.#gl;

    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(...area);
  }

  bias(aim, size) {
    return aim.texel / size * BIAS * 0.5 / aim.depth;
  }

  close() {
    this.#gl.deleteTexture(this.#texture);
    this.#gl.deleteFramebuffer(this.#frame);
  }

  #fit(size) {
    if (size === this.#size) return;

    const gl = this.#gl;

    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.#texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.#size = size;
  }
}

export function lightView(view) {
  const toward = unit(LAMP);
  const right = unit(cross(UP, toward));
  const up = cross(toward, right);
  const rows = [right, up, toward];
  const columns = [0, 1, 2].map(axis => view.slice(axis * 3, axis * 3 + 3));

  return columns.flatMap(column => rows.map(row => dot(row, column)));
}

function times(matrix, [x, y, z]) {
  return [0, 1, 2].map(row => matrix[row] * x + matrix[row + 3] * y + matrix[row + 6] * z);
}
