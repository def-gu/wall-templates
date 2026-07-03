// Авто-слияние коллинеарных стен. Идея (sweep по 1D): стены одной прямой проецируем в
// интервалы по t вдоль направления прямой и разрешаем перекрытия по ПРИОРИТЕТУ типа:
//   - на участке побеждает тип с наибольшим приоритетом, ниже-приоритетные вырезаются
//     (дверь/окно (100) над обычной стеной (10) => проём/окно, стена делится);
//   - одинаковый тип с перекрытием объединяется (убирается дубликат/нахлёст);
//   - РАВНЫЙ максимум у РАЗНЫХ типов => участок спорный (конфликт): тип не угадываем,
//     а спрашиваем у пользователя (диалог), и его выбор кладём на участок.
// Итог сверяем с исходными: совпавшие по [интервал+тип] оставляем, прочие — пересоздаём.
// Чистые функции (planGroup/priorityOf/sweep/интервалы) тестируются вне Foundry.

const MODULE_ID = "wall-templates";
const EPS = 1.0; // допуск в пикселях (координаты стен не целые)
const PROXIMITY = 30; // CONST.WALL_SENSE_TYPES.PROXIMITY — признак окна

// Все распознаваемые типы и их приоритеты по умолчанию. Двери/окна выше обычных стен —
// поэтому над стеной они режут проём/окно без вопросов; обычные стены между собой равны,
// двери/окна между собой равны — там и возникает спорная ситуация (диалог). Пользователь
// может переназначить приоритеты (значок «?» у авто-слияния).
export const WALL_KINDS = ["normal", "terrain", "invisible", "ethereal", "door", "secret", "window"];
export const DEFAULT_PRIORITIES = { normal: 1, terrain: 1, invisible: 1, ethereal: 1, door: 2, secret: 2, window: 2 };
const getPriorities = () => ({ ...DEFAULT_PRIORITIES, ...(game.settings.get(MODULE_ID, "priorities") ?? {}) });

function lineOf(c) {
  let dx = c[2] - c[0], dy = c[3] - c[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  if (dy < -1e-9 || (Math.abs(dy) < 1e-9 && dx < 0)) { dx = -dx; dy = -dy; } // снять знак направления
  const perp = dx * c[1] - dy * c[0]; // a·n, n=(-dy,dx) — общий для всей прямой
  return { dx, dy, perp };
}

const proj = (L, x, y) => L.dx * x + L.dy * y;
const pt = (L, t) => ({ x: -L.perp * L.dy + t * L.dx, y: L.perp * L.dx + t * L.dy });

const kindSig = (d) => `${d.move}|${d.sight}|${d.sound}|${d.light}|${d.door ?? 0}|${d.ds ?? 0}|${d.dir ?? 0}`;
// В v13 у стены поле threshold есть ВСЕГДА (объект с null-полями), поэтому его наличие само по
// себе ничего не значит — окном делает только заданная дистанция (не-null) или PROXIMITY-обзор.
const hasThreshold = (t) => !!t && (t.light != null || t.sight != null || t.sound != null);
function dataOf(d) {
  const o = { light: d.light, move: d.move, sight: d.sight, sound: d.sound, dir: d.dir ?? 0, door: d.door ?? 0, ds: d.ds ?? 0 };
  if (hasThreshold(d.threshold)) o.threshold = d.threshold;
  return o;
}

export function unionIntervals(ivs) {
  const a = ivs.map((i) => [Math.min(i[0], i[1]), Math.max(i[0], i[1])]).sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const iv of a) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] - EPS) last[1] = Math.max(last[1], iv[1]); // сливаем только при реальном нахлёсте
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

// Как unionIntervals, но сливает и СОПРИКАСАЮЩИЕСЯ интервалы (зазор ≤ EPS). Нужно при сборке
// покрытия одного типа: sweep дробит сплошной участок на стыковые куски на каждом разбиении —
// их надо вновь сшить, иначе одна стена пересоздаётся как несколько.
export function joinIntervals(ivs) {
  const a = ivs.map((i) => [Math.min(i[0], i[1]), Math.max(i[0], i[1])]).sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const iv of a) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + EPS) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

