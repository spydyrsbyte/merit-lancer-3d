/*
  The PixiJS backend receives the host's 3D classes instead of importing Pixi.
  It builds scene objects in Pixi coordinates and can redraw a figure after a
  pose or material change. Pattern coordinates and decal projections stay
  attached to their surfaces and carrying pieces. Generated geometries stay
  out of Pixi 3D's shared atlas so replacing them works on WebGPU.

  The root belongs to this plugin. Destroy it with its children, geometry and
  materials, or call close(). clear() removes and destroys all figure objects.

  Each material is drawn by Pixi 3D's own metal and roughness lighting, with lacquer
  as its clear coat and clear surfaces as transmission. Its quality (see
  quality.js) decides how patterns are drawn and whether glows shine on what is
  around them. What belongs to the view, as the surroundings, shadows, tone and
  resolution, comes from pixiView(quality), for whoever owns the view to apply.

  A mesh which was baked (see bake/baker.js) gives Pixi 3D its contact as an
  occlusion texture, laid on by its atlas: far shadow and near creases mixed into
  one, as the WebGL backend mixes them. It needs Pixi's Texture class, and is made
  once for each mesh, and left off clear materials, whose far side shows
  through. At contact points there is no texture, since Pixi 3D has no
  light for each corner.

  Wear and grime are drawn by wearBit (see wear.js) from the same maps, whole or at
  half their size, unless paint is off or the material has neither. Spray paint
  is drawn by sprayBit (see spray.js) from the coat of each piece, under the wear,
  in every step; its texture is made again when the coat changes.

  Contact live adds Pixi 3D's own screen-space occlusion on top, which also darkens
  where separate pieces meet, and glow bloom its bloom. Both are effects of the
  view, so pixiView gives their settings under effects, for whoever owns the view to
  make them from @pixi/3d/extras.
*/

import { channels, PATTERNS } from "../../paint/material.js";
import { Quality } from "../quality.js";
import { subtract } from "../../space/vector.js";
import { decalBack } from "../decals.js";
import { decalBit, PixiDecals } from "./decals.js";
import { patternBit } from "./patterns.js";
import { sprayBit } from "./spray.js";
import { wearBit } from "./wear.js";

function pixiVector([x, y, z]) {
  return [x, z, -y];
}

export function figureMeshes(figure) {
  const groups = [];

  for (const piece of figure.pieces) {
    const mesh = piece.mesh;
    const surfaces = new Map();

    for (let index = 0; index < mesh.indices.length; index += 3) {
      const corners = Array.from(mesh.indices.subarray(index, index + 3));
      const surface = mesh.owners[corners[0]];

      if (corners.some(corner => mesh.owners[corner] !== surface)) {
        throw new Error("CSG mesh triangle spans multiple surfaces.");
      }

      if (!surfaces.has(surface)) {
        const face = mesh.surfaces[surface];
        const name = piece.materialOf(face.material);
        const group = { name, material: figure.material(name), face, surface, piece, positions: [], normals: [], local: [], facing: [], spots: [] };

        surfaces.set(surface, group);
        groups.push(group);
      }

      const group = surfaces.get(surface);

      if (piece.world.flipped) corners.reverse();

      for (const corner of corners) {
        const point = mesh.point(corner);
        const normal = mesh.normal(corner);

        group.positions.push(...pixiVector(piece.world.point(point)));
        group.normals.push(...pixiVector(piece.world.normal(normal)));
        group.local.push(...group.face.local(point), 0);
        group.facing.push(...group.face.turn.inverse.apply(normal), 0);
        group.spots.push(...mesh.spots ? mesh.spot(corner) : [0, 0]);
      }
    }
  }

  return groups.map(group => ({
    ...group,
    positions: new Float32Array(group.positions),
    normals: new Float32Array(group.normals),
    local: new Float32Array(group.local),
    facing: new Float32Array(group.facing),
    spots: new Float32Array(group.spots)
  }));
}

const SKY = { skyColor: 0x7a94b3, groundColor: 0x383533, intensity: 1 };
const COAT_ROUGHNESS = 0.06;

const SHADOWS = {
  sharp: { shadowQuality: "ultra", shadowFilter: "pcf-high" },
  live: { shadowQuality: "high", shadowFilter: "pcf" },
  soft: { shadowQuality: "medium", shadowFilter: "pcf-high" }
};

const SSAO = { radius: 1.5, intensity: 0.8, power: 1.5, samples: 16 };
const BLOOM = { threshold: 0.9, intensity: 0.8, levels: 5 };
const OCCLUSION_STRENGTH = 1;

export function pixiView(quality = new Quality(), pixelRatio = 1) {
  const shadows = SHADOWS[quality.shadows];

  return {
    environment: { ...SKY },
    toneMapping: "aces",
    resolution: quality.resolution * pixelRatio,
    composite: true,
    castShadows: Boolean(shadows),
    ...shadows ?? {},
    effects: {
      ssao: quality.contact === "live" ? { ...SSAO } : null,
      bloom: quality.glow === "bloom" ? { ...BLOOM } : null
    }
  };
}

