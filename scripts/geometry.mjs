// Чистые функции построения вершин. Точка — {x, y}; единицы задаёт вызывающий
// (пиксели сцены при рисовании, пиксели viewBox при превью). rotation — в радианах.
// База −90°: при rotation 0 первая вершина смотрит ВВЕРХ (для любого n), а не вправо —
// иначе «вершину сверху» приходилось ловить вращением вручную.

export function regularPolygon({ cx, cy, r, sides, rotation = 0 }) {
  const n = Math.max(3, Math.round(sides));
  const verts = [];
  for (let i = 0; i < n; i++) {
    const a = rotation - Math.PI / 2 + (i * 2 * Math.PI) / n;
    verts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return verts;
}

// Прямоугольник от центра: hw/hh — полуширина/полувысота, rotation — поворот в радианах.
// Квадрат = частный случай hw === hh. Порядок вершин — по контуру (для рёбер).
export function rectangleVerts({ cx, cy, hw, hh, rotation = 0 }) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos
  }));
}

// Точки вдоль эллипса (круг = частный случай rx === ry), ломаной из `segments` звеньев.
// Вырез [gapStart, gapStart+gapSize] (в параметре θ, радианы) НЕ строится. rotation
// поворачивает всю фигуру вместе с вырезом. Возвращает {verts, closed}: closed=true —
// замкнутый контур (gapSize<=0); иначе открытая дуга. `segments` — звенья ПОЛНОЙ фигуры,
// для дуги берётся пропорциональная доля (это и есть «сложность» = число стен).
export function ellipsePoints({ cx, cy, rx, ry, rotation = 0, segments, gapStart = 0, gapSize = 0 }) {
  const seg = Math.max(3, Math.round(segments));
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const at = (theta) => {
    const lx = rx * Math.cos(theta);
    const ly = ry * Math.sin(theta);
    return { x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos };
  };
  const TWO_PI = 2 * Math.PI;

  if (gapSize <= 0) {
    const verts = [];
    for (let i = 0; i < seg; i++) verts.push(at((i / seg) * TWO_PI));
    return { verts, closed: true };
  }

  const span = TWO_PI - gapSize;
  const pieces = Math.max(1, Math.round(seg * (span / TWO_PI)));
  const start = gapStart + gapSize;
  const verts = [];
  for (let i = 0; i <= pieces; i++) verts.push(at(start + (span * i) / pieces));
  return { verts, closed: false };
}

// Ближайшая точка отрезка AB к точке P (проекция с зажимом параметра в [0,1]).
export function closestPointOnSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  return { x: a.x + t * abx, y: a.y + t * aby };
}

export function distToSegment(p, a, b) {
  const c = closestPointOnSegment(p, a, b);
  return Math.hypot(p.x - c.x, p.y - c.y);
}

// Единый построитель вершин формы по параметрам — общий для превью палитры (фикс.
// размеры) и рисования на сцене (размеры из протяжки). p: {cx, cy, rotation(рад), mirror,
// sides, segments, и размер: r для круга/многоугольника, hw/hh для прямоугольных/эллипса}.
export function buildShapeVertices(shape, p) {
  let verts;
  if (shape === "polygon") verts = regularPolygon({ cx: p.cx, cy: p.cy, r: p.r, sides: p.sides, rotation: p.rotation });
  else if (shape === "square" || shape === "rectangle" || shape === "ray") verts = rectangleVerts({ cx: p.cx, cy: p.cy, hw: p.hw, hh: p.hh, rotation: p.rotation });
  else if (shape === "circle") verts = ellipsePoints({ cx: p.cx, cy: p.cy, rx: p.r, ry: p.r, rotation: p.rotation, segments: p.segments, gapSize: 0 }).verts;
  else verts = ellipsePoints({ cx: p.cx, cy: p.cy, rx: p.hw, ry: p.hh, rotation: p.rotation, segments: p.segments, gapSize: 0 }).verts; // ellipse
  return p.mirror ? verts.map((v) => ({ x: 2 * p.cx - v.x, y: v.y })) : verts;
}

// Список вершин -> строка для атрибута points у <polygon>/<polyline>.
export function toPointsAttr(verts) {
  return verts.map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).join(" ");
}
