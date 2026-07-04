import { SHAPES } from "./shape-tool.mjs";
import { buildShapeVertices, distToSegment, norm360 } from "./geometry.mjs";

const MODULE_ID = "wall-templates";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

// Preview geometry in viewBox coordinates (64×64).
const PREVIEW = { cx: 32, cy: 32, box: 64 };
const round = (n) => Number(n.toFixed(2));
const rad = (deg) => (deg * Math.PI) / 180;

// Shape vertices for the preview. The dimensions are fixed and chosen so that rotated
// extreme points stay inside the viewBox (distance from the center < 32). mirror flips
// the shape horizontally; edges are numbered by vertex index and are not renumbered on
// mirroring, so the set of disabled edges stays valid.
function shapeVerts(shape, rotationRad, mirror, sides, segments) {
  const base = { cx: PREVIEW.cx, cy: PREVIEW.cy, rotation: rotationRad, mirror, sides, segments };
  if (SHAPES[shape]?.kind === "arc") {
    base.gapStart = rad(game.settings.get(MODULE_ID, "gapStart"));
    base.gapSize = rad(game.settings.get(MODULE_ID, "gapSize"));
  }
  if (shape === "square") return buildShapeVertices(shape, { ...base, hw: 20, hh: 20 });
  if (shape === "rectangle") return buildShapeVertices(shape, { ...base, hw: 24, hh: 14 });
  if (shape === "ellipse") return buildShapeVertices(shape, { ...base, hw: 28, hh: 16 });
  if (shape === "ray") {
    const w = game.settings.get(MODULE_ID, "rayWidth");
    return buildShapeVertices(shape, { ...base, hw: 28, hh: Math.min(26, Math.max(3, w * 5)) });
  }
  return buildShapeVertices(shape, { ...base, r: 26 }); // circle / polygon
}

