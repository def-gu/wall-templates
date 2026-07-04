// Pure vertex-building functions. A point is {x, y}; the units are the caller's
// (scene pixels when drawing, viewBox pixels in the preview). rotation is in radians.
// The −90° base: at rotation 0 the first vertex points up (for any n), not right —
// otherwise "vertex on top" had to be chased with manual rotation.

export function regularPolygon({ cx, cy, r, sides, rotation = 0 }) {
  const n = Math.max(3, Math.round(sides));
  const verts = [];
  for (let i = 0; i < n; i++) {
    const a = rotation - Math.PI / 2 + (i * 2 * Math.PI) / n;
    verts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return verts;
}

// Rectangle from the center: hw/hh are half-width/half-height, rotation in radians.
// A square is the special case hw === hh. Vertices are ordered along the outline (for edges).
export function rectangleVerts({ cx, cy, hw, hh, rotation = 0 }) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos
  }));
}

// Points along an ellipse (a circle is the special case rx === ry), as a polyline of
// `segments` links. The gap [gapStart, gapStart+gapSize] (in the θ parameter, radians)
// is NOT built. rotation turns the whole figure together with the gap. Returns
// {verts, closed}: closed=true — a closed outline (gapSize<=0); otherwise an open arc.
// `segments` counts the links of the full figure; an arc takes a proportional share
// (this is the "complexity" = the number of walls).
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

// The single shape vertex builder — shared by the palette preview (fixed dimensions)
// and scene drawing (dimensions from the drag). p: {cx, cy, rotation(rad), mirror,
// sides, segments, gapStart/gapSize(rad); size: r for circle/polygon, hw/hh for the
// rest}. closed=false — an open arc (circle/ellipse with a gap).
export function buildShapeVertices(shape, p) {
  let verts, closed = true;
  if (shape === "polygon") verts = regularPolygon({ cx: p.cx, cy: p.cy, r: p.r, sides: p.sides, rotation: p.rotation });
  else if (shape === "square" || shape === "rectangle" || shape === "ray") verts = rectangleVerts({ cx: p.cx, cy: p.cy, hw: p.hw, hh: p.hh, rotation: p.rotation });
  else {
    const rx = shape === "circle" ? p.r : p.hw;
    const ry = shape === "circle" ? p.r : p.hh;
    ({ verts, closed } = ellipsePoints({
      cx: p.cx, cy: p.cy, rx, ry, rotation: p.rotation, segments: p.segments,
      gapStart: p.gapStart ?? 0, gapSize: p.gapSize ?? 0
    }));
  }
  if (p.mirror) verts = verts.map((v) => ({ x: 2 * p.cx - v.x, y: v.y }));
  return { verts, closed };
}

// Frame half-sizes from the two drag corners in the rotated shape's local axes: the
// drag vector is rotated by −rotation, so the frame corner follows the cursor at any
// tilt; in world axes a rotated frame stretched unintuitively.
export function rotatedBoxExtents(o, d, rotation) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const dx = d.x - o.x;
  const dy = d.y - o.y;
  return {
    cx: (o.x + d.x) / 2,
    cy: (o.y + d.y) / 2,
    hw: Math.abs(dx * cos + dy * sin) / 2,
    hh: Math.abs(dy * cos - dx * sin) / 2
  };
}

export const norm360 = (deg) => ((Math.round(deg) % 360) + 360) % 360;

// Vertex list -> string for the points attribute of <polygon>/<polyline>.
export function toPointsAttr(verts) {
  return verts.map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).join(" ");
}
