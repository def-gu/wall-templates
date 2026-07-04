import { mergeCollinear, WALL_KINDS, DEFAULT_PRIORITIES } from "./merge.mjs";
import { EXTERNAL, availableExternals } from "./external.mjs";

const MODULE_ID = "wall-templates";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

// Our own global toggles (order = display order).
const OWNED = ["interceptTemplates", "snapTemplate", "drawOver", "snapRegular", "autoMerge"];

// The single wall tool settings window. Gathers in one place both our parameters and
// the toggles of stock Foundry / neighboring modules (see external.mjs), while hiding
// their duplicate buttons from the panel — to avoid interface sprawl. External toggles
// appear only when their source is available.
export class WallToolSettings extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wall-templates-settings",
    classes: ["wall-templates-settings"],
    tag: "div",
    window: { title: "WALLTEMPLATES.Settings.Title", minimizable: false, resizable: false },
    position: { width: 320, left: 120, top: 420 },
    actions: { mergeAll: WallToolSettings.#onMergeAll, priorities: WallToolSettings.#onPriorities }
  };

  static PARTS = {
    body: { template: "modules/wall-templates/templates/settings.hbs" }
  };

  async _prepareContext() {
    const label = (id) => game.i18n.localize(`WALLTEMPLATES.Settings.${id}`);
    const hint = (id) => game.i18n.localize(`WALLTEMPLATES.Settings.${id}Hint`);

    const owned = OWNED.map((id) => ({
      id, kind: "owned", label: label(id), hint: hint(id),
      checked: game.settings.get(MODULE_ID, id),
      help: id === "autoMerge" // "?" opens the wall type priority editor
    }));
    const external = availableExternals().map((e) => ({
      id: e.id, kind: "external", label: label(e.id), hint: hint(e.id),
      checked: !!e.get()
    }));
    const dist = game.settings.get(MODULE_ID, "snapDistance");
    return {
      toggles: [...owned, ...external],
      snapDistance: dist,
      snapDistanceLabel: dist.toFixed(2),
      snapDistanceText: label("snapDistance"),
      snapDistanceHint: hint("snapDistance")
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelectorAll('input[type="checkbox"][data-toggle]').forEach((box) => {
      box.addEventListener("change", (ev) => this.#onToggle(ev.target.dataset.toggle, ev.target.dataset.kind, ev.target.checked));
    });
    const slider = this.element.querySelector('input[name="snapDistance"]');
    const out = this.element.querySelector(".wt-slider-value");
    slider?.addEventListener("input", (ev) => { if (out) out.textContent = Number(ev.target.value).toFixed(2); });
    slider?.addEventListener("change", (ev) => game.settings.set(MODULE_ID, "snapDistance", Number(ev.target.value)));
  }

  #onToggle(id, kind, on) {
    if (kind === "external") {
      EXTERNAL.find((e) => e.id === id)?.set(on);
      return;
    }
    game.settings.set(MODULE_ID, id, on);
  }

  static async #onMergeAll() {
    const r = await mergeCollinear();
    ui.notifications.info(game.i18n.format("WALLTEMPLATES.Notify.Merged", { deleted: r.deleted, created: r.created }));
  }

  // The wall type priority editor (via the auto-merge "?"). Higher priority cuts lower
  // without questions; equal across different types — a contested segment (merge dialog).
  static async #onPriorities() {
    const cur = { ...DEFAULT_PRIORITIES, ...(game.settings.get(MODULE_ID, "priorities") ?? {}) };
    const rows = WALL_KINDS.map((k) =>
      `<div class="wt-prio-row"><span>${game.i18n.localize(`WALLTEMPLATES.Preset.${k}`)}</span>`
      + `<input type="number" name="${k}" value="${cur[k]}" step="1" min="0"></div>`).join("");
    const content = `<p>${game.i18n.localize("WALLTEMPLATES.Priority.Intro")}</p>${rows}`;
    let result;
    try {
      result = await foundry.applications.api.DialogV2.wait({
        window: { title: "WALLTEMPLATES.Priority.Title" },
        classes: ["wall-templates-priority"],
        content,
        rejectClose: false,
        buttons: [
          {
            action: "save", default: true, label: game.i18n.localize("WALLTEMPLATES.Priority.Save"),
            callback: (event, button, dialog) => {
              const out = {};
              dialog.element.querySelectorAll("input[name]").forEach((inp) => { out[inp.name] = Number(inp.value) || 0; });
              return out;
            }
          },
          { action: "reset", label: game.i18n.localize("WALLTEMPLATES.Priority.Reset") },
          { action: "cancel", label: game.i18n.localize("WALLTEMPLATES.Conflict.Cancel") }
        ]
      });
    } catch { return; }
    if (result === "reset") await game.settings.set(MODULE_ID, "priorities", { ...DEFAULT_PRIORITIES });
    else if (result && typeof result === "object") await game.settings.set(MODULE_ID, "priorities", result);
  }
}
