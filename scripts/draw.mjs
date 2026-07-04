import { SHAPES } from "./shape-tool.mjs";
import { buildShapeVertices, closestPointOnSegment, rotatedBoxExtents, norm360 } from "./geometry.mjs";
import { isTemplateMode, WT } from "./state.mjs";

const MODULE_ID = "wall-templates";
const rad = (deg) => (deg * Math.PI) / 180;
const PREVIEW_COLOR = 0xff6400;

// Wall snap threshold in pixels = cell fraction from the setting (shared by snapTemplate
// and snapRegular).
const snapThreshold = () => canvas.dimensions.size * game.settings.get(MODULE_ID, "snapDistance");

// Closest point on any existing wall segment; null if nothing is within the threshold.
function nearestWallPoint(p) {
  const thr = snapThreshold();
  let best = null, bestD = thr;
  for (const w of canvas.walls.placeables) {
    const c = w.document.c;
    if (p.x < Math.min(c[0], c[2]) - thr || p.x > Math.max(c[0], c[2]) + thr) continue;
    if (p.y < Math.min(c[1], c[3]) - thr || p.y > Math.max(c[1], c[3]) + thr) continue;
    const q = closestPointOnSegment(p, { x: c[0], y: c[1] }, { x: c[2], y: c[3] });
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) { bestD = d; best = q; }
  }
  return best;
}

// Template-to-wall snapping: a rigid shift of the whole shape by one vector — take the
// vertex closest to any wall and move the whole set so that it lands on the wall.
// The shape is not distorted, the gap at the contact point disappears.
function snapTemplateTranslate(verts) {
  let best = null, bestD = snapThreshold();
  for (const v of verts) {
    const q = nearestWallPoint(v);
    if (!q) continue;
    const d = Math.hypot(v.x - q.x, v.y - q.y);
    if (d < bestD) { bestD = d; best = { dx: q.x - v.x, dy: q.y - v.y }; }
  }
  if (!best) return verts;
  return verts.map((v) => ({ x: v.x + best.dx, y: v.y + best.dy }));
}

// Shape parameters in scene coordinates from the two drag points. place "center":
// origin is the center, destination sets the radius; place "box": origin/destination
// are frame corners in the rotated shape's axes (a square is forced to equal sides);
// place "ray": the spine is the drag segment (direction and length), the width comes
// from the setting in cells.
function shapeParams(o, d, rotationDeg) {
  const shape = game.settings.get(MODULE_ID, "activeShape");
  const params = {
    rotation: rad(rotationDeg),
    mirror: game.settings.get(MODULE_ID, "mirror"),
    sides: game.settings.get(MODULE_ID, "polygonSides"),
    segments: game.settings.get(MODULE_ID, "arcSegments"),
    gapStart: rad(game.settings.get(MODULE_ID, "gapStart")),
    gapSize: rad(game.settings.get(MODULE_ID, "gapSize"))
  };
  const place = SHAPES[shape]?.place ?? "center";
  if (place === "ray") {
    params.cx = (o.x + d.x) / 2;
    params.cy = (o.y + d.y) / 2;
    params.hw = Math.hypot(d.x - o.x, d.y - o.y) / 2;
    params.hh = (game.settings.get(MODULE_ID, "rayWidth") * canvas.grid.size) / 2;
    params.rotation = Math.atan2(d.y - o.y, d.x - o.x);
  } else if (place === "center") {
    params.cx = o.x;
    params.cy = o.y;
    params.r = Math.hypot(d.x - o.x, d.y - o.y);
  } else {
    Object.assign(params, rotatedBoxExtents(o, d, params.rotation));
    if (shape === "square") {
      const m = Math.max(params.hw, params.hh);
      params.hw = m;
      params.hh = m;
    }
  }
  return { shape, params };
}

// Vertices for the current gesture state. A plain drag sets the dimensions; grid snapping
// is the layer's native getSnappedPoint (it honors the canvas.forceSnapVertices toggle),
// shift disables it. A held right button (wtRotateBase) freezes the dimensions and only
// the angle around the center is taken from the cursor. Template-to-wall snapping fires
// not here but on release (wtDrop), so the drag does not jerk the shape around.
function gestureVertices(I, event) {
  const base = I.wtRotateBase;
  if (base) {
    const delta = Math.atan2(I.destination.y - base.params.cy, I.destination.x - base.params.cx) - base.angle0;
    I.wtRotation = norm360(base.rot0 + (delta * 180) / Math.PI);
    return buildShapeVertices(base.shape, { ...base.params, rotation: base.params.rotation + delta });
  }
  let o = I.wtOrigin;
  let d = I.destination;
  if (!event.shiftKey) {
    o = canvas.walls.getSnappedPoint(o);
    d = canvas.walls.getSnappedPoint(d);
  }
  const { shape, params } = shapeParams(o, d, I.wtRotation);
  I.wtShape = shape;
  I.wtParams = params;
  return buildShapeVertices(shape, params);
}

