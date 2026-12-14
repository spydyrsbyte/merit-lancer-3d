/*
  The character's frame and inventory pieces, paired with their editable 3D items.
  An inventory piece without a model item can acquire one when it is first edited.
  Inventory ownership remains separate from whether the piece is equipped.
*/

import { ID, kindOf } from "../module.js";
import { frameOf } from "../lancer/gear.js";

const SOURCE_KINDS = { mech_weapon: "weapon", mech_system: "system", weapon_mod: "mod", weapon: "weapon", system: "system", mod: "mod" };

export function characterPieces(actor, current) {
  if (!actor) return [{ key: current.id, item: current, source: null, kind: kindOf(current), name: current.name }];

  const models = actor.items.filter(item => kindOf(item));
  const frame = frameOf(actor);
  const mech = models.find(item => kindOf(item) === "mech" && item.system.mechdata.id === frame?.system.lid) ?? models.find(item => kindOf(item) === "mech");
  const used = new Set(mech ? [mech.id] : []);
  const result = mech ? [{ key: mech.id, item: mech, source: frame, kind: "mech", name: frame?.name ?? mech.name }] : [];

  for (const source of actor.items) {
    const kind = SOURCE_KINDS[source.type] ?? (source.type === "npc_feature" ? source.system.type === "Weapon" ? "weapon" : "system" : "");

    if (!kind) continue;

    const item = models.find(item => !used.has(item.id) && kindOf(item) === kind && item.getFlag(ID, "sourceItem") === source.id)
      ?? models.find(item => !used.has(item.id) && kindOf(item) === kind && !item.getFlag(ID, "sourceItem") && !item.getFlag(ID, "byHand") && item.system.mechdata.id === source.system.lid);

    if (item) used.add(item.id);

    result.push({ key: item?.id ?? `source:${source.id}`, item: item ?? null, source, kind, name: source.name });
  }

  for (const item of models.filter(item => !used.has(item.id))) result.push({ key: item.id, item, source: null, kind: kindOf(item), name: item.name });

  return result;
}
