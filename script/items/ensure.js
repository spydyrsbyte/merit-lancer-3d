/*
  Keeps the items of the module on an actor in step with what it has in LANCER, so it
  is mostly automatic: a mech item for its frame, and a gear item for each weapon,
  system and mod, by their LANCER ids. Gear put on by hand in the Mech Designer is left
  alone.

  A missing one is made from the first shape which stands for it (see catalog.js). One
  whose LANCER item is gone is removed. A mech item which stands for another frame than
  the actor has now starts over, as its changes were for the other frame.

  Only the one user who looks after the actor does this, so it happens once.
*/

import { frameOf, gearOf, MECH_ACTORS } from "../lancer/gear.js";
import { gearItemsOf, mechItemOf, responsible } from "../mechs/assembly.js";
import { ID, typeOf } from "../module.js";
import { firstFor } from "./catalog.js";

const busy = new WeakSet();

export async function ensureItems(actor) {
  if (!actor || !MECH_ACTORS.has(actor.type) || busy.has(actor) || !responsible(actor)) return false;

  busy.add(actor);

  try {
    return await bringInStep(actor);
  } finally {
    busy.delete(actor);
  }
}

async function bringInStep(actor) {
  const frame = frameOf(actor);
  const lid = frame?.system?.lid ?? "";
  const mech = mechItemOf(actor);
  const wanted = gearOf(actor);
  const extra = gearItemsOf(actor).filter(item => !item.getFlag(ID, "byHand"));
  const missing = [];
  const linked = [];

  for (const gear of wanted) {
    const exact = gear.source ? extra.findIndex(item => item.getFlag(ID, "sourceItem") === gear.source && item.type === typeOf(gear.kind)) : -1;
    const index = exact >= 0 ? exact : extra.findIndex(item => !item.getFlag(ID, "sourceItem") && item.system.mechdata.id === gear.lid && item.type === typeOf(gear.kind));

    if (index >= 0) {
      const item = extra.splice(index, 1)[0];

      const changes = {};

      if (gear.source && !item.getFlag(ID, "sourceItem")) changes[`flags.${ID}.sourceItem`] = gear.source;
      if (item.system.mechdata.id !== gear.lid) changes["system.mechdata.id"] = gear.lid;
      if (Object.keys(changes).length) linked.push({ _id: item.id, ...changes });
    }
    else missing.push(gear);
  }

  const created = await Promise.all(missing.map(gear => itemFor(gear.lid, gear.kind, gear.name, gear.source)));
  const isOtherFrame = mech && mech.system.mechdata.id !== lid;

  if (!mech || isOtherFrame) created.unshift(await itemFor(lid, "mech", frame?.name ?? actor.name));

  const removed = [...extra.filter(item => !actor.items.get(item.getFlag(ID, "sourceItem"))).map(item => item.id), ...isOtherFrame ? [mech.id] : []];

  if (removed.length) await actor.deleteEmbeddedDocuments("Item", removed, { [ID]: { automatic: true } });
  if (created.length) await actor.createEmbeddedDocuments("Item", created, { [ID]: { automatic: true } });
  if (linked.length) await actor.updateEmbeddedDocuments("Item", linked, { [ID]: { automatic: true } });

  return removed.length > 0 || created.length > 0 || linked.length > 0;
}

async function itemFor(lid, kind, name, source = "") {
  const { name: found, csgid, cid } = await firstFor(lid, kind);

  return {
    name: name || found || kind,
    type: typeOf(kind),
    system: { mechdata: { id: lid, cid, csgid }, customization: {} },
    ...source ? { flags: { [ID]: { sourceItem: source } } } : {}
  };
}
