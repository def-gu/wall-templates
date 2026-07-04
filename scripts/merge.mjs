// Auto-merge of collinear walls. The idea (a 1D sweep): walls of the same line are
// projected into t-intervals along the line direction, and overlaps are resolved by
// type priority:
//   - on a segment the type with the highest priority wins, lower-priority ones are
//     cut out (door/window (100) over a plain wall (10) => opening/window, the wall splits);
//   - the same type with an overlap is united (removes duplicates/overlaps);
//   - an equal maximum across different types => the segment is contested (conflict):
//     the type is not guessed but asked from the user (dialog), and their choice is applied.
// The result is compared with the originals: matches by [interval+type] are kept,
// the rest are recreated.
// The pure functions (planGroup/priorityOf/sweep/intervals) are testable outside Foundry.

const MODULE_ID = "wall-templates";
const EPS = 1.0; // pixel tolerance (wall coordinates are not integral)
const PROXIMITY = 30; // CONST.WALL_SENSE_TYPES.PROXIMITY, marks a window

// All recognized types and their default priorities. Doors/windows rank above plain
// walls, so over a wall they cut an opening/window without questions; plain walls are
// equal among themselves, and so are doors/windows — that is where contested segments
// (the dialog) come from. The user can reassign priorities (the "?" icon of auto-merge).
export const WALL_KINDS = ["normal", "terrain", "invisible", "ethereal", "door", "secret", "window"];
export const DEFAULT_PRIORITIES = { normal: 1, terrain: 1, invisible: 1, ethereal: 1, door: 2, secret: 2, window: 2 };
const getPriorities = () => ({ ...DEFAULT_PRIORITIES, ...(game.settings.get(MODULE_ID, "priorities") ?? {}) });

function lineOf(c) {
  let dx = c[2] - c[0], dy = c[3] - c[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  if (dy < -1e-9 || (Math.abs(dy) < 1e-9 && dx < 0)) { dx = -dx; dy = -dy; } // strip the direction sign
  const perp = dx * c[1] - dy * c[0]; // a·n, n=(-dy,dx), shared by the whole line
  return { dx, dy, perp };
}

const proj = (L, x, y) => L.dx * x + L.dy * y;
const pt = (L, t) => ({ x: -L.perp * L.dy + t * L.dx, y: L.perp * L.dx + t * L.dy });

const kindSig = (d) => `${d.move}|${d.sight}|${d.sound}|${d.light}|${d.door ?? 0}|${d.ds ?? 0}|${d.dir ?? 0}`;
// In v13 a wall always has the threshold field (an object with null members), so its mere
// presence means nothing — only a set distance (non-null) or PROXIMITY sight makes a window.
const hasThreshold = (t) => !!t && (t.light != null || t.sight != null || t.sound != null);
function dataOf(d) {
  const o = { light: d.light, move: d.move, sight: d.sight, sound: d.sound, dir: d.dir ?? 0, door: d.door ?? 0, ds: d.ds ?? 0 };
  if (hasThreshold(d.threshold)) o.threshold = d.threshold;
  return o;
}

function mergeIntervals(ivs, slack) {
  const a = ivs.map((i) => [Math.min(i[0], i[1]), Math.max(i[0], i[1])]).sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const iv of a) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + slack) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

// Merges only on a real overlap (a joint with a gap < EPS is not an overlap yet).
export const unionIntervals = (ivs) => mergeIntervals(ivs, -EPS);

// Like unionIntervals, but also merges touching intervals (gap ≤ EPS). Needed when
// assembling the coverage of one type: the sweep chops a solid stretch into abutting
// pieces at every breakpoint — they must be stitched back, or one wall gets recreated
// as several.
export const joinIntervals = (ivs) => mergeIntervals(ivs, EPS);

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

// Wall type name derived from document data (walls have no dedicated type field).
// Matches the types of the stock Foundry tools (see activeWallData in draw.mjs).
// Used both for the dialog label and for the priority.
function kindLabel(d) {
  const move = d.move ?? 20, sight = d.sight ?? 20, sound = d.sound ?? 20, light = d.light ?? 20;
  if ((d.door ?? 0) === 1) return "door";
  if ((d.door ?? 0) === 2) return "secret";
  if (sight === PROXIMITY || light === PROXIMITY || hasThreshold(d.threshold)) return "window";
  if (move === 0) return "ethereal";
  if (sight === 0 && sound === 0 && light === 0) return "invisible";
  if (sight === 10 || sound === 10) return "terrain";
  if (move === 20 && sight === 20 && sound === 20 && light === 20) return "normal";
  return null; // unrecognized combination
}

