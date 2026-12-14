/*
  The worker of a BackgroundBaker (see background.js): it bakes meshes away from
  the page, so the page never waits. It is given the baker's options first, then
  meshes as bytes, with which of their surfaces let light through, and sends each
  back baked, as bytes, or the reason it could not.
*/

import { Mesh } from "../mesh/mesh.js";
import { Baker } from "./baker.js";

let baker = new Baker();

self.onmessage = ({ data }) => {
  if (data.options) {
    baker = new Baker(data.options);

    return;
  }

  const { id, bytes, open } = data;

  try {
    const baked = baker.bake(Mesh.fromBytes(bytes), { open: owner => open[owner] === 1 }).bytes;

    self.postMessage({ id, bytes: baked }, [baked.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
