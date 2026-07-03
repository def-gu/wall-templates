// `priority` живёт в самих данных пресета намеренно: merge выбирает победителя на
// спорном участке коллинеарных стен обобщённо (max priority), не зная конкретных
// типов. Поэтому новый тип стены — это запись здесь, а не правка логики слияния.
// Равные priority при разных типах => участок «спорный» (решает настройка/диалог).
//
// Поля в `wall` — это документ WallDocument. Значения чувств: CONST.WALL_SENSE_TYPES
// (NONE 0, LIMITED 10, NORMAL 20, PROXIMITY 30). move — CONST.WALL_MOVEMENT_TYPES (0|20).

export const PRESETS = {};

export function registerPreset(id, data) {
  PRESETS[id] = { id, ...data };
  return PRESETS[id];
}

registerPreset("normal",    { order: 0, icon: "fa-solid fa-grip-lines-vertical", priority: 10,  wall: { move: 20, sight: 20, sound: 20, light: 20 } });
registerPreset("terrain",   { order: 1, icon: "fa-solid fa-mound",               priority: 10,  wall: { move: 20, sight: 10, sound: 10, light: 20 } });
registerPreset("ethereal",  { order: 2, icon: "fa-solid fa-ghost",               priority: 10,  wall: { move: 0,  sight: 20, sound: 20, light: 20 } });
registerPreset("invisible", { order: 3, icon: "fa-solid fa-eye-slash",           priority: 10,  wall: { move: 20, sight: 0,  sound: 0,  light: 0  } });
registerPreset("door",      { order: 4, icon: "fa-solid fa-door-open",           priority: 100, wall: { move: 20, sight: 20, sound: 20, light: 20, door: 1 } });
registerPreset("window",    { order: 5, icon: "fa-solid fa-window-maximize",     priority: 100, wall: { move: 20, sight: 0,  sound: 0,  light: 0  } });
