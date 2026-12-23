"use strict";
// Mål på valgt objekt: lengde og fall langs aksen, koter ved innløp og utløp,
// nøkkeldata og overdekning. Markeringer oppgis i millimeter.
// Med innløp og utløp i IFC-en (PT01/PT02) er alle koter eksakte. Uten dem
// anslås aksen fra avgrensningsboksen, og kotene merkes som antatt.
// Pluginens egne markeringer, per type, slik at «Mål» og «Overdekning»
// kan legges inn på nytt uten å fjerne hverandre.
const markupIds = { dims: [], cover: [] };
let pendingCover = null;

async function addMarkups(kind, fn, list) {
  if (!api.markup?.[fn]) return [];
  const added = await within(api.markup[fn](list));
  if (Array.isArray(added))
    markupIds[kind].push(...added.map((m) => m.id).filter((id) => id != null));
  return added;
}
async function clearMarkups(kind) {
  for (const k of kind ? [kind] : Object.keys(markupIds)) {
    if (markupIds[k].length) await quiet(api.markup.removeMarkups(markupIds[k]));
    markupIds[k] = [];
  }
}
const textMarkup = (color, label, at, to) => ({ color, text: label, start: mm(at), end: mm(to) });

hooks.clear.push(async () => {
  pendingCover = null;
  await clearMarkups();
});

// Varsel øverst i panelet når overdekningen er under kravet.
hooks.target.push((t) => {
  const c = culvertData(t);
  const w = $("coverWarn");
  const bad = c?.coverMin !== undefined && c.coverMin < c.krav;
  w.hidden = !bad;
  if (bad)
    w.textContent =
      "⚠ Minste overdekning " + nb(c.coverMin) + " m er under kravet på " +
      nb(c.krav, 1) + " m (topp rør utvendig – topp veg).";
});

function describe(t, a) {
  const c = a.culvert || {};
  const parts = [
    shortName(t.name),
    c.material && c.dn ? c.material + " DN " + c.dn : c.dn ? "DN " + c.dn : c.material,
    c.length ? "L " + nb(c.length) + " m" : "",
    a.exact ? "fall " + nb(a.fall * 100) + " %" : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

async function addDimensions() {
  try {
    const t = sectionTarget;
    const a = await objectAxis(t, sectionFlip);
    const c = a.culvert || {};
    const n = { x: -a.d.y, y: a.d.x, z: 0 };
    const half = a.len / 2;
    const p1 = onAxis(a, offset(a.c, a.d, -half)),
      p2 = onAxis(a, offset(a.c, a.d, half));
    if (!a.exact) {
      // Uten innløp/utløp: bruk lengden fra egenskapene hvis den finnes.
      const L = c.length;
      if (L && L > a.len * 0.5 && L < a.len * 2) {
        p1.x = a.c.x - (a.d.x * L) / 2;
        p1.y = a.c.y - (a.d.y * L) / 2;
        p2.x = a.c.x + (a.d.x * L) / 2;
        p2.y = a.c.y + (a.d.y * L) / 2;
      }
    }
    await clearMarkups("dims");
    await addMarkups("dims", "addMeasurementMarkups", [
      { color: RED, start: mm(p1), end: mm(p2), mainLineStart: mm(p1), mainLineEnd: mm(p2) },
    ]);
    const labels = [textMarkup(BLUE, describe(t, a), offset(a.c, n, 0, (c.Do || 0.5) / 2), offset(a.c, n, 2.5, 2))];
    if (a.exact) {
      const I = c.inlet,
        U = c.outlet;
      // Fallmål langs bunn innvendig, og koter ved innløp og utløp.
      await addMarkups("dims", "addSlopeMeasurementMarkups", [{ color: BLUE, start: mm(I), end: mm(U) }]).catch(() => {});
      labels.push(
        textMarkup(BLUE, "Innløp · bunn innv. " + nb(I.z), I, offset(I, a.d, -1.5, 1.2)),
        textMarkup(BLUE, "Utløp · bunn innv. " + nb(U.z), U, offset(U, a.d, 1.5, 1.2)),
      );
    }
    await addMarkups("dims", "addTextMarkup", labels);
    setStatus(
      a.exact
        ? "Mål lagt inn: lengde, fall og koter fra IFC (" + nb(a.len) + " m horisontalt)."
        : "Mål lagt inn. Aksen er anslått, og kotene er antatt.",
    );
  } catch (e) {
    setStatus("Kunne ikke legge inn mål: " + e.message, true);
  }
}

// Loddrett mål fra topp rør utvendig til topp veg, med varsel under kravet.
async function drawCover(at, pipeTop, top, krav, note, a) {
  const cover = top - pipeTop;
  const warn = cover < krav;
  const s = mm({ x: at.x, y: at.y, z: pipeTop }),
    e = mm({ x: at.x, y: at.y, z: top });
  await clearMarkups("cover");
  await addMarkups("cover", "addMeasurementMarkups", [
    { color: warn ? RED : GREEN, start: s, end: e, mainLineStart: s, mainLineEnd: e },
  ]);
  const label =
    (warn ? "⚠ " : "") + "Min. overdekning " + nb(cover) + " m" +
    (warn ? " < krav " + nb(krav, 1) + " m" : " (krav " + nb(krav, 1) + " m OK)") + note;
  // Teksten legges på motsatt side av teksten fra «Mål».
  const n = { x: a.d.y, y: -a.d.x, z: 0 };
  await addMarkups("cover", "addTextMarkup", [
    textMarkup(warn ? RED : GREEN, label, { x: at.x, y: at.y, z: (pipeTop + top) / 2 }, offset({ x: at.x, y: at.y, z: top }, n, 2.5, 1.5)),
  ]);
  setStatus(label + " · topp rør utv. " + nb(pipeTop) + " · topp veg " + nb(top), warn);
}

async function addCover() {
  try {
    const t = sectionTarget;
    const a = await objectAxis(t, sectionFlip);
    const c = a.culvert || {};
    const cp = c.coverPoint;
    if (cp) return drawCover(cp, cp.pipeTop, cp.top, c.krav ?? COVER_DEFAULT, "", a);
    // Uten lagret punkt: brukeren klikker på vegoverflaten over røret.
    pendingCover = { id: t.id, a };
    setStatus(
      "Klikk på vegoverflaten over røret. Vegmodellen må være lastet." +
        (a.exact ? "" : " Uten innløp og utløp i IFC-en blir målet antatt."),
    );
  } catch (e) {
    setStatus("Kunne ikke måle overdekning: " + e.message, true);
  }
}

hooks.event.push((event, data) => {
  if (event !== "viewer.onPicked" || !pendingCover) return;
  const p = data?.data ?? data;
  if (!p?.position || p.objectRuntimeId === pendingCover.id) return;
  const { a } = pendingCover;
  pendingCover = null;
  const c = a.culvert || {};
  const at = onAxis(a, p.position);
  const D = c.Do || (c.dn ? c.dn / 1000 : 0.4);
  // Topp rør utvendig = rørets senter + halv utvendig diameter.
  const pipeTop = at.z + D / 2;
  let note = "";
  if (!a.exact) {
    const tol = (Math.max(0, a.zHigh - a.zLow - D) / 2) * (Math.abs(at.s) / (a.len / 2 || 1));
    note = " (antatt, ±" + nb(tol) + " m)";
  }
  drawCover(at, pipeTop, p.position.z, c.krav ?? COVER_DEFAULT, note, a).catch((e) =>
    setStatus("Kunne ikke måle overdekning: " + e.message, true),
  );
});

$("dims").onclick = addDimensions;
$("cover").onclick = addCover;
