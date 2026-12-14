/* Loadout identity and model assignment must not create, delete or rename equipment. */
import test from "node:test";
import assert from "node:assert/strict";
import { equippedItems } from "../script/items/equipped.js";
import { characterPieces } from "../script/items/pieces.js";
import { forkDesign } from "../script/items/design-files.js";
import { Design } from "../script/designer/design.js";
import { ensureItems } from "../script/items/ensure.js";

function model(id, lid, source = "", hand = false) {
  return { id, name: id, type: "merit-lancer-3d.weapon", system: { mechdata: { id: lid, csgid: "old" } }, getFlag: (scope, key) => key === "sourceItem" ? source : hand };
}

test("repeated weapons pair by source, and inventory and hand-added models stay out of the loadout", () => {
  const first = { id: "one", name: "Rifle one", type: "mech_weapon", system: { lid: "rifle" } };
  const second = { id: "two", name: "Rifle two", type: "mech_weapon", system: { lid: "rifle" } };
  const extra = { id: "three", name: "Spare", type: "mech_weapon", system: { lid: "rifle" } };
  const actor = { type: "mech", items: [first, second, extra, model("b", "rifle", "two"), model("a", "rifle", "one"), model("spare", "rifle", "three"), model("hand", "rifle", "", true)], system: { loadout: { weapon_mounts: [{ slots: [{ weapon: { value: first } }, { weapon: { value: second } }] }] } } };

  assert.deepEqual(equippedItems(actor).map(({ item }) => item.id), ["a", "b"]);
  assert.ok(characterPieces(actor, actor.items[3]).some(piece => piece.name === "Spare"));

  actor.system.loadout.weapon_mounts[0].slots.push({ weapon: { value: extra } });
  assert.deepEqual(equippedItems(actor).map(({ item }) => item.id), ["a", "b", "spare"]);
});

test("assigning a different design preserves the equipped item's identity, kind, paint and mount", () => {
  const actor = {};
  const original = { key: "item", item: "item", name: "Actual rifle", lid: "rifle", kind: "weapon", at: "hand-left", csgid: "old", place: { size: 1.2, paint: { primary: "accent" } } };
  const design = new Design(actor, { gear: [structuredClone(original)] });

  design.useDesign("item", { csgid: "new", cid: "world" });

  assert.deepEqual(design.gear[0], { ...original, csgid: "new", cid: "world", privateDesign: false });
  design.useDesign("missing", { csgid: "random" });
  assert.equal(design.gear.length, 1);
});

test("a blocked swap leaves both equipment items on their existing mounts", () => {
  const design = new Design({}, { gear: [{ key: "one", at: "left" }, { key: "two", at: "right" }] });

  design.putOn("one", "right", { holder: "two", from: "left", fits: () => false });
  assert.deepEqual(design.gear.map(item => item.at), ["left", "right"]);
  design.putOn("one", "right", { holder: "two", from: "left", fits: () => true });
  assert.deepEqual(design.gear.map(item => item.at), ["right", "left"]);
});

test("importing a customization gives its shapes and animations private IDs and preserves credits", () => {
  const result = forkDesign("gun", [
    { id: "gun", revision: 8, name: "Custom gun", author: { ai: 0, name: "Artist" }, shapes: [{ use: "barrel", revision: 8 }], animations: { fire: "motion" } },
    { id: "barrel", revision: 8, author: { ai: 0 }, shapes: [{ use: "box" }] },
    { id: "motion", revision: 8, author: { ai: 0 }, plays: "fire", steps: [] }
  ]);
  const root = result.customization[result.csgid];

  assert.notEqual(result.csgid, "gun");
  assert.ok(result.customization[root.shapes[0].use]);
  assert.ok(result.customization[root.animations.fire]);
  assert.equal(root.author.name, "Artist");
  assert.equal(root.author.ai, 1);
  assert.equal(root.shapes[0].revision, 1);
});

test("synchronizing an unequipped inventory model keeps its customization until the source item is removed", async () => {
  const previous = globalThis.game;
  const user = { id: "test", active: true, isGM: true };
  const frame = { id: "frame", type: "frame", system: { lid: "mf_test" } };
  const mech = { id: "mech", type: "merit-lancer-3d.mech", system: { mechdata: { id: "mf_test" } } };
  const source = { id: "inventory", type: "mech_weapon", system: { lid: "rifle" } };
  const saved = model("custom", "rifle", source.id);
  const removed = [];
  const items = [frame, mech, source, saved];

  items.get = id => items.find(item => item.id === id);

  const actor = {
    type: "mech", items, system: { loadout: { frame: { value: frame } } },
    testUserPermission: () => true,
    deleteEmbeddedDocuments: async (type, ids) => removed.push(...ids),
    createEmbeddedDocuments: async () => assert.fail("No new model is needed"),
    updateEmbeddedDocuments: async () => assert.fail("No update is needed")
  };

  globalThis.game = { users: [user], user };

  try {
    assert.equal(await ensureItems(actor), false);
    assert.deepEqual(removed, []);

    items.splice(items.indexOf(source), 1);

    assert.equal(await ensureItems(actor), true);
    assert.deepEqual(removed, [saved.id]);
  } finally {
    globalThis.game = previous;
  }
});