export function subtractIntervals(iv, holes) {
  let segs = [[Math.min(iv[0], iv[1]), Math.max(iv[0], iv[1])]];
  for (const h0 of holes) {
    const h = [Math.min(h0[0], h0[1]), Math.max(h0[0], h0[1])];
    const next = [];
    for (const s of segs) {
      if (h[1] <= s[0] + EPS || h[0] >= s[1] - EPS) { next.push(s); continue; }
      if (h[0] > s[0] + EPS) next.push([s[0], h[0]]);
      if (h[1] < s[1] - EPS) next.push([h[1], s[1]]);
    }
    segs = next;
  }
  return segs.filter((s) => s[1] - s[0] > EPS);
}

// Имя типа стены по данным ДОКУМЕНТА (отдельного поля типа у стен нет). Совпадает с типами
// штатных инструментов Foundry (см. activeWallData в draw.mjs). Используется и для подписи в
// диалоге, и для приоритета.
function kindLabel(d) {
  const move = d.move ?? 20, sight = d.sight ?? 20, sound = d.sound ?? 20, light = d.light ?? 20;
  if ((d.door ?? 0) === 1) return "door";
  if ((d.door ?? 0) === 2) return "secret";
  if (sight === PROXIMITY || light === PROXIMITY || hasThreshold(d.threshold)) return "window";
  if (move === 0) return "ethereal";
  if (sight === 0 && sound === 0 && light === 0) return "invisible";
  if (sight === 10 || sound === 10) return "terrain";
  if (move === 20 && sight === 20 && sound === 20 && light === 20) return "normal";
  return null; // незнакомая комбинация
}

// Приоритет типа из таблицы (по умолчанию DEFAULT_PRIORITIES; незнакомый тип — как обычная).
function priorityOf(d, priorities) {
  const label = kindLabel(d);
  return (label && priorities[label] != null) ? priorities[label] : (priorities.normal ?? 1);
}

// Варианты выбора для спорного участка: участники-победители. ЕДИНСТВЕННОЕ добавление —
// для пары невидимая+бесплотная даём ещё «обычную» (их свойства в сумме = обычная стена).
function conflictOptions(winners) {
  const opts = winners.map((w) => ({ key: w.sig, presetId: kindLabel(w.data), data: w.data }));
  const labels = new Set(winners.map((w) => kindLabel(w.data)));
  if (labels.size === 2 && labels.has("invisible") && labels.has("ethereal")) {
    const u = { move: 20, sight: 20, sound: 20, light: 20, dir: 0, door: 0, ds: 0 };
    opts.push({ key: kindSig(u), presetId: "normal", data: u });
  }
  return opts;
}

// Разбиение на элементарные участки между всеми концами интервалов; для каждого — кто его
// покрывает.
function sweepRegions(its) {
  const bps = [...new Set(its.flatMap((i) => [i.lo, i.hi]))].sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k < bps.length - 1; k++) {
    const lo = bps[k], hi = bps[k + 1];
    if (hi - lo <= EPS) continue;
    const mid = (lo + hi) / 2;
    const cover = its.filter((i) => i.lo <= mid && mid <= i.hi);
    if (cover.length) out.push({ lo, hi, cover });
  }
  return out;
}

