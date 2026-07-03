const MODULE_ID = "wall-templates";
const MWE = "monks-wall-enhancement";
const QD = "quick-doors";

const moduleOn = (id) => game.modules.get(id)?.active === true;
// Живой инструмент активной группы стен (если открыта именно она) — там MWE/Foundry держат
// состояние своих тогглов и читают .active прямо во время протяжки.
const wallTool = (name) => (ui.controls?.control?.name === "walls" ? ui.controls.control.tools?.[name] : null);
const setToolActive = (name, on) => { const t = wallTool(name); if (t) t.active = on; };

// Реестр «внешних» переключателей, которые мы собираем в одном окне и убираем дубли-кнопки
// из штатной панели. У каждого: откуда брать/куда писать состояние и какую кнопку прятать.
// hideTool === null — кнопку не трогаем (нечем заменить действие). Порядок = порядок показа.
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
    // Состояние MWE-тогглов живёт только в .active кнопки и сбрасывается на дефолт при каждой
    // переподготовке панели — поэтому дублируем его в свою настройку и переналиваем на рендере.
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
    // Видимость стен: пишем настройку MWE (его источник истины) и сразу применяем к слою,
    // т.к. у самой настройки нет onChange — MWE читает её при перерисовке слоя.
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

// Кнопки, которые просто прячем, не давая тоггла: их действие мы заменяем своим.
// joinwallpoints (MWE «соединение точек») — вместо него наше слияние; snaptowall (MWE
// «прикрепление к точке») — вместо него наша привязка snapRegular (draw.mjs).
const HIDE_ONLY = [
  { hideTool: "joinwallpoints", available: () => moduleOn(MWE) },
  { hideTool: "snaptowall", available: () => moduleOn(MWE) }
];

// Инструмент в панели = <li><button data-tool=…></li>. Прячем именно <li>, иначе пустой
// контейнер кнопки оставляет дыру в столбце инструментов.
const hideToolLi = (html, name) =>
  html.querySelector(`[data-tool="${name}"]`)?.closest("li")?.style.setProperty("display", "none");

// На каждом рендере панели стен: переналить .active MWE-тогглов из наших настроек и спрятать
// кнопки-дубли. Делаем в renderSceneControls (после всех getSceneControlButtons), поэтому
// порядок регистрации хуков других модулей не важен. (Режим «рисование поверх» реализован
// патчем плейсабла-стены в draw.mjs и настройки здесь не требует.)
export function applyControlTweaks(application) {
  if (application?.control?.name !== "walls") return;
  const html = application.element;
  if (!html) return;
  for (const e of availableExternals()) {
    if (e.tool) setToolActive(e.tool, e.get()); // вернуть наше состояние поверх дефолта MWE
    if (e.hideTool) hideToolLi(html, e.hideTool);
  }
  for (const h of HIDE_ONLY) if (h.available()) hideToolLi(html, h.hideTool);
}