// The palette is a single window; while it is open, shape drawing mode is active (the
// drawing interception in draw.mjs checks exactly its visibility). The shape choice and
// parameters are written to client settings to survive re-rendering.
export class WallTemplatePalette extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wall-templates-palette",
    classes: ["wall-templates-palette"],
    tag: "div",
    window: { title: "WALLTEMPLATES.Palette.Title", minimizable: false, resizable: false },
    position: { width: 285, left: 120, top: 120 },
    actions: {
      rotate90: WallTemplatePalette.#onRotate90,
      mirror: WallTemplatePalette.#onMirror
    }
  };

  static PARTS = {
    body: { template: "modules/wall-templates/templates/palette.hbs" }
  };

  async _prepareContext() {
    const activeShape = game.settings.get(MODULE_ID, "activeShape");
    const byOrder = (a, b) => a.order - b.order;

    const rotation = game.settings.get(MODULE_ID, "rotation");
    const mirror = game.settings.get(MODULE_ID, "mirror");
    const sides = game.settings.get(MODULE_ID, "polygonSides");
    const segments = game.settings.get(MODULE_ID, "arcSegments");
    const gapSize = game.settings.get(MODULE_ID, "gapSize");
    const isArc = SHAPES[activeShape]?.kind === "arc";
    const { verts, closed } = shapeVerts(activeShape, rad(rotation), mirror, sides, segments);
    const disabled = new Set(game.settings.get(MODULE_ID, "disabledEdges"));
    const edgeCount = closed ? verts.length : verts.length - 1;

    return {
      shapes: Object.values(SHAPES).sort(byOrder).map((s) => ({
        id: s.id,
        label: game.i18n.localize(`WALLTEMPLATES.Shape.${s.id}`),
        active: s.id === activeShape
      })),
      rotation, mirror, sides, segments, gapSize,
      gapStart: game.settings.get(MODULE_ID, "gapStart"),
      showSides: activeShape === "polygon",
      showSegments: isArc,
      showGap: isArc,
      showWidth: activeShape === "ray",
      width: game.settings.get(MODULE_ID, "rayWidth"),
      // The ray's orientation is set by the drag; the circle's is meaningful only with a gap.
      canRotate: activeShape !== "ray" && (activeShape !== "circle" || gapSize > 0),
      edges: Array.from({ length: edgeCount }, (_, i) => {
        const v = verts[i], w = verts[(i + 1) % verts.length];
        return { i, x1: round(v.x), y1: round(v.y), x2: round(w.x), y2: round(w.y), disabled: disabled.has(i) };
      })
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;

    root.querySelector('select[name="shape"]')?.addEventListener("change", async (ev) => {
      await game.settings.set(MODULE_ID, "activeShape", ev.target.value);
      // The previous shape's parameters do not carry over: angle/mirror/edges are per shape.
      await game.settings.set(MODULE_ID, "disabledEdges", []);
      await game.settings.set(MODULE_ID, "rotation", 0);
      await game.settings.set(MODULE_ID, "mirror", false);
      this.render();
    });

    this.#bindNumber(root, "polygonSides", (v) => Math.clamp(Math.round(v) || 3, 3, 12), true);
    this.#bindNumber(root, "arcSegments", (v) => Math.clamp(Math.round(v) || 6, 6, 96), true);
    this.#bindNumber(root, "rotation", (v) => norm360(v));
    this.#bindNumber(root, "rayWidth", (v) => Math.clamp(v || 1, 0.5, 20));
    this.#bindNumber(root, "gapStart", (v) => norm360(v), true);
    this.#bindNumber(root, "gapSize", (v) => Math.clamp(Math.round(v) || 0, 0, 359), true);

    const svg = root.querySelector(".wt-preview");
    if (svg) {
      this.#wirePaint(svg);
      this.#wireRotate(svg);
    }
  }

  // resetEdges=true — on a segment count change the disabled ones are forgotten (indices shift).
  #bindNumber(root, name, sanitize, resetEdges = false) {
    root.querySelector(`input[name="${name}"]`)?.addEventListener("change", async (ev) => {
      await game.settings.set(MODULE_ID, name, sanitize(Number(ev.target.value)));
      if (resetEdges) await game.settings.set(MODULE_ID, "disabledEdges", []);
      this.render();
    });
  }

  // A click toggles the edge closest to the cursor (no need to aim at a thin line);
  // press and sweep to "paint" several in a row into one state (set by the first edge).
  // Edge coordinates are read from the DOM once on press — they do not change mid-stroke.
  #wirePaint(svg) {
    let active = false, target = false, set = null, edges = null;

    const toViewBox = (ev) => {
      const r = svg.getBoundingClientRect();
      return { x: ((ev.clientX - r.left) / r.width) * PREVIEW.box, y: ((ev.clientY - r.top) / r.height) * PREVIEW.box };
    };
    const readEdges = () => [...svg.querySelectorAll("[data-edge]")].map((g) => {
      const ln = g.querySelector(".wt-edge-hit");
      return {
        i: Number(g.dataset.edge),
        a: { x: +ln.getAttribute("x1"), y: +ln.getAttribute("y1") },
        b: { x: +ln.getAttribute("x2"), y: +ln.getAttribute("y2") }
      };
    });
    const nearest = (p) => {
      let bestI = null, bestD = Infinity;
      for (const e of edges) {
        const d = distToSegment(p, e.a, e.b);
        if (d < bestD) { bestD = d; bestI = e.i; }
      }
      return bestI;
    };
    const paint = (i) => {
      if (i === null) return;
      if (target) set.add(i);
      else set.delete(i);
      svg.querySelector(`[data-edge="${i}"]`)?.classList.toggle("off", target);
    };

    svg.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      edges = readEdges();
      const i = nearest(toViewBox(ev));
      if (i === null) return;
      active = true;
      set = new Set(game.settings.get(MODULE_ID, "disabledEdges"));
      target = !set.has(i);
      paint(i);
      svg.setPointerCapture(ev.pointerId);
    });
    svg.addEventListener("pointermove", (ev) => { if (active) paint(nearest(toViewBox(ev))); });

    const finish = async () => {
      if (!active) return;
      active = false;
      await game.settings.set(MODULE_ID, "disabledEdges", [...set].sort((a, b) => a - b));
      this.render();
    };
    svg.addEventListener("pointerup", finish);
    svg.addEventListener("pointercancel", finish);
  }

  // Holding the right button on the preview rotates the shape after the cursor around
  // the center; the angle is saved to the setting on release. During the gesture the
  // edges are redrawn from recomputed vertices: a CSS group rotation would not do, a
  // mirrored shape would rotate the opposite way (mirror is applied after rotation).
  #wireRotate(svg) {
    let rotating = false, rot0 = 0, angle0 = 0, value = 0;

    const angleAt = (ev) => {
      const r = svg.getBoundingClientRect();
      const x = ((ev.clientX - r.left) / r.width) * PREVIEW.box;
      const y = ((ev.clientY - r.top) / r.height) * PREVIEW.box;
      return Math.atan2(y - PREVIEW.cy, x - PREVIEW.cx);
    };
    const redraw = (deg) => {
      const shape = game.settings.get(MODULE_ID, "activeShape");
      const { verts } = shapeVerts(
        shape, rad(deg),
        game.settings.get(MODULE_ID, "mirror"),
        game.settings.get(MODULE_ID, "polygonSides"),
        game.settings.get(MODULE_ID, "arcSegments")
      );
      svg.querySelectorAll("[data-edge]").forEach((g) => {
        const i = Number(g.dataset.edge);
        const v = verts[i], w = verts[(i + 1) % verts.length];
        g.querySelectorAll("line").forEach((ln) => {
          ln.setAttribute("x1", round(v.x));
          ln.setAttribute("y1", round(v.y));
          ln.setAttribute("x2", round(w.x));
          ln.setAttribute("y2", round(w.y));
        });
      });
    };

    svg.addEventListener("contextmenu", (ev) => ev.preventDefault());
    svg.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 2) return;
      const shape = game.settings.get(MODULE_ID, "activeShape");
      if (shape === "ray" || (shape === "circle" && !game.settings.get(MODULE_ID, "gapSize"))) return;
      rotating = true;
      rot0 = value = game.settings.get(MODULE_ID, "rotation");
      angle0 = angleAt(ev);
      svg.setPointerCapture(ev.pointerId);
    });
    svg.addEventListener("pointermove", (ev) => {
      if (!rotating) return;
      value = norm360(rot0 + ((angleAt(ev) - angle0) * 180) / Math.PI);
      redraw(value);
    });
    const finish = async () => {
      if (!rotating) return;
      rotating = false;
      await game.settings.set(MODULE_ID, "rotation", value);
      this.render();
    };
    svg.addEventListener("pointerup", (ev) => { if (ev.button === 2) finish(); });
    svg.addEventListener("pointercancel", finish);
  }

  static async #onRotate90() {
    await game.settings.set(MODULE_ID, "rotation", norm360((game.settings.get(MODULE_ID, "rotation") || 0) + 90));
    this.render();
  }

  static async #onMirror() {
    await game.settings.set(MODULE_ID, "mirror", !game.settings.get(MODULE_ID, "mirror"));
    this.render();
  }
}
