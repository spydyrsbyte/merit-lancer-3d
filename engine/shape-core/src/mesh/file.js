/*
  A mesh as bytes, for files, links and the cache in the browser.

    4 bytes   "MESH"
    4 bytes   the length of the header
    header    JSON: format, stamp, counts, surfaces, the size of its atlas
              and how it was baked, padded with spaces
    floats    positions
    ints      indices
    floats    spots, where each corner is in the atlas, if it has one
    shorts    normals, where 32767 is 1
    shorts    owners
    bytes     light, how much reaches each corner, if it was baked
    bytes     maps, four bytes for each dot of the atlas, if it was baked

  Format 1 had no atlas and nothing baked, and is still read.

  The header is padded, and the blocks go from the largest numbers to the
  smallest, because numbers have to start at a multiple of their own size.
  Everything is little endian, which is what every browser runs on.
*/

import { Surface } from "./surface.js";

const MAGIC = 0x4853454d;
const FORMAT = 2;
const KNOWN = [1, 2];
const START = 8;
const FULL = 32767;
const SPACE = 32;

export function encode(mesh) {
  const header = headerOf(mesh);

  const blocks = [
    header,
    mesh.positions,
    mesh.indices,
    mesh.spots,
    Int16Array.from(mesh.normals, n => Math.round(n * FULL)),
    mesh.owners,
    mesh.light,
    mesh.maps
  ].filter(Boolean);

  const size = blocks.reduce((sum, block) => sum + block.byteLength, START);
  const bytes = new Uint8Array(size);

  let offset = START;

  new Uint32Array(bytes.buffer, 0, 2).set([MAGIC, header.length]);

  for (const block of blocks) {
    bytes.set(new Uint8Array(block.buffer, block.byteOffset, block.byteLength), offset);
    offset += block.byteLength;
  }

  return bytes;
}

export function decode(bytes) {
  const { buffer } = new Uint8Array(bytes);

  if (buffer.byteLength < START) throw new Error("This is not a mesh");

  const [magic, length] = new Uint32Array(buffer, 0, 2);

  if (magic !== MAGIC) throw new Error("This is not a mesh");

  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, START, length)));

  if (!KNOWN.includes(header.format)) throw new Error(`Mesh format ${header.format} is not known`);

  let offset = START + length;

  const take = (Block, count) => {
    const block = new Block(buffer, offset, count);

    offset += block.byteLength;

    return block;
  };

  const atlas = header.atlas ?? 0;
  const positions = take(Float32Array, header.corners * 3);
  const indices = take(Uint32Array, header.indices);
  const spots = atlas ? take(Float32Array, header.corners * 2) : null;
  const normals = Float32Array.from(take(Int16Array, header.corners * 3), n => n / FULL);
  const owners = take(Uint16Array, header.corners);
  const light = header.baked ? take(Uint8Array, header.corners) : null;
  const maps = header.baked && atlas ? take(Uint8Array, atlas * atlas * 4) : null;
  const surfaces = header.surfaces.map(Surface.fromJSON);

  return { positions, normals, owners, indices, surfaces, stamp: header.stamp, spots, atlas, light, maps, baked: header.baked ?? null };
}

function headerOf(mesh) {
  const text = JSON.stringify({
    format: FORMAT,
    stamp: mesh.stamp,
    corners: mesh.corners,
    indices: mesh.indices.length,
    surfaces: mesh.surfaces,
    atlas: mesh.atlas,
    baked: mesh.baked
  });

  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(SPACE);

  padded.set(bytes);

  return padded;
}
