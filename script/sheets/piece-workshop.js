/*
  A Workshop for every piece on the character. Each item keeps its own editor and
  immutable save host, so switching pieces retains unsaved work and its owner.
  Export packages the selected piece, even while editing one of its inner shapes.
*/

import { graphics } from "../graphics.js";
import { Workshop } from "../../engine/shape-workshop/src/workshop.js";
import { characterPieces } from "../items/pieces.js";
import { firstFor } from "../items/catalog.js";
import { readDesignFile } from "../items/design-files.js";
import { ID, say, typeOf } from "../module.js";
import { el } from "./dom.js";
import { WorkshopHost } from "./workshop-host.js";

export class PieceWorkshop {
  #item;
  #motion;
  #changed;
  #saved;
  #editors = new Map();
  #active = null;
  #controls;
  #stage;
  #busy = false;

  constructor(item, motion, changed, saved) {
    this.#item = item;
    this.#motion = motion;
    this.#changed = changed;
    this.#saved = saved;
    this.#controls = el("div", { className: "merit3d-piece-controls" });
    this.#stage = el("div", { className: "merit3d-workshop-stage" });
    this.element = el("div", { className: "merit3d-piece-workshop" }, this.#controls, this.#stage);
  }

  async open() {
    await this.choose(this.#item.id);
  }

  async choose(key) {
    if (this.#busy) return;

    this.#busy = true;

    for (const control of this.#controls.querySelectorAll("select, button")) control.disabled = true;

    try {
      const piece = characterPieces(this.#item.parent, this.#item).find(piece => piece.key === key);

      if (!piece) return;

      let item = piece.item;

      if (!item) {
        if (!piece.source.isOwner) throw new Error(say("Workshop.CannotEdit"));

        const design = await firstFor(piece.source.system.lid, piece.kind);
        [item] = await this.#item.parent.createEmbeddedDocuments("Item", [{ name: piece.name, type: typeOf(piece.kind), system: { mechdata: { id: piece.source.system.lid, csgid: design.csgid, cid: design.cid }, customization: {} }, flags: { [ID]: { sourceItem: piece.source.id } } }]);
      }

      if (!this.#editors.has(item.id)) {
        const box = el("div", { className: "merit3d-workshop-box", hidden: true });
        const host = new WorkshopHost(item, this.#motion, () => this.#marked(), this.#saved);
        const workshop = new Workshop(box, host);

        workshop.quality = graphics.quality;

        const editor = { item, host, workshop, box, root: item.system.mechdata.csgid };

        this.#editors.set(item.id, editor);
        this.#stage.append(box);
        await workshop.desk.openRules(await host.rules());

        const file = await host.fileOf(item.system.mechdata.csgid);

        if (file) await workshop.desk.open([file]);

        if (file && !item.getFlag(ID, "privateDesign")) {
          const picture = await workshop.desk.files.package(workshop.draft);
          const bytes = new TextEncoder().encode(JSON.stringify(picture));
          const design = await readDesignFile({ arrayBuffer: async () => bytes.buffer });

          workshop.session.close(workshop.draft);
          host.bindDesign(design);
          editor.root = design.csgid;
          await workshop.desk.open([await host.fileOf(design.csgid)]);
        }
      }

      this.#active = this.#editors.get(item.id);

      for (const editor of this.#editors.values()) editor.box.hidden = editor !== this.#active;

      this.#active.workshop.view.fit();
    } catch (error) {
      ui.notifications.error(error.message);
    } finally {
      this.#busy = false;
      this.#refresh();
    }
  }

  async canClose(force = false) {
    for (const { workshop, host } of this.#editors.values()) {
      if (!force && !await workshop.desk.closeAll()) return false;

      await host.saving;
    }

    return true;
  }

  close() {
    for (const { workshop } of this.#editors.values()) workshop.close();

    this.#editors.clear();
    this.#active = null;
  }

  #marked() {
    const dirty = [...this.#editors.values()].some(({ workshop }) => workshop.desk.unsaved.length || workshop.desk.unsavedAnimations.length);

    this.#changed(dirty, this.#active?.item.name ?? "");
  }

  #refresh() {
    const pieces = characterPieces(this.#item.parent, this.#item);

    this.#controls.replaceChildren(
      el("label", {}, el("span", { textContent: say("Workshop.Piece") }), el("select", { "data-piece-picker": "", disabled: this.#busy, onchange: event => this.choose(event.target.value) }, ...pieces.map(piece => el("option", { value: piece.key, selected: piece.key === this.#active?.item.id, textContent: piece.name })))),
      ...["png", "json"].map(kind => el("button", { type: "button", "data-export-piece": kind, disabled: !this.#active, onclick: () => this.#export(kind) }, say(kind === "png" ? "Workshop.ExportPng" : "Workshop.ExportJson")))
    );
    this.#marked();
  }

  async #export(kind) {
    if (!this.#active) return;

    try {
      const { root, workshop } = this.#active;
      const draft = workshop.session.find(root);

      if (!draft) throw new Error(say("Workshop.NoDesign"));

      await workshop.exportDesign(kind, draft);
    } catch (error) {
      ui.notifications.error(error.message);
    }
  }
}
