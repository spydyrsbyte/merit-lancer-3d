/*
  The renderer forwards drawing to a backend. The WebGL backend remains the
  default for existing callers; another backend can be supplied with using().
  Backend-specific facilities are also available on the plugin.
*/

import { WebGLPlugin } from "./webgl/plugin.js";

export class Renderer {
  constructor(gl, plugin = null) {
    this.plugin = plugin ?? new WebGLPlugin(gl);
  }

  static on(canvas) {
    return Renderer.using(WebGLPlugin.on(canvas));
  }

  static using(plugin) {
    if (!plugin || typeof plugin.draw !== "function" || typeof plugin.clear !== "function" || typeof plugin.close !== "function") {
      throw new TypeError("A renderer plugin must provide draw, clear and close.");
    }

    return new Renderer(null, plugin);
  }

  get decals() { return this.plugin.decals; }
  set decals(value) { this.plugin.decals = value; }
  get stock() { return this.plugin.stock; }
  set stock(value) { this.plugin.stock = value; }
  get quality() { return this.plugin.quality; }
  set quality(value) { this.plugin.quality = value; }
  get shine() { return this.plugin.shine; }
  set shine(value) { this.plugin.shine = value; }
  get calls() { return this.plugin.calls; }
  set calls(value) { this.plugin.calls = value; }

  clear(...args) { return this.plugin.clear(...args); }
  draw(...args) { return this.plugin.draw(...args); }
  close(...args) { return this.plugin.close(...args); }
}