function priorityOf(d, priorities) {
  const label = kindLabel(d);
  return (label && priorities[label] != null) ? priorities[label] : (priorities.normal ?? 1);
}

// Choice options for a contested segment: the winning participants. The only addition:
// for the invisible+ethereal pair we also offer "normal" (their properties combined
// equal a plain wall).
function conflictOptions(winners) {
  const opts = winners.map((w) => ({ key: w.sig, presetId: kindLabel(w.data), data: w.data }));
  const labels = new Set(winners.map((w) => kindLabel(w.data)));
  if (labels.size === 2 && labels.has("invisible") && labels.has("ethereal")) {
    const u = { move: 20, sight: 20, sound: 20, light: 20, dir: 0, door: 0, ds: 0 };
    opts.push({ key: kindSig(u), presetId: "normal", data: u });
  }
  return opts;
}

// Split into elementary segments between all interval endpoints; for each, record who
// covers it.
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

// docs: flat objects {id, c:[x0,y0,x1,y1], move,sight,sound,light,door,ds,dir,threshold?}.
// priorities: the per-type priority table. choices: { [conflictKey]: chosenOptionKey }.
// Conflicts are grouped by the set of contested types (the key is the sorted signatures),
// not by segment coordinates: one choice applies to every segment with the same type combo.
// Returns { deleteIds, create, conflicts }. While unresolved conflicts remain, the group is
// left untouched (deleteIds/create are empty) and they are handed to the dialog via conflicts.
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
    const key = winners.map((w) => w.sig).sort().join("~"); // by type set, not by place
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

// Collinearity of two segments by tolerance, not by hash: both ends of each segment must
// lie within PERP_TOL of the other's line. An angle+offset hash (lineKey) fell apart on
// diagonals — endpoint rounding to integers made the slope drift slightly, so genuinely
// collinear diagonal pieces landed in different buckets and never merged. The tolerance
// has no such failure mode.
const PERP_TOL = 1.5; // px
const distToLine = (L, x, y) => Math.abs(L.dx * y - L.dy * x - L.perp);
function collinear(ca, cb) {
  const A = lineOf(ca);
  if (distToLine(A, cb[0], cb[1]) > PERP_TOL || distToLine(A, cb[2], cb[3]) > PERP_TOL) return false;
  const B = lineOf(cb);
  return distToLine(B, ca[0], ca[1]) <= PERP_TOL && distToLine(B, ca[2], ca[3]) <= PERP_TOL;
}

// Connected components by collinearity (BFS). seeds are the coordinates of just-drawn
// walls: then only components they touch are returned (after drawing, only its lines
// need attention). Without seeds — all components (the "merge whole map" button).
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

// wtSource:"merge" marks our walls so the auto-merge hook (createWall) does not loop on them.
async function applyMerge(del, cre) {
  if (del.length) await canvas.scene.deleteEmbeddedDocuments("Wall", del);
  if (cre.length) await canvas.scene.createEmbeddedDocuments("Wall", cre, { wtSource: "merge" });
}

// seeds are the coordinates of drawn walls (the merge touches only their lines). Without
// seeds — the whole map (the button). Uncontested clusters merge right away; contested
// ones are collected and resolved with a single dialog, then the choice is applied.
// Any error in one cluster does not take down the others.
export async function mergeCollinear({ seeds = null } = {}) {
  const priorities = getPriorities();
  const docs = canvas.walls.placeables.map((w) => w.document);
  const clusters = clusterCollinear(docs, seeds).filter((g) => g.length >= 2);

  const del = [], cre = [], pending = [];
  const conflictsByKey = new Map(); // one dialog row per set of contested types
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

// A single dialog: one row per set of contested types. The row is labeled by the types
// themselves ("Invisible ↔ Ethereal"), and the drop-down picks what replaces the overlap.
// Returns { [conflictKey]: optionKey } or null (cancel/close). The dialog is not testable
// outside Foundry, hence the try wrapper; on failure conflicts stay unresolved (walls are
// left as they are).
async function promptConflicts(conflicts) {
  const loc = (id) => id ? game.i18n.localize(`WALLTEMPLATES.Preset.${id}`)
    : game.i18n.localize("WALLTEMPLATES.Conflict.Generic");
  // The conflict participants are the options minus the added "normal" (which only the
  // invisible+ethereal pair gets); the row is labeled by the set's first types.
  const rows = conflicts.map((cf) => {
    const parts = cf.key.split("~").length; // number of contested types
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
