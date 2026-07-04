const MODULE_ID = "wall-templates";
const MWE = "monks-wall-enhancement";
const QD = "quick-doors";

const moduleOn = (id) => game.modules.get(id)?.active === true;
// The live tool of the active walls control group (when it is the open one) — MWE/Foundry
// keep their toggle state there and read .active right during a drag.
const wallTool = (name) => (ui.controls?.control?.name === "walls" ? ui.controls.control.tools?.[name] : null);
const setToolActive = (name, on) => { const t = wallTool(name); if (t) t.active = on; };

// Registry of "external" toggles that we gather in one window while removing the
// duplicate buttons from the stock panel. Each entry says where to read/write the state
// and which button to hide. hideTool === null — leave the button alone (nothing replaces
// its action). Order = display order.
export const EXTERNAL = [
  {
    id: "forceSnapVertices",
    hideTool: "snap",
    source: "foundry",
    available: () => !!canvas && !canvas.grid?.isGridless,
    get: () => !!canvas?.forceSnapVertices,
    set: (v) => { if (canvas) canvas.forceSnapVertices = v; }
  },
  {
    id: "quickdoors",
    hideTool: "quickdoors",
    source: QD,
    available: () => moduleOn(QD),
    get: () => !!ui.controls?.quickDoors,
    set: (v) => { if (ui.controls) ui.controls.quickDoors = v; setToolActive("quickdoors", v); }
  },
  {
    // MWE toggle state lives only in the button's .active and resets to the default on
    // every panel re-preparation — so we mirror it into our own setting and re-apply it
    // on render.
    id: "dragtogether", tool: "toggledragtogether", setting: "x_dragtogether",
    hideTool: "toggledragtogether", source: MWE,
    available: () => moduleOn(MWE) && game.settings.get(MWE, "show-drag-points-together"),
    get: () => game.settings.get(MODULE_ID, "x_dragtogether"),
    set: (v) => { game.settings.set(MODULE_ID, "x_dragtogether", v); setToolActive("toggledragtogether", v); }
  },
  {
    id: "drawwall", tool: "toggledrawwall", setting: "x_drawwall",
    hideTool: "toggledrawwall", source: MWE,
    available: () => moduleOn(MWE),
    get: () => game.settings.get(MODULE_ID, "x_drawwall"),
    set: (v) => { game.settings.set(MODULE_ID, "x_drawwall", v); setToolActive("toggledrawwall", v); }
  },
  {
    // Wall visibility: write the MWE setting (its source of truth) and apply to the layer
    // right away, since the setting has no onChange — MWE reads it when the layer redraws.
    id: "togglewalls", hideTool: "togglewalls", source: MWE,
    available: () => moduleOn(MWE),
    get: () => game.settings.get(MWE, "wallsDisplayToggle"),
    set: (v) => {
      game.settings.set(MWE, "wallsDisplayToggle", v);
      if (canvas?.walls?.objects) canvas.walls.objects.visible = v && game.user.isGM;
    }
  }
];

export const availableExternals = () => EXTERNAL.filter((e) => { try { return e.available(); } catch { return false; } });

// Buttons we simply hide without offering a toggle: we replace their action with ours.
// joinwallpoints (MWE "join points") — replaced by our merge; snaptowall (MWE "snap to
// point") — replaced by our snapRegular snapping (draw.mjs).
const HIDE_ONLY = [
  { hideTool: "joinwallpoints", available: () => moduleOn(MWE) },
  { hideTool: "snaptowall", available: () => moduleOn(MWE) }
];

// A panel tool = <li><button data-tool=…></li>. Hide the <li> itself, otherwise the
// empty button container leaves a hole in the tool column.
const hideToolLi = (html, name) =>
  html.querySelector(`[data-tool="${name}"]`)?.closest("li")?.style.setProperty("display", "none");

// On every walls panel render: re-apply MWE toggle .active from our settings and hide
// the duplicate buttons. Done in renderSceneControls (after all getSceneControlButtons),
// so the hook registration order of other modules does not matter. (The "draw over" mode
// is implemented by patching the wall placeable in draw.mjs and needs no setup here.)
export function applyControlTweaks(application) {
  if (application?.control?.name !== "walls") return;
  const html = application.element;
  if (!html) return;
  for (const e of availableExternals()) {
    if (e.tool) setToolActive(e.tool, e.get()); // restore our state over the MWE default
    if (e.hideTool) hideToolLi(html, e.hideTool);
  }
  for (const h of HIDE_ONLY) if (h.available()) hideToolLi(html, h.hideTool);
}
