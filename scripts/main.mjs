import { SHAPES, registerShape } from "./shape-tool.mjs";
import { WallTemplatePalette } from "./palette.mjs";
import { WallToolSettings } from "./settings-menu.mjs";
import { WT } from "./state.mjs";
import { installDrawHandlers } from "./draw.mjs";
import { mergeCollinear, DEFAULT_PRIORITIES } from "./merge.mjs";
import { applyControlTweaks } from "./external.mjs";

const MODULE_ID = "wall-templates";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "activeShape", {
    scope: "client", config: false, type: String, default: "polygon"
  });
  game.settings.register(MODULE_ID, "polygonSides", {
    scope: "client", config: false, type: Number, default: 6
  });
  game.settings.register(MODULE_ID, "rotation", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "disabledEdges", {
    scope: "client", config: false, type: Array, default: []
  });
  game.settings.register(MODULE_ID, "arcSegments", {
    scope: "client", config: false, type: Number, default: 24
  });
  game.settings.register(MODULE_ID, "gapStart", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "gapSize", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "mirror", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "rayWidth", {
    scope: "client", config: false, type: Number, default: 1
  });

  // Global wall-drawing parameters (they live in the "Wall tool settings" window).
  game.settings.register(MODULE_ID, "interceptTemplates", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "snapTemplate", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "snapRegular", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "autoMerge", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "drawOver", {
    scope: "client", config: false, type: Boolean, default: false
  });
  // Wall snap threshold in cell fractions, shared by snapTemplate and snapRegular.
  game.settings.register(MODULE_ID, "snapDistance", {
    scope: "client", config: false, type: Number, default: 0.2
  });
  // Wall type priorities for resolving collinear overlaps (higher cuts lower; equal
  // across different types => contested segment, dialog). Edited via the auto-merge "?".
  game.settings.register(MODULE_ID, "priorities", {
    scope: "client", config: false, type: Object, default: { ...DEFAULT_PRIORITIES }
  });

  // Mirrors of MWE toggle state: MWE resets the button .active to the default on every
  // panel re-preparation, so we keep the choice ourselves and re-apply it (external.mjs).
  // The defaults match MWE's.
  game.settings.register(MODULE_ID, "x_dragtogether", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "x_drawwall", {
    scope: "client", config: false, type: Boolean, default: false
  });

  game.modules.get(MODULE_ID).api = {
    SHAPES, registerShape, togglePalette, toggleSettings, mergeCollinear
  };
});

// The walls layer drawing interception is installed in setup: the layer class is in CONFIG by then.
Hooks.once("setup", () => installDrawHandlers());

Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  const walls = controls.walls;
  if (!walls) return;

  walls.tools["wt-open"] = {
    name: "wt-open",
    order: 100,
    title: "WALLTEMPLATES.Tool.Open",
    icon: "fa-solid fa-shapes",
    button: true,
    onChange: () => togglePalette()
  };
  walls.tools["wt-settings"] = {
    name: "wt-settings",
    order: 101,
    title: "WALLTEMPLATES.Tool.Settings",
    icon: "fa-solid fa-sliders",
    button: true,
    onChange: () => toggleSettings()
  };
});

// Hide the duplicate buttons (Foundry/MWE/quick-doors) and restore the saved MWE toggle
// state — after all modules have added their tools. If the settings window is open,
// refresh it too (the live toggle state may have changed during re-preparation).
Hooks.on("renderSceneControls", (application) => {
  applyControlTweaks(application);
  if (WT.settings?.rendered) WT.settings.render();
});

// Collinear auto-merge — global for all wall drawing (templates and regular alike).
// We listen for wall creation and consolidate collinear walls on the affected lines.
// Our own creations from the merge are marked wtSource:"merge" and skipped to avoid a loop.
let pendingSeeds = [];
let mergeTimer = null;
function scheduleMerge(c) {
  pendingSeeds.push(c);
  if (mergeTimer) return;
  mergeTimer = setTimeout(async () => {
    const seeds = pendingSeeds;
    pendingSeeds = [];
    mergeTimer = null;
    await mergeCollinear({ seeds });
  }, 50);
}
Hooks.on("createWall", (doc, options, userId) => {
  if (userId !== game.user?.id) return;
  // Undo/redo (ctrl+z/ctrl+y) is marked isUndo — do not merge, or undo recreates the
  // wall, we merge it again, the deletion lands in history — and it loops forever.
  if (options?.isUndo) return;
  if (options?.wtSource === "merge") return;
  if (!game.settings.get(MODULE_ID, "autoMerge")) return;
  scheduleMerge(doc.c);
});

// One palette per client; its visibility = shape drawing mode enabled (the same flag
// the drawing interception in draw.mjs checks through the shared WT).
function togglePalette() {
  WT.palette ??= new WallTemplatePalette();
  if (WT.palette.rendered) WT.palette.close();
  else WT.palette.render({ force: true });
}

// The global wall tool settings window, independent of the template palette.
function toggleSettings() {
  WT.settings ??= new WallToolSettings();
  if (WT.settings.rendered) WT.settings.close();
  else WT.settings.render({ force: true });
}