// Right button mid-drag: freeze the current dimensions and switch to rotation; releasing
// the right button returns to stretching. The ray is not rotated — its direction is set
// by the drag itself. The release is caught on window: with the left button held, the
// right-button up never reaches PIXI.
function wtRotateStart(I) {
  if (I.wtRotateBase || !I.wtParams) return;
  if (SHAPES[I.wtShape]?.place === "ray") return;
  I.wtRotateBase = {
    shape: I.wtShape,
    params: { ...I.wtParams },
    angle0: Math.atan2(I.destination.y - I.wtParams.cy, I.destination.x - I.wtParams.cx),
    rot0: I.wtRotation
  };
  const end = (ev) => {
    if (ev.button !== 2) return;
    window.removeEventListener("mouseup", end, true);
    I.wtRotateBase = null;
  };
  window.addEventListener("mouseup", end, true);
}

// The wall type comes from the active tool of the native Foundry panel (the same choice
// as for regular drawing) — the palette no longer has its own type list. The logic
// mirrors the stock WallsLayer#getWallDataFromActiveTool.
function activeWallData() {
  const S = CONST.WALL_SENSE_TYPES;
  const wall = { light: S.NORMAL, sight: S.NORMAL, sound: S.NORMAL, move: S.NORMAL };
  switch (game.activeTool) {
    case "invisible": wall.sight = wall.light = wall.sound = S.NONE; break;
    case "terrain": wall.sight = wall.light = wall.sound = S.LIMITED; break;
    case "ethereal": wall.move = wall.sound = S.NONE; break;
    case "doors": wall.door = CONST.WALL_DOOR_TYPES.DOOR; break;
    case "secret": wall.door = CONST.WALL_DOOR_TYPES.SECRET; break;
    case "window": {
      const d = canvas.dimensions.distance;
      wall.sight = wall.light = S.PROXIMITY;
      wall.threshold = { light: 2 * d, sight: 2 * d, attenuation: true };
      break;
    }
  }
  return wall;
}

// Walls from vertices: edge i (vertex i -> i+1) is skipped when disabled; degenerate
// edges (zero length after rounding) are dropped. An open arc has no closing edge.
function wallData(verts, closed) {
  const wall = activeWallData();
  const disabled = new Set(game.settings.get(MODULE_ID, "disabledEdges"));
  const n = verts.length;
  const count = closed ? n : n - 1;
  const out = [];
  for (let i = 0; i < count; i++) {
    if (disabled.has(i)) continue;
    const a = verts[i], b = verts[(i + 1) % n];
    const c = [Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y)];
    if (c[0] === c[2] && c[1] === c[3]) continue;
    out.push({ c, ...wall });
  }
  return out;
}

function drawPreview(gfx, verts, closed) {
  const disabled = new Set(game.settings.get(MODULE_ID, "disabledEdges"));
  gfx.clear();
  gfx.lineStyle({ width: 4, color: PREVIEW_COLOR, alpha: 0.9 });
  const n = verts.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    if (disabled.has(i)) continue;
    const a = verts[i], b = verts[(i + 1) % n];
    gfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
  }
}

function wtStart(event) {
  const I = event.interactionData;
  this.clearPreviewContainer();
  I.wtActive = true;
  I.wtOrigin = { x: I.origin.x, y: I.origin.y };
  I.wtRotation = game.settings.get(MODULE_ID, "rotation");
  I.wtRotateBase = null;
  I.wtGfx = this.preview.addChild(new PIXI.Graphics());
}

function wtMove(event) {
  const I = event.interactionData;
  if (!I.wtActive || !I.wtGfx) return;
  const { verts, closed } = gestureVertices(I, event);
  drawPreview(I.wtGfx, verts, closed);
}

async function wtDrop(event) {
  const I = event.interactionData;
  if (!I.wtActive) return;
  I.wtActive = false;
  I.wtRotateBase = null;
  // Template snapping fires only now, on release: shift the whole shape toward the
  // nearest wall, removing the gap without changing its size.
  let { verts, closed } = gestureVertices(I, event);
  if (game.settings.get(MODULE_ID, "snapTemplate")) verts = snapTemplateTranslate(verts);
  const data = wallData(verts, closed);
  I.wtGfx?.destroy();
  I.wtGfx = null;
  // The angle accumulated with the right button is stored as the regular rotation setting.
  if (I.wtRotation !== game.settings.get(MODULE_ID, "rotation")) {
    await game.settings.set(MODULE_ID, "rotation", I.wtRotation);
    if (WT.palette?.rendered) WT.palette.render();
  }
  if (!data.length) return;
  // Collinear merging is done by the global createWall hook (main.mjs) — a path shared
  // by templates and regular drawing. Here we just create the shape's walls.
  await canvas.scene.createEmbeddedDocuments("Wall", data);
}

