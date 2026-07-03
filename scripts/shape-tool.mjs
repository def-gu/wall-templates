// Реестр форм. Палитра строится итерацией по нему, поэтому новая форма — запись здесь.
// kind определяет редактор в превью: "edged" — рёбра (поворот + выключение граней),
// "arc" — дуга (сложность + вырез + поворот; делается следующим шагом).
// place — модель установки на холсте (шаг 3): "box" — рамкой, "center" — от центра.
// `build()` появится на шаге рисования.

export const SHAPES = {};

export function registerShape(id, data) {
  SHAPES[id] = { id, build: null, ...data };
  return SHAPES[id];
}

registerShape("circle",    { order: 0, kind: "arc",   place: "center" });
registerShape("ellipse",   { order: 1, kind: "arc",   place: "box" });
registerShape("square",    { order: 2, kind: "edged", place: "box" });
registerShape("rectangle", { order: 3, kind: "edged", place: "box" });
registerShape("polygon",   { order: 4, kind: "edged", place: "center" });
registerShape("ray",        { order: 5, kind: "edged", place: "ray" }); // луч: направление от протяжки, ширина из настройки
