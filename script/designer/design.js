/*
  A Design is a mech while the Mech Designer changes it: which frame it is built on,
  the colors and pose of that frame, its insignia, and its gear, each with the mount it
  is on and how it sits there. Nothing is written until it is saved, and every change
  can be undone, as in the Designer of merit-mech-workshop.

  The frame is the shape of the mech item, as JSON, with what this mech changed in it.
  The base is the same shape as it comes, from the world or the library, which is what
  "back to the color of the frame" goes back to.

  Gear is the active LANCER loadout, paired by source item and occurrence with its 3D
  items. A design assignment changes appearance and preserves the LANCER identity.
  Imported designs include private shapes and animations, staged until saving.

  Putting gear on a mount which holds something else trades places: what was there goes
  where the gear came from, if it fits there. Otherwise neither item is moved.

  Spray paint belongs to what it was sprayed on: the mech, or one piece of gear, and
  only while that shows the shape it was sprayed on (see items/types.js). A stroke
  sprayed on the preview is on a placement of the loadout, and is kept by whoever that
  placement is, on what it landed on inside of it.

  Its preview is the mech as it is now, built like a token builds it (see
  mechs/loadout.js), with the frame as it is here. Its library keeps what it bakes in
  the browser, as the tokens do, so what one baked the other finds.

  Saving writes the frame into the customization of the mech item, if it differs from
  the base, and each gear item as it is here.
*/

import { Disk, Figure, Library, Shelf } from "../../engine/shape-core/src/index.js";
import { entryOf } from "../items/catalog.js";
import { Finder } from "../items/finder.js";
import { gearOf } from "../lancer/gear.js";
import { equippedItems } from "../items/equipped.js";
import { gearItemsOf, mechItemOf } from "../mechs/assembly.js";
import { Loadout } from "../mechs/loadout.js";
import { ID, kindOf } from "../module.js";
import { replaceShapes } from "../sheets/workshop-host.js";

const PREVIEW_REVISION = 1e9;
const disk = new Disk(ID);

export class Design {
  #actor;
  #count = 0;
  #library = null;

  constructor(actor, values) {
    this.#actor = actor;

    Object.assign(this, values);
  }

  static async read(actor) {
    const mech = mechItemOf(actor);
    const items = [mech, ...gearItemsOf(actor)];
    const { csgid, cid, insignia, spray } = mech.system.mechdata;
    const frame = await new Finder(items).read(csgid);
    const base = await new Finder([]).read(csgid);

    const gear = equippedItems(actor).map(({ item, gear }) => ({
      key: item.id,
      item: item.id,
      lid: gear.lid,
      kind: kindOf(item),
      name: gear.name || item.name,
      csgid: item.system.mechdata.csgid,
      at: item.system.mechdata.at,
      cid: item.system.mechdata.cid ?? "",
      privateDesign: Boolean(item.getFlag(ID, "privateDesign")),
      place: { ...structuredClone(item.system.mechdata.place ?? {}), off: false },
      byHand: Boolean(item.getFlag(ID, "byHand")),
      spray: sprayOf(item.system.mechdata.spray)
    }));

    return new Design(actor, { csgid, cid, frame, base: base ?? structuredClone(frame), insignia: structuredClone(insignia ?? {}), spray: sprayOf(spray), gear });
  }

  get actor() {
    return this.#actor;
  }

  get state() {
    const { csgid, cid, frame, base, insignia, spray, gear } = this;

    return JSON.stringify({ csgid, cid, frame, base, insignia, spray, gear });
  }

  set state(text) {
    Object.assign(this, JSON.parse(text));
    this.#library = null;
  }

  get shown() {
    return this.gear.filter(one => !one.removed && !one.place?.off);
  }

  find(key) {
    return this.gear.find(one => one.key === key && !one.removed) ?? null;
  }

  get strokes() {
    const owners = [this, ...this.shown];

    return owners.flatMap(owner => strokesOf(owner).map(stroke => ({ stroke, owner: owner === this ? null : owner.key })));
  }

  addStrokes(strokes, { framePlacement, mounts }) {
    for (const stroke of strokes) {
      const [placement, ...inside] = stroke.on.split("/");
      const owner = placement === framePlacement ? this : this.find(mounts.find(mount => mount.placement === placement)?.item);

      if (!owner) continue;
      if (owner.spray.shape !== owner.csgid) owner.spray = { shape: owner.csgid, strokes: [] };

      owner.spray.strokes.push({ ...stroke, on: inside.join("/") });
    }
  }