const SOFT = { small: 0.12, baked: 0.08, live: 0.08 };

export function occlusionBytes(mesh) {
  const bytes = new Uint8Array(mesh.maps.length);

  for (let at = 0; at < bytes.length; at += 4) {
    const value = Math.round(mesh.maps[at] * (1 - 0.6 + 0.6 * mesh.maps[at + 2] / 255));

    bytes.set([value, value, value, 255], at);
  }

  return bytes;
}

export function materialOptions(material) {
  const options = { metallic: material.metal, roughness: Math.max(material.rough, 0.04), doubleSided: true, extraBits: [patternBit] };

  if (material.lacquer > 0) options.clearcoat = { factor: material.lacquer, roughness: COAT_ROUGHNESS };
  if (material.clear > 0) options.transmission = { factor: material.clear };

  return options;
}

function patternData(group, figure, shine, quality) {
  const { material, face, piece } = group;
  const axes = [[face.mirrored ? -1 : 1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const directions = axes.map(axis => pixiVector(piece.world.direction(face.turn.apply(axis))).map(value => value / piece.world.size));
  const colors = material.colors.map(color => channels(color).map(channel => channel / 255));

  const values = {
    csgFirst: colors[0], csgSecond: colors[1], csgThird: colors[2],
    csgAxisX: directions[0], csgAxisY: directions[1], csgAxisZ: directions[2],
    csgPattern: quality.patterns === "flat" ? 0 : PATTERNS.indexOf(material.pattern),
    csgSize: Math.pow(2, Math.round(Math.log2(material.size) * 255 / 8) * 8 / 255) * face.zoom,
    csgAngle: face.angle * Math.PI / 180,
    csgBump: quality.patterns === "bumped" ? Math.round(material.bump * 255) / 255 : 0,
    csgBright: Math.round(material.glow * 255) / 255,
    csgGlow: [0, 0, 0, 0],
    csgBrightGlow: [0, 0, 0, 0]
  };

  const pieceIndex = figure.pieces.indexOf(piece);

  for (let index = 0; index < 8; index++) {
    const light = figure.spotlights[index];

    values[`csgMiddle${index}`] = light && shine ? [...light.middle, light.reach] : [0, 0, 0, 0];
    values[`csgHalf${index}`] = light ? [...light.half, 0] : [0, 0, 0, 0];
    values[`csgTurn${index}`] = light ? light.turn.numbers : [0, 0, 0, 1];
    values[`csgShine${index}`] = light ? [...light.color, light.strength] : [0, 0, 0, 0];

    if (light && light.piece === pieceIndex && group.surface >= light.first && group.surface <= light.last) {
      const glow = light.bright ? values.csgBrightGlow : values.csgGlow;

      for (let channel = 0; channel < 3; channel++) glow[channel] += light.color[channel] * light.strength;
      glow[3] += light.strength;
    }
  }

  return values;
}

export class PixiPlugin {
  #classes;
  #figures = new Map();
  #textures = new Map();
  #coats = new Map();
  #closed = false;

  constructor(classes) {
    const { Container3D, Geometry3D, Material3D, Mesh3D } = classes;

    if (![Container3D, Geometry3D, Material3D, Mesh3D].every(value => typeof value === "function")) {
      throw new TypeError("PixiPlugin requires Container3D, Geometry3D, Material3D and Mesh3D.");
    }

    this.#classes = classes;
    this.root = new Container3D();
    this.decals = new PixiDecals(classes.Texture);
    this.quality = new Quality();
    this.shine = true;
    this.calls = 0;
    this.root.on("destroyed", () => this.close());
  }

  draw(figure) {
    if (this.#closed) throw new Error("The PixiJS plugin is closed.");

    const { Container3D, Geometry3D, Material3D, Mesh3D } = this.#classes;
    const groups = figureMeshes(figure);
    const decals = figure.decals.filter(place => place.decal.art).map(place => {
      const entry = this.decals.entry(figure, place);

      if (entry.error) throw entry.error;
      if (!entry.texture) throw new Error("Prepare PixiJS decal textures before drawing the figure.");

      return { place, texture: entry.texture };
    });
    const next = new Container3D();

    try {
      for (const group of groups) {
        const mesh = group.piece.mesh;
        const occlusion = group.material.clear > 0.5 ? null : this.#occlusionOf(mesh);
        const maps = this.#mapsOf(mesh, group.material);
        const spray = this.#sprayOf(figure, group.piece);
        const options = materialOptions(group.material);
        const extra = occlusion ? { occlusionTexture: occlusion, occlusionStrength: OCCLUSION_STRENGTH } : {};
        const bits = [...options.extraBits, ...spray ? [sprayBit] : [], ...maps ? [wearBit] : []];
        const textures = { ...spray ? { csgSpray: spray } : {}, ...maps ? { csgMaps: maps } : {} };
        const material = new Material3D({ ...options, ...extra, extraBits: bits, ...spray || maps ? { textures } : {} });
        let geometry;

        try {
          Object.assign(material.data, patternData(group, figure, this.shine && this.quality.glow !== "off", this.quality));

          if (maps) Object.assign(material.data, { csgWear: group.material.wear, csgGrime: group.material.grime, csgSoft: SOFT[this.quality.paint] });
          const uvs = occlusion || maps || spray ? { uvs: group.spots } : {};

          geometry = new Geometry3D({ dynamic: true, positions: group.positions, normals: group.normals, colors: group.facing, colors1: group.local, ...uvs });
          next.addChild(new Mesh3D({ geometry, material }));
        } catch (error) {
          geometry?.destroy();
          material.destroy();
          throw error;
        }
      }

      for (const { place, texture } of decals) {
        const back = decalBack(place);
        const own = groups.filter(group => group.piece === place.piece);
        const positions = own.flatMap(group => Array.from(group.positions));
        const normals = own.flatMap(group => Array.from(group.normals));
        const local = [];
        const facing = [];

        for (let index = 0; index < positions.length; index += 3) {
          const point = [positions[index], -positions[index + 2], positions[index + 1]];
          const normal = [normals[index], -normals[index + 2], normals[index + 1]];

          local.push(...back.direction(subtract(point, place.world.origin)), 0);
          facing.push(...back.direction(normal), 0);
        }

        if (!positions.length) continue;

        const material = new Material3D({ alphaMode: "blend", doubleSided: true, roughness: 0.75, extraBits: [decalBit], textures: { csgDecal: texture } });
        let geometry;

        try {
          Object.assign(material.data, {
            csgDecalSize: place.decal.size,
            csgOpacity: place.decal.opacity,
            csgWear: place.decal.wear,
            csgGlow: place.decal.glow ? 1 : 0
          });
          geometry = new Geometry3D({ dynamic: true, positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(facing), colors1: new Float32Array(local) });
          next.addChild(new Mesh3D({ geometry, material, castShadow: false }));
        } catch (error) {
          geometry?.destroy();
          material.destroy();
          throw error;
        }
      }
    } catch (error) {
      next.destroy({ children: true, geometry: true, material: true });
      throw error;
    }

    const previous = this.#figures.get(figure);

    this.#figures.set(figure, next);
    this.root.addChild(next);
    if (previous) previous.destroy({ children: true, geometry: true, material: true });
    this.#dropCoats();
    this.calls = next.children.length;

    return this.root;
  }

  clear() {
    for (const figure of this.#figures.values()) figure.destroy({ children: true, geometry: true, material: true });
    this.#figures.clear();
    this.#dropCoats();
  }

  #occlusionOf(mesh) {
    if (!mesh.maps || this.quality.contact === "points") return null;

    return this.#texture(mesh, "occlusion", () => occlusionBytes(mesh), mesh.atlas);
  }

  #mapsOf(mesh, material) {
    const { paint } = this.quality;

    if (!mesh.maps || paint === "off" || material.clear > 0.5 || material.wear + material.grime <= 0) return null;
    if (paint === "small") return this.#texture(mesh, "small", () => mesh.smallMaps, mesh.atlas / 2);

    return this.#texture(mesh, "maps", () => mesh.maps, mesh.atlas);
  }

  #sprayOf(figure, piece) {
    const Texture = this.#classes.Texture;
    const coat = Texture ? figure.coatOf(piece) : null;

    if (!coat) return null;

    const known = this.#coats.get(coat);

    if (known?.version === coat.version) {
      known.figures.add(figure);

      return known.texture;
    }

    const texture = Texture.from({ resource: coat.bytes, width: coat.size, height: coat.size, format: "rgba8unorm", alphaMode: "no-premultiply-alpha" }, true);

    this.#coats.set(coat, { texture, version: coat.version, figures: new Set([figure]), old: [...known?.old ?? [], ...known ? [known.texture] : []] });

    return texture;
  }

  #dropCoats() {
    const drawn = new Set(this.#figures.keys());

    for (const [coat, known] of this.#coats) {
      for (const texture of known.old) texture.destroy(true);

      known.old = [];

      for (const figure of known.figures) if (!drawn.has(figure)) known.figures.delete(figure);

      if (known.figures.size) continue;

      known.texture.destroy(true);
      this.#coats.delete(coat);
    }
  }

  #texture(mesh, kind, bytes, size) {
    const Texture = this.#classes.Texture;

    if (!Texture) return null;
    if (!this.#textures.has(mesh)) this.#textures.set(mesh, new Map());

    const known = this.#textures.get(mesh);

    if (!known.has(kind)) known.set(kind, Texture.from({ resource: bytes(), width: size, height: size, format: "rgba8unorm", alphaMode: "no-premultiply-alpha" }, true));

    return known.get(kind);
  }

  close() {
    if (this.#closed) return;

    this.clear();

    for (const known of this.#textures.values()) {
      for (const texture of known.values()) texture.destroy(true);
    }

    this.#textures.clear();
    this.decals.close();
    this.#closed = true;
    this.root.destroy();
  }
}
