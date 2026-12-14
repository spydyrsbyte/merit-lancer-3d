/*
  Pairs each occurrence in the active LANCER loadout with its own 3D item.
  Repeated weapons remain separate. Legacy hand-added models are not equipment.
*/

import { gearOf } from "../lancer/gear.js";
import { ID, kindOf } from "../module.js";

export function equippedItems(actor) {
  const available = actor.items.filter(item => kindOf(item) && kindOf(item) !== "mech" && !item.getFlag(ID, "byHand"));

  return gearOf(actor).flatMap(gear => {
    const exact = gear.source ? available.findIndex(item => item.getFlag(ID, "sourceItem") === gear.source && kindOf(item) === gear.kind) : -1;
    const index = exact >= 0 ? exact : available.findIndex(item => !item.getFlag(ID, "sourceItem") && kindOf(item) === gear.kind && item.system.mechdata.id === gear.lid);

    if (index < 0) return [];

    return [{ item: available.splice(index, 1)[0], gear }];
  });
}
