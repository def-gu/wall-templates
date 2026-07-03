import { SHAPES } from "./shape-tool.mjs";
import { buildShapeVertices, closestPointOnSegment, rotatedBoxExtents, norm360 } from "./geometry.mjs";
import { isTemplateMode, WT } from "./state.mjs";

const MODULE_ID = "wall-templates";
const rad = (deg) => (deg * Math.PI) / 180;
const PREVIEW_COLOR = 0xff6400;

// Порог привязки к стенам в пикселях = доля клетки из настройки (общий и для snapTemplate,
// и для snapRegular).
const snapThreshold = () => canvas.dimensions.size * game.settings.get(MODULE_ID, "snapDistance");

// Ближайшая точка на каком-либо отрезке существующей стены; null — если ничего ближе порога.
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

// Привязка ШАБЛОНА к стенам: жёсткий сдвиг всей фигуры одним вектором — берём вершину,
// которая ближе всего к какой-либо стене, и двигаем весь набор так, чтобы она легла на
// стену. Форма не искажается, зазор у точки контакта исчезает.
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

// Параметры формы в координатах сцены по двум точкам протяжки. place "center": origin —
// центр, destination задаёт радиус; place "box": origin/destination — углы рамки в осях
// повёрнутой фигуры (квадрат приводится к равным сторонам); place "ray": спина — отрезок
// протяжки (направление и длина), ширина — из настройки в клетках.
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

// Вершины по текущему состоянию жеста. Обычная протяжка задаёт размеры; привязка к сетке —
// родной getSnappedPoint слоя (сам учитывает тоггл canvas.forceSnapVertices), shift её
// отключает. Зажатая правая кнопка (wtRotateBase) замораживает размеры, от курсора берётся
// только угол вокруг центра. Привязка шаблона к стенам срабатывает не здесь, а на
// отпускании (wtDrop), чтобы протяжка не дёргала фигуру.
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

// Правая кнопка посреди протяжки: замораживаем текущие размеры и переходим в поворот,
// отпускание правой возвращает растягивание. Луч не вращаем — его направление задаёт сама
// протяжка. Отпускание ловим на window: до PIXI правый up при зажатой левой не доходит.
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

// Тип стены берём от активного инструмента родной панели Foundry (тот же выбор, что и для
// обычного рисования) — отдельного списка типов в палитре больше нет. Логика повторяет
// штатную WallsLayer#getWallDataFromActiveTool.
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

// Стены из вершин: ребро i (вершина i -> i+1) пропускается, если выключено; вырожденные
// (нулевой длины после округления) отбрасываются. У открытой дуги замыкающего ребра нет.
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
  // Привязка шаблона срабатывает только сейчас, на отпускании: сдвигаем фигуру целиком к
  // ближайшей стене, устраняя зазор, не меняя её размер.
  let { verts, closed } = gestureVertices(I, event);
  if (game.settings.get(MODULE_ID, "snapTemplate")) verts = snapTemplateTranslate(verts);
  const data = wallData(verts, closed);
  I.wtGfx?.destroy();
  I.wtGfx = null;
  // Угол, накрученный правой кнопкой, сохраняется как обычная настройка поворота.
  if (I.wtRotation !== game.settings.get(MODULE_ID, "rotation")) {
    await game.settings.set(MODULE_ID, "rotation", I.wtRotation);
    if (WT.palette?.rendered) WT.palette.render();
  }
  if (!data.length) return;
  // Слияние коллинеарных делает глобальный хук createWall (main.mjs) — общий путь и для
  // шаблонов, и для обычного рисования. Здесь просто создаём стены формы.
  await canvas.scene.createEmbeddedDocuments("Wall", data);
}

function wtCancel(event) {
  const I = event.interactionData;
  I.wtActive = false;
  I.wtRotateBase = null;
  I.wtGfx?.destroy();
  I.wtGfx = null;
}

// «Это режим шаблонов» — открыта палитра, не выключен перехват И выбран какой-либо инструмент
// рисования стен (не «Выделение»): тип стены берётся от него, а на «Выделении» рисование не
// перехватываем — так само собой работает выделение стен.
const templateDrag = () => isTemplateMode()
  && game.settings.get(MODULE_ID, "interceptTemplates")
  && game.activeTool !== "select";

// «Рисование поверх стен»: включён тоггл, активна группа стен и выбран инструмент рисования
// (не «Выделение»). На «Выделении» выключено — там выделение/настройка стен работает как обычно.
const drawOverActive = () => game.settings.get(MODULE_ID, "drawOver")
  && ui.controls?.control?.name === "walls"
  && game.activeTool !== "select";

// Перехват рисования слоя стен: пока активен режим форм — наши обработчики, иначе родные.
// Признак «это наша протяжка» дальше по жесту — флаг wtActive в interactionData, поэтому
// закрытие палитры/выключение перехвата посреди протяжки не ломает её завершение.
//
// Привязку ОБЫЧНОГО рисования к ближайшей точке стены даём через getSnappedPoint слоя: ядро
// зовёт его для обоих концов стены при протяжке. Подтягиваем точку на ближайшую точку отрезка
// существующей стены — но только вне режима шаблонов (у шаблонов своя привязка, сдвигом всей
// фигуры) и при включённом тоггле. Снап садится на любую точку стены, а не только на вершины.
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
  // Сброс _dragRight не даёт менеджеру мыши увести жест в правый drag (панорамирование) и
  // оставляет протяжку левой кнопки живой — приём ядра (DrawingsLayer._onClickRight).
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

// «Рисование поверх стен». Реализуем через право управления плейсаблом, а не подмену
// обработчиков: пока режим активен, у стены _canControl=false — её MIM не перехватывает
// клик/протяжку и (ядро останавливает событие только при разрешённом клике) пропускает его
// к слою, который и рисует новую стену. Право наведения не трогаем — подсветка стены и
// инструмент «Выделение» (там режим выключен) работают как обычно.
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