// docs: плоские объекты {id, c:[x0,y0,x1,y1], move,sight,sound,light,door,ds,dir,threshold?}.
// priorities: таблица приоритетов по типам. choices: { [conflictKey]: chosenOptionKey }.
// Конфликты группируются по НАБОРУ спорных типов (ключ — отсортированные подписи), а не по
// координатам участка: один выбор применяется ко всем участкам этой же комбинации типов.
// Возвращает { deleteIds, create, conflicts }. Пока есть НЕразрешённые конфликты — группу не
// трогаем (deleteIds/create пусты), а отдаём их в conflicts для диалога.
export function planGroup(docs, choices = {}, priorities = DEFAULT_PRIORITIES) {
  const L = lineOf(docs[0].c);
  const its = docs.map((d) => {
    const t1 = proj(L, d.c[0], d.c[1]), t2 = proj(L, d.c[2], d.c[3]);
    return { id: d.id, lo: Math.min(t1, t2), hi: Math.max(t1, t2), sig: kindSig(d), data: dataOf(d), prio: priorityOf(d, priorities) };
  }).filter((i) => i.hi - i.lo > EPS);
  if (its.length < 2) return { deleteIds: [], create: [], conflicts: [] };

  const conflicts = new Map(); // key -> {key, options}
  const assign = []; // {lo, hi, sig, data}
  for (const r of sweepRegions(its)) {
    const maxPrio = Math.max(...r.cover.map((i) => i.prio));
    const winners = [...new Map(r.cover.filter((i) => i.prio === maxPrio).map((i) => [i.sig, i])).values()];
    if (winners.length === 1) { assign.push({ lo: r.lo, hi: r.hi, sig: winners[0].sig, data: winners[0].data }); continue; }
    const key = winners.map((w) => w.sig).sort().join("~"); // по набору типов, не по месту
    const options = conflictOptions(winners);
    const chosen = choices[key] && options.find((o) => o.key === choices[key]);
    if (chosen) assign.push({ lo: r.lo, hi: r.hi, sig: chosen.key, data: chosen.data });
    else if (!conflicts.has(key)) conflicts.set(key, { key, options });
  }
  if (conflicts.size) return { deleteIds: [], create: [], conflicts: [...conflicts.values()] };

  const byKind = new Map();
  for (const a of assign) {
    if (!byKind.has(a.sig)) byKind.set(a.sig, { data: a.data, ivs: [] });
    byKind.get(a.sig).ivs.push([a.lo, a.hi]);
  }
  const finals = [];
  for (const [sig, { data, ivs }] of byKind)
    for (const [lo, hi] of joinIntervals(ivs)) finals.push({ sig, data, lo, hi });

  const usedFinal = new Set();
  const keepIds = new Set();
  for (const it of its) {
    const fi = finals.findIndex((f, idx) => !usedFinal.has(idx) && f.sig === it.sig
      && Math.abs(f.lo - it.lo) < EPS && Math.abs(f.hi - it.hi) < EPS);
    if (fi >= 0) { usedFinal.add(fi); keepIds.add(it.id); }
  }
  const deleteIds = its.filter((i) => !keepIds.has(i.id)).map((i) => i.id);
  const create = finals.filter((_, idx) => !usedFinal.has(idx)).map((f) => {
    const A = pt(L, f.lo), B = pt(L, f.hi);
    return { c: [Math.round(A.x), Math.round(A.y), Math.round(B.x), Math.round(B.y)], ...f.data };
  });
  return { deleteIds, create, conflicts: [] };
}

// Коллинеарность двух отрезков по ДОПУСКУ, а не по хешу: оба конца каждого отрезка должны
// лежать в пределах PERP_TOL от прямой другого. Хеш по углу+смещению (lineKey) разваливался
// на диагоналях — из-за округления концов до целых наклон чуть «гулял», и реально коллинеарные
// диагональные куски попадали в разные корзины и не сливались. Допуск этого лишён.
const PERP_TOL = 1.5; // px
const distToLine = (L, x, y) => Math.abs(L.dx * y - L.dy * x - L.perp);
function collinear(ca, cb) {
  const A = lineOf(ca);
  if (distToLine(A, cb[0], cb[1]) > PERP_TOL || distToLine(A, cb[2], cb[3]) > PERP_TOL) return false;
  const B = lineOf(cb);
  return distToLine(B, ca[0], ca[1]) <= PERP_TOL && distToLine(B, ca[2], ca[3]) <= PERP_TOL;
}

// Связные компоненты по коллинеарности (BFS). seeds — координаты только что нарисованных
// стен: тогда возвращаем лишь компоненты, которых они касаются (после рисовки нужно тронуть
// только её прямые). Без seeds — все компоненты (кнопка «слить на всей карте»).
export function clusterCollinear(docs, seeds = null) {
  const seedKeys = seeds && new Set(seeds.map((c) => c.join(",")));
  const isSeed = (d) => seedKeys.has(d.c.join(","));
  const visited = new Set();
  const clusters = [];
  const starts = seedKeys ? docs.filter(isSeed) : docs;
  for (const s of starts) {
    if (visited.has(s)) continue;
    const comp = [];
    const stack = [s];
    visited.add(s);
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      for (const d of docs) {
        if (visited.has(d)) continue;
        if (collinear(cur.c, d.c)) { visited.add(d); stack.push(d); }
      }
    }
    clusters.push(comp);
  }
  return clusters;
}