  removeStrokes(ids) {
    const gone = new Set(ids);

    for (const owner of [this, ...this.gear]) owner.spray = { ...owner.spray, strokes: owner.spray.strokes.filter(stroke => !gone.has(stroke.id)) };
  }

  useDesign(key, entry, at = "") {
    const one = this.find(key);

    if (!one) return;

    one.csgid = entry.csgid;
    one.cid = entry.cid ?? "";
    one.privateDesign = Boolean(entry.customization);
    if (entry.customization) one.customization = structuredClone(entry.customization);
    if (at) one.at = at;

    this.#library = null;
  }

  putOn(key, at, { holder = null, from = "", fits = () => false } = {}) {
    const one = this.find(key);

    if (!one) return;

    if (holder && holder !== key) {
      const other = this.find(holder);

      if (!from || !fits(holder, from)) return;

      other.at = from;
    }

    one.at = at;
    one.place = { ...one.place, off: false };
  }

  async preview() {
    this.#library ??= await this.#makeLibrary();

    const { library, shelf } = this.#library;

    library.forget(this.frame.id);
    shelf.put({ ...structuredClone(this.frame), revision: PREVIEW_REVISION + ++this.#count });

    const loadout = new Loadout(library);
    const wanted = await this.#describe();
    const made = await loadout.shape(this.#actor.uuid, this.#actor.name, { csgid: this.csgid, insignia: this.insignia, spray: this.spray }, wanted);

    shelf.put(JSON.parse(JSON.stringify(made)));
    library.forget(made.id);

    const shape = await library.load(made.id);

    return { shape, library, figure: new Figure(shape), mounts: loadout.mounts, framePlacement: loadout.framePlacement, notes: [...loadout.notes, ...library.warnings], frame: library.find(this.csgid) };
  }

  async save() {
    const mech = mechItemOf(this.#actor);
    const before = mech.system.mechdata;
    const isOtherFrame = before.csgid !== this.csgid;
    const changed = JSON.stringify(this.frame) !== JSON.stringify(this.base);
    const more = { "system.mechdata.csgid": this.csgid, "system.mechdata.cid": this.cid, "system.mechdata.insignia": this.insignia, "system.mechdata.spray": this.spray };

    if (changed) await replaceShapes(mech, { [this.csgid]: this.frame }, { rebuild: isOtherFrame, more });
    else await mech.update({ [`system.customization.-=${this.csgid}`]: null, ...more, ...isOtherFrame ? { "system.mechdata.meshes": [] } : {} });

    const items = new Map(equippedItems(this.#actor).map(({ item }) => [item.id, item]));
    const updates = [];

    for (const one of this.gear) {
      const item = items.get(one.item);

      if (item) {
        const meshes = item.system.mechdata.csgid === one.csgid ? {} : { "system.mechdata.meshes": [] };

        updates.push({ _id: item.id, "system.mechdata.csgid": one.csgid, "system.mechdata.cid": one.cid, "system.mechdata.at": one.at, "system.mechdata.place": { ...one.place, off: false }, "system.mechdata.spray": one.spray, [`flags.${ID}.privateDesign`]: Boolean(one.privateDesign), ...one.customization ? { "system.customization": one.customization } : {}, ...meshes });
      }
    }

    if (updates.length) await this.#actor.updateEmbeddedDocuments("Item", updates);
  }

  async #makeLibrary() {
    const items = [mechItemOf(this.#actor), ...gearItemsOf(this.#actor)];
    const finder = await new Finder(items).prepare();
    const shelf = new Shelf();

    for (const one of this.gear) for (const json of Object.values(one.customization ?? {})) shelf.put(json);

    return { shelf, library: new Library([shelf, finder], disk) };
  }

  async #describe() {
    const lancer = gearOf(this.#actor);
    const described = [];

    for (const one of this.gear.filter(gear => !gear.removed)) {
      const index = lancer.findIndex(known => known.lid === one.lid);
      const known = index >= 0 && !one.byHand ? lancer.splice(index, 1)[0] : null;
      const entry = known ? null : await entryOf(one.csgid);

      described.push({
        item: one.key, lid: one.lid, csgid: one.csgid, at: one.at, place: one.place, spray: one.spray, kind: one.kind, name: one.name,
        size: known?.size ?? entry?.sizes?.[0] ?? "",
        weapon: known?.weapon ?? entry?.weapon ?? ""
      });
    }

    return described;
  }
}

function sprayOf(json) {
  return { shape: json?.shape ?? "", strokes: structuredClone(json?.strokes ?? []) };
}

function strokesOf({ csgid, spray }) {
  return spray.shape === csgid ? spray.strokes : [];
}