function wtCancel(event) {
  const I = event.interactionData;
  I.wtActive = false;
  I.wtRotateBase = null;
  I.wtGfx?.destroy();
  I.wtGfx = null;
}

// "Template mode is on" — the palette is open, interception is not disabled AND some
// wall-drawing tool is selected (not Select): the wall type comes from it, and on
// Select the drawing is not intercepted — so wall selection just works by itself.
const templateDrag = () => isTemplateMode()
  && game.settings.get(MODULE_ID, "interceptTemplates")
  && game.activeTool !== "select";

// "Draw over walls": the toggle is on, the walls control group is active and a drawing
// tool is selected (not Select). Disabled on Select — wall selection/configuration works
// there as usual.
const drawOverActive = () => game.settings.get(MODULE_ID, "drawOver")
  && ui.controls?.control?.name === "walls"
  && game.activeTool !== "select";

// Interception of the walls layer drawing: while shape mode is active — our handlers,
// otherwise the native ones. Further along the gesture, "this is our drag" is the
// wtActive flag in interactionData, so closing the palette or disabling interception
// mid-drag does not break its completion.
//
// Regular-drawing snapping to the nearest wall point goes through the layer's
// getSnappedPoint: core calls it for both wall endpoints during a drag. The point is
// pulled to the closest point of an existing wall segment — but only outside template
// mode (templates have their own snapping, by shifting the whole shape) and with the
// toggle on. The snap lands on any point of a wall, not just on vertices.
export function installDrawHandlers() {
  const layerClass = CONFIG.Canvas.layers.walls?.layerClass ?? foundry.canvas.layers.WallsLayer;
  const proto = layerClass.prototype;
  if (proto._wtPatched) return;
  proto._wtPatched = true;

  const orig = {
    start: proto._onDragLeftStart, move: proto._onDragLeftMove,
    drop: proto._onDragLeftDrop, cancel: proto._onDragLeftCancel,
    clickRight: proto._onClickRight, snap: proto.getSnappedPoint
  };
  proto._onDragLeftStart = function (event) {
    return templateDrag() ? wtStart.call(this, event) : orig.start.call(this, event);
  };
  proto._onDragLeftMove = function (event) {
    return event.interactionData?.wtActive ? wtMove.call(this, event) : orig.move.call(this, event);
  };
  proto._onDragLeftDrop = function (event) {
    return event.interactionData?.wtActive ? wtDrop.call(this, event) : orig.drop.call(this, event);
  };
  proto._onDragLeftCancel = function (event) {
    return event.interactionData?.wtActive ? wtCancel.call(this, event) : orig.cancel.call(this, event);
  };
  // Clearing _dragRight keeps the mouse manager from turning the gesture into a right
  // drag (panning) and keeps the left-button drag alive — a core trick
  // (DrawingsLayer._onClickRight).
  proto._onClickRight = function (event) {
    const I = event.interactionData;
    if (!I?.wtActive) return orig.clickRight.call(this, event);
    canvas.mouseInteractionManager._dragRight = false;
    wtRotateStart(I);
  };
  proto.getSnappedPoint = function (point) {
    const snapped = orig.snap.call(this, point);
    if (!isTemplateMode() && game.settings.get(MODULE_ID, "snapRegular")) {
      const near = nearestWallPoint(snapped);
      if (near) return { x: Math.round(near.x), y: Math.round(near.y) };
    }
    return snapped;
  };

  installDrawOverHandlers();
}

// "Draw over walls". Implemented through the placeable's control permission rather than
// handler replacement: while the mode is active, a wall has _canControl=false — its MIM
// does not capture the click/drag and (core stops the event only on a permitted click)
// lets it through to the layer, which draws the new wall. The hover permission is left
// alone — wall highlighting and the Select tool (the mode is off there) work as usual.
function installDrawOverHandlers() {
  const wallClass = CONFIG.Wall?.objectClass ?? foundry.canvas.placeables.Wall;
  const wp = wallClass?.prototype;
  if (!wp || wp._wtDrawOverPatched) return;
  wp._wtDrawOverPatched = true;

  const origCanControl = wp._canControl;
  wp._canControl = function (user, event) {
    if (drawOverActive()) return false;
    return origCanControl.call(this, user, event);
  };
}
