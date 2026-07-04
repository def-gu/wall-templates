// The shape registry. The palette is built by iterating over it, so a new shape is an
// entry here. kind picks the preview editor: "edged" — edges (rotation + disabling
// sides), "arc" — an arc (complexity + gap + rotation).
// place is the canvas placement model: "box" — by frame, "center" — from the center,
// "ray" — by drag.

export const SHAPES = {};

export function registerShape(id, data) {
  SHAPES[id] = { id, ...data };
  return SHAPES[id];
}

registerShape("circle",    { order: 0, kind: "arc",   place: "center" });
registerShape("ellipse",   { order: 1, kind: "arc",   place: "box" });
registerShape("square",    { order: 2, kind: "edged", place: "box" });
registerShape("rectangle", { order: 3, kind: "edged", place: "box" });
registerShape("polygon",   { order: 4, kind: "edged", place: "center" });
registerShape("ray",        { order: 5, kind: "edged", place: "ray" }); // ray: direction from the drag, width from the setting
