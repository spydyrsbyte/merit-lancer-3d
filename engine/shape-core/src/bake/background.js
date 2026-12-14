/*
  A BackgroundBaker bakes like a Baker (see baker.js), but in a worker of its own,
  so the page goes on while it works, and answers with a promise. The worker uses
  the graphics card too, where the browser lets a worker have it.

  Where there are no workers, or the worker cannot start, it bakes on the page
  instead, which is slower to wait for but gives the same.

  Meshes are baked one after the other, in the order they were asked for. Close
  stops the worker; what was still waiting is not baked.
*/

import { Mesh } from "../mesh/mesh.js";
import { Baker } from "./baker.js";

export class BackgroundBaker {
  #options;
  #worker = null;
  #inline = null;
  #waiting = new Map();
  #count = 0;

  constructor(options = {}) {
    this.#options = options;

    if (typeof Worker !== "function") return;

    try {
      this.#worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
      this.#worker.onmessage = ({ data }) => this.#answer(data);
      this.#worker.onerror = event => this.#fail(event);
      this.#worker.postMessage({ options });
    } catch {
      this.#worker = null;
    }
  }

  get inWorker() {
    return Boolean(this.#worker);
  }

  bake(mesh, { open = () => false } = {}) {
    if (!this.#worker) return Promise.resolve(this.#baker.bake(mesh, { open }));

    const id = ++this.#count;
    const bytes = mesh.bytes;
    const flags = Uint8Array.from(mesh.surfaces, (_, owner) => open(owner) ? 1 : 0);

    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { mesh, open, resolve, reject });
      this.#worker.postMessage({ id, bytes, open: flags }, [bytes.buffer]);
    });
  }

  close() {
    this.#worker?.terminate();
    this.#worker = null;
    this.#inline?.close();

    for (const { reject } of this.#waiting.values()) reject(new Error("The baker was closed"));

    this.#waiting.clear();
  }

  get #baker() {
    this.#inline ??= new Baker(this.#options);

    return this.#inline;
  }

  #answer({ id, bytes, error }) {
    const job = this.#waiting.get(id);

    if (!job) return;

    this.#waiting.delete(id);

    if (error) job.reject(new Error(error));
    else job.resolve(Mesh.fromBytes(bytes));
  }

  #fail(event) {
    event.preventDefault?.();
    this.#worker.terminate();
    this.#worker = null;

    for (const { mesh, open, resolve, reject } of this.#waiting.values()) {
      try {
        resolve(this.#baker.bake(mesh, { open }));
      } catch (error) {
        reject(error);
      }
    }

    this.#waiting.clear();
  }
}
