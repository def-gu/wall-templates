import { SHAPES } from "./shape-tool.mjs";
import { buildShapeVertices, distToSegment } from "./geometry.mjs";

const MODULE_ID = "wall-templates";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

// Геометрия превью в координатах viewBox (64×64).
const PREVIEW = { cx: 32, cy: 32, box: 64 };
const round = (n) => Number(n.toFixed(2));
const rad = (deg) => (deg * Math.PI) / 180;
const norm360 = (deg) => (((Math.round(deg)) % 360) + 360) % 360;

// Вершины формы для превью. Размеры фиксированы и подобраны так, чтобы повёрнутые
// крайние точки не выходили за viewBox (расстояние от центра < 32). mirror отражает
// фигуру по горизонтали; рёбра нумеруются по индексу вершины и при отражении не
// перенумеровываются, поэтому набор выключенных граней остаётся корректным.
function shapeVerts(shape, rotationRad, mirror, sides, segments) {
  const base = { cx: PREVIEW.cx, cy: PREVIEW.cy, rotation: rotationRad, mirror, sides, segments };
  if (shape === "square") return buildShapeVertices(shape, { ...base, hw: 20, hh: 20 });
  if (shape === "rectangle") return buildShapeVertices(shape, { ...base, hw: 24, hh: 14 });
  if (shape === "ellipse") return buildShapeVertices(shape, { ...base, hw: 28, hh: 16 });
  if (shape === "ray") {
    const w = game.settings.get(MODULE_ID, "rayWidth");
    return buildShapeVertices(shape, { ...base, hw: 28, hh: Math.min(26, Math.max(3, w * 5)) });
  }
  return buildShapeVertices(shape, { ...base, r: 26 }); // circle / polygon
}

// Палитра — единственное окно; пока она открыта, активен режим рисования форм
// (перехват рисования в draw.mjs проверяет именно её видимость). Выбор и параметры
// формы пишутся в client-настройки, чтобы переживать перерисовку.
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
    const verts = shapeVerts(activeShape, rad(rotation), mirror, sides, segments);
    const disabled = new Set(game.settings.get(MODULE_ID, "disabledEdges"));

    return {
      shapes: Object.values(SHAPES).sort(byOrder).map((s) => ({
        id: s.id,
        label: game.i18n.localize(`WALLTEMPLATES.Shape.${s.id}`),
        active: s.id === activeShape
      })),
      rotation, mirror, sides, segments,
      showSides: activeShape === "polygon",
      showSegments: activeShape === "circle" || activeShape === "ellipse",
      showWidth: activeShape === "ray",
      width: game.settings.get(MODULE_ID, "rayWidth"),
      // у круга нет ориентации, у луча её задаёт протяжка — поворот/зеркало не нужны.
      canRotate: activeShape !== "circle" && activeShape !== "ray",
      edges: verts.map((v, i) => {
        const w = verts[(i + 1) % verts.length];
        return { i, x1: round(v.x), y1: round(v.y), x2: round(w.x), y2: round(w.y), disabled: disabled.has(i) };
      })
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;

    root.querySelector('select[name="shape"]')?.addEventListener("change", async (ev) => {
      await game.settings.set(MODULE_ID, "activeShape", ev.target.value);
      // Параметры предыдущей формы не переносим: угол/зеркало/грани — свои у каждой.
      await game.settings.set(MODULE_ID, "disabledEdges", []);
      await game.settings.set(MODULE_ID, "rotation", 0);
      await game.settings.set(MODULE_ID, "mirror", false);
      this.render();
    });

    this.#bindNumber(root, "polygonSides", (v) => Math.clamp(Math.round(v) || 3, 3, 12), true);
    this.#bindNumber(root, "arcSegments", (v) => Math.clamp(Math.round(v) || 6, 6, 96), true);
    this.#bindNumber(root, "rotation", (v) => norm360(v));
    this.#bindNumber(root, "rayWidth", (v) => Math.clamp(v || 1, 0.5, 20));

    const svg = root.querySelector(".wt-preview");
    if (svg) this.#wirePaint(svg);
  }

  // resetEdges=true — при смене числа сегментов забываем выключенные (индексы смещаются).
  #bindNumber(root, name, sanitize, resetEdges = false) {
    root.querySelector(`input[name="${name}"]`)?.addEventListener("change", async (ev) => {
      await game.settings.set(MODULE_ID, name, sanitize(Number(ev.target.value)));
      if (resetEdges) await game.settings.set(MODULE_ID, "disabledEdges", []);
      this.render();
    });
  }

  // Клик переключает БЛИЖАЙШУЮ к курсору грань (целиться в тонкую линию не нужно);
  // зажать и провести — «закрасить» подряд несколько в одно состояние (его задаёт первая
  // грань). Координаты рёбер читаем из DOM один раз на нажатии — в ходе мазка они не меняются.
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

  static async #onRotate90() {
    await game.settings.set(MODULE_ID, "rotation", norm360((game.settings.get(MODULE_ID, "rotation") || 0) + 90));
    this.render();
  }

  static async #onMirror() {
    await game.settings.set(MODULE_ID, "mirror", !game.settings.get(MODULE_ID, "mirror"));
    this.render();
  }
}