// wtSource:"merge" — метка, чтобы хук авто-слияния (createWall) не зациклился на наших стенах.
async function applyMerge(del, cre) {
  if (del.length) await canvas.scene.deleteEmbeddedDocuments("Wall", del);
  if (cre.length) await canvas.scene.createEmbeddedDocuments("Wall", cre, { wtSource: "merge" });
}

// seeds — координаты нарисованных стен (слияние затрагивает только их прямые). Без seeds —
// вся карта (кнопка). Бесспорные кластеры сливаем сразу; спорные собираем и решаем одним
// диалогом, затем применяем выбор. Любая ошибка в кластере не валит остальные.
export async function mergeCollinear({ seeds = null } = {}) {
  const priorities = getPriorities();
  const docs = canvas.walls.placeables.map((w) => w.document);
  const clusters = clusterCollinear(docs, seeds).filter((g) => g.length >= 2);

  const del = [], cre = [], pending = [];
  const conflictsByKey = new Map(); // одна строка диалога на набор спорных типов
  for (const g of clusters) {
    let p;
    try { p = planGroup(g, {}, priorities); } catch (e) { console.error("wall-templates | planGroup", e); continue; }
    if (p.conflicts.length) {
      pending.push(g);
      for (const cf of p.conflicts) if (!conflictsByKey.has(cf.key)) conflictsByKey.set(cf.key, cf);
    } else { del.push(...p.deleteIds); cre.push(...p.create); }
  }
  let deleted = del.length, created = cre.length;
  await applyMerge(del, cre);

  if (conflictsByKey.size) {
    const choices = await promptConflicts([...conflictsByKey.values()]);
    if (choices) {
      const d2 = [], c2 = [];
      for (const g of pending) {
        try {
          const p = planGroup(g, choices, priorities);
          if (!p.conflicts.length) { d2.push(...p.deleteIds); c2.push(...p.create); }
        } catch (e) { console.error("wall-templates | resolve", e); }
      }
      deleted += d2.length; created += c2.length;
      await applyMerge(d2, c2);
    }
  }
  return { deleted, created };
}

// Один диалог: по строке на каждый НАБОР спорных типов. Строка подписана самими типами
// («Невидимая ↔ Бесплотная»), а выпадающий список — чем заменить пересечение. Возвращает
// { [conflictKey]: optionKey } или null (отмена/закрытие). Диалог не тестируется вне Foundry —
// поэтому обёрнут в try; при сбое конфликты не разрешаются (стены остаются как есть).
async function promptConflicts(conflicts) {
  const loc = (id) => id ? game.i18n.localize(`WALLTEMPLATES.Preset.${id}`)
    : game.i18n.localize("WALLTEMPLATES.Conflict.Generic");
  // участники конфликта — это опции без добавленной «обычной» (которая бывает только у
  // невидимая+бесплотная); подписываем строку первыми двумя типами набора.
  const rows = conflicts.map((cf) => {
    const parts = cf.key.split("~").length; // число спорных типов
    const names = cf.options.slice(0, parts).map((o) => loc(o.presetId)).join(" ↔ ");
    const opts = cf.options.map((o) => `<option value="${o.key}">${loc(o.presetId)}</option>`).join("");
    return `<div class="wt-conflict-row"><span>${names}</span><select data-key="${cf.key}">${opts}</select></div>`;
  }).join("");
  const content = `<p>${game.i18n.localize("WALLTEMPLATES.Conflict.Intro")}</p>${rows}`;
  try {
    const { DialogV2 } = foundry.applications.api;
    const result = await DialogV2.wait({
      window: { title: "WALLTEMPLATES.Conflict.Title" },
      classes: ["wall-templates-conflict"],
      content,
      rejectClose: false,
      buttons: [
        {
          action: "apply", default: true, label: game.i18n.localize("WALLTEMPLATES.Conflict.Apply"),
          callback: (event, button, dialog) => {
            const choices = {};
            dialog.element.querySelectorAll("select[data-key]").forEach((s) => { choices[s.dataset.key] = s.value; });
            return choices;
          }
        },
        { action: "cancel", label: game.i18n.localize("WALLTEMPLATES.Conflict.Cancel") }
      ]
    });
    return (result && typeof result === "object") ? result : null;
  } catch (e) {
    console.error("wall-templates | conflict dialog", e);
    return null;
  }
}
