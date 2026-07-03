import { SHAPES, registerShape } from "./shape-tool.mjs";
import { WallTemplatePalette } from "./palette.mjs";
import { WallToolSettings } from "./settings-menu.mjs";
import { WT } from "./state.mjs";
import { installDrawHandlers } from "./draw.mjs";
import { mergeCollinear, DEFAULT_PRIORITIES } from "./merge.mjs";
import { applyControlTweaks } from "./external.mjs";

const MODULE_ID = "wall-templates";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "activeShape", {
    scope: "client", config: false, type: String, default: "polygon"
  });
  game.settings.register(MODULE_ID, "polygonSides", {
    scope: "client", config: false, type: Number, default: 6
  });
  game.settings.register(MODULE_ID, "rotation", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "disabledEdges", {
    scope: "client", config: false, type: Array, default: []
  });
  game.settings.register(MODULE_ID, "arcSegments", {
    scope: "client", config: false, type: Number, default: 24
  });
  game.settings.register(MODULE_ID, "gapStart", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "gapSize", {
    scope: "client", config: false, type: Number, default: 0
  });
  game.settings.register(MODULE_ID, "mirror", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "rayWidth", {
    scope: "client", config: false, type: Number, default: 1
  });

  // Глобальные параметры рисования стен (живут в окне «Настройки инструментов стен»).
  game.settings.register(MODULE_ID, "interceptTemplates", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "snapTemplate", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "snapRegular", {
    scope: "client", config: false, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "autoMerge", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "drawOver", {
    scope: "client", config: false, type: Boolean, default: false
  });
  // Порог привязки к стенам в долях клетки — общий для snapTemplate и snapRegular.
  game.settings.register(MODULE_ID, "snapDistance", {
    scope: "client", config: false, type: Number, default: 0.2
  });
  // Приоритеты типов стен для разрешения коллинеарных перекрытий (выше — режет ниже;
  // равные у разных типов => спорный участок, диалог). Редактируется по «?» у авто-слияния.
  game.settings.register(MODULE_ID, "priorities", {
    scope: "client", config: false, type: Object, default: { ...DEFAULT_PRIORITIES }
  });

  // Зеркала состояния MWE-тогглов: MWE сбрасывает .active кнопки на дефолт при каждой
  // переподготовке панели, поэтому храним выбор у себя и переналиваем (external.mjs).
  // Дефолты совпадают с дефолтами MWE.
  game.settings.register(MODULE_ID, "x_dragtogether", {
    scope: "client", config: false, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "x_drawwall", {
    scope: "client", config: false, type: Boolean, default: false
  });

  game.modules.get(MODULE_ID).api = {
    SHAPES, registerShape, togglePalette, toggleSettings, mergeCollinear
  };
});

// Перехват рисования слоя стен ставим в setup: класс слоя к этому моменту уже в CONFIG.
Hooks.once("setup", () => installDrawHandlers());

Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  const walls = controls.walls;
  if (!walls) return;

  walls.tools["wt-open"] = {
    name: "wt-open",
    order: 100,
    title: "WALLTEMPLATES.Tool.Open",
    icon: "fa-solid fa-shapes",
    button: true,
    onChange: () => togglePalette()
  };
  walls.tools["wt-settings"] = {
    name: "wt-settings",
    order: 101,
    title: "WALLTEMPLATES.Tool.Settings",
    icon: "fa-solid fa-sliders",
    button: true,
    onChange: () => toggleSettings()
  };
});

// Прячем кнопки-дубли (Foundry/MWE/quick-doors) и возвращаем сохранённое состояние
// MWE-тогглов — после того как все модули добавили свои инструменты. Если открыто окно
// настроек, обновляем и его (живое состояние тогглов могло поменяться при переподготовке).
Hooks.on("renderSceneControls", (application) => {
  applyControlTweaks(application);
  if (WT.settings?.rendered) WT.settings.render();
});

// Авто-слияние коллинеарных — глобально для ВСЕГО рисования стен (и шаблоны, и обычные).
// Слушаем создание стен и сводим коллинеарные на затронутых прямых. Свои же создания из
// слияния помечены wtSource:"merge" — их пропускаем, чтобы не зациклиться.
let pendingSeeds = [];
let mergeTimer = null;
function scheduleMerge(c) {
  pendingSeeds.push(c);
  if (mergeTimer) return;
  mergeTimer = setTimeout(async () => {
    const seeds = pendingSeeds;
    pendingSeeds = [];
    mergeTimer = null;
    await mergeCollinear({ seeds });
  }, 50);
}
Hooks.on("createWall", (doc, options, userId) => {
  if (userId !== game.user?.id) return;
  // Отмена/возврат (ctrl+z/ctrl+y) помечаются isUndo — НЕ сливаем, иначе undo пересоздаёт
  // стену, мы её снова сливаем, удаление падает в историю — и получается зацикливание.
  if (options?.isUndo) return;
  if (options?.wtSource === "merge") return;
  if (!game.settings.get(MODULE_ID, "autoMerge")) return;
  scheduleMerge(doc.c);
});

// Палитра одна на клиента; её видимость = включённый режим рисования форм (это же
// признак для перехвата рисования в draw.mjs через общий WT).
function togglePalette() {
  WT.palette ??= new WallTemplatePalette();
  if (WT.palette.rendered) WT.palette.close();
  else WT.palette.render({ force: true });
}

// Окно глобальных настроек инструментов стен — независимо от палитры шаблонов.
function toggleSettings() {
  WT.settings ??= new WallToolSettings();
  if (WT.settings.rendered) WT.settings.close();
  else WT.settings.render({ force: true });
}
