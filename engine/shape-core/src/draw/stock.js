/*
  The Stock is what is on the graphics card: a mesh once, however many figures use
  it, with the maps it was baked with, and the palette of each figure. The maps are
  loaded when first asked for, whole or at half their size. It knows whether a figure has anything clear,
  which has to be drawn in a pass of its own.

  The coat of spray paint on a piece (see paint/coat.js) is loaded for the figures
  which draw it, and loaded again when it has changed. It is let go of when the
  last of those figures is.
*/

import { COPY_LAYOUT, cornerNumbers, CORNER_LAYOUT } from "./layout.js";

const BYTES = 4;
const CLEAR_DOT = 4;

export class Stock {
  #gl;
  #meshes = new Map();
  #palettes = new Map();
  #coats = new Map();

  constructor(gl) {
    this.#gl = gl;
  }

  mesh(mesh) {
    if (!this.#meshes.has(mesh)) this.#meshes.set(mesh, this.#loadMesh(mesh));

    return this.#meshes.get(mesh);
  }

  palette(figure) {
    const known = this.#palettes.get(figure);

    if (known?.repaints === figure.repaints) return known.texture;

    const gl = this.#gl;
    const texture = known?.texture ?? gl.createTexture();
    const { width, rows } = figure.palette;
    const bytes = figure.palette.bytes(name => figure.material(name));

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);

    this.#palettes.set(figure, { texture, repaints: figure.repaints, clear: hasClear(bytes, width) });

    return texture;
  }

  spray(coat, figure) {
    const gl = this.#gl;
    const known = this.#coats.get(coat) ?? { texture: this.#loadMaps(null, coat.size), version: -1, users: new Set() };

    known.users.add(figure);

    if (known.version !== coat.version) {
      gl.bindTexture(gl.TEXTURE_2D, known.texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, coat.size, coat.size, gl.RGBA, gl.UNSIGNED_BYTE, coat.bytes);
      known.version = coat.version;
    }

    this.#coats.set(coat, known);

    return known.texture;
  }

  isClear(figure) {
    return this.#palettes.get(figure)?.clear === true;
  }

  dropMesh(mesh) {
    const known = this.#meshes.get(mesh);

    if (!known) return;

    const gl = this.#gl;

    gl.deleteVertexArray(known.array);
    gl.deleteBuffer(known.corners);
    gl.deleteBuffer(known.indices);
    gl.deleteBuffer(known.copies);
    for (const texture of known.maps.values()) gl.deleteTexture(texture);

    this.#meshes.delete(mesh);
  }

  dropFigure(figure) {
    for (const [coat, used] of this.#coats) {
      used.users.delete(figure);

      if (used.users.size) continue;

      this.#gl.deleteTexture(used.texture);
      this.#coats.delete(coat);
    }

    const known = this.#palettes.get(figure);

    if (!known) return;

    this.#gl.deleteTexture(known.texture);
    this.#palettes.delete(figure);
  }

  close() {
    for (const mesh of this.#meshes.keys()) this.dropMesh(mesh);
    for (const figure of new Set([...this.#palettes.keys(), ...[...this.#coats.values()].flatMap(used => [...used.users])])) this.dropFigure(figure);
  }

  #loadMesh(mesh) {
    const gl = this.#gl;
    const array = gl.createVertexArray();
    const corners = gl.createBuffer();
    const indices = gl.createBuffer();
    const copies = gl.createBuffer();

    gl.bindVertexArray(array);

    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, cornerNumbers(mesh), gl.STATIC_DRAW);
    this.#describe(CORNER_LAYOUT, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, copies);
    this.#describe(COPY_LAYOUT, 1);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    return { array, corners, indices, copies, count: mesh.indices.length, maps: new Map() };
  }

  maps(mesh, small) {
    if (!mesh.maps || !mesh.indices.length) return null;

    const known = this.mesh(mesh).maps;

    if (!known.has(small)) known.set(small, this.#loadMaps(small ? mesh.smallMaps : mesh.maps, small ? mesh.atlas / 2 : mesh.atlas));

    return known.get(small);
  }

  #loadMaps(bytes, size) {
    const gl = this.#gl;
    const texture = gl.createTexture();

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);

    return texture;
  }

  #describe(layout, each) {
    const gl = this.#gl;

    for (const { slot, size, offset } of layout.attributes) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, layout.length * BYTES, offset * BYTES);
      gl.vertexAttribDivisor(slot, each);
    }
  }
}

function hasClear(bytes, width) {
  for (let at = CLEAR_DOT * 4; at < bytes.length; at += width * 4) {
    if (bytes[at] > 0) return true;
  }

  return false;
}
