"use strict";
// Mål på valgt objekt: lengdemål langs aksen, tekst med nøkkeldata og overdekning.
// Akse og retning kommer fra sectionAxis() i section.js (meter).
// Markeringer i Workspace API oppgis i millimeter.
// Kotene er antatt: avgrensningsboksen sier ikke hvilken ende som ligger høyest.
let measureIds = [];
const RED = { r: 200, g: 30, b: 30, a: 255 },
  BLUE = { r: 0, g: 90, b: 160, a: 255 };

function mm(p) {
  return { positionX: p.x * 1000, positionY: p.y * 1000, positionZ: p.z * 1000 };
}

function propValue(...keys) {
  const sets = sectionTarget?.properties || [];
  for (const k of keys.map((s) => key(s))) {
    for (const set of sets)
      for (const p of set.properties || []) {
        const n = key(p.name);
        if (n === k || n.startsWith(k)) return p.value;
      }
  }
  return undefined;
}

function num(v) {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function nb(v, d = 2) {
  return v.toLocaleString("nb-NO", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

// Fjern snitt fjerner også pluginens egne mål.
const prevClear = clearSections;
$("clearSection").onclick = async () => {
  pendingCover = null;
  await clearMeasures();
  await prevClear();
};

// Geometri for røret: endepunkter på aksen, ytre diameter og høydeforskjell.
async function pipeGeometry() {
  const a = await within(sectionAxis());
  if (a === "tidsavbrudd") throw Error("avgrensningsboks svarte ikke");
  const L = num(propValue("GH17_Lengde", "Lengde"));
  const f = Math.abs(num(propValue("GH16_Fall", "Fall")) ?? 0);
  const dn = num(propValue("GH13_Dimensjon", "Dimensjon"));
  // Horisontal lengde: fra egenskapene hvis de finnes, ellers fra boksen.
  const Lh = L ? L / Math.sqrt(1 + f * f) : a.len;
  const dz = Lh * f;
  // Ytre diameter: boksens høyde minus fallet, ellers DN.
  let D = a.ez - dz;
  if (!(D > 0.05)) D = dn ? dn / 1000 : 0.4;
  const half = Lh / 2;
  const p1 = { x: a.c.x - a.d.x * half, y: a.c.y - a.d.y * half, z: a.c.z },
    p2 = { x: a.c.x + a.d.x * half, y: a.c.y + a.d.y * half, z: a.c.z };
  return { a, L, f, dn, Lh, dz, D, p1, p2 };
}

async function addMarkups(fn, list) {
  const added = await within(api.markup[fn](list));
  if (Array.isArray(added))
    measureIds.push(...added.map((m) => m.id).filter((id) => id != null));
}

async function clearMeasures() {
  if (!api) return;
  if (measureIds.length)
    await within(api.markup.removeMarkups(measureIds).catch(() => {}));
  measureIds = [];
}

async function addDimensions() {
  const info = $("sectionInfo");
  try {
    const g = await pipeGeometry();
    await clearMeasures();
    const s = mm(g.p1),
      e = mm(g.p2);
    // Lengdemål langs aksen i rørets midthøyde.
    await addMarkups("addMeasurementMarkups", [
      { color: RED, start: s, end: e, mainLineStart: s, mainLineEnd: e },
    ]);
    // Tekst med nøkkeldata, med pil fra midten av røret.
    const name = String(sectionTarget.name ?? propValue("Name", "Navn") ?? "")
      .split(",")
      .pop()
      .trim();
    const parts = [
      name,
      g.dn ? "DN " + g.dn : "",
      propValue("GH14_Rørmateriale", "Rørmateriale") ?? "",
      g.L ? "L " + nb(g.L) + " m" : "",
      g.f ? "fall " + nb(g.f * 100, 1) + " %" : "",
    ].filter(Boolean);
    const c = g.a.c;
    await addMarkups("addTextMarkup", [
      {
        color: BLUE,
        text: parts.join(" · "),
        start: mm({ x: c.x, y: c.y, z: c.z + g.D / 2 }),
        end: mm({ x: c.x, y: c.y, z: c.z + g.D / 2 + 2 }),
      },
    ]);
    info.textContent =
      "Mål lagt inn · horisontal lengde " +
      nb(g.Lh) +
      " m" +
      (g.L ? " (fra egenskap)" : " (fra avgrensningsboks)") +
      " · kotene er antatt";
  } catch (err) {
    info.textContent = "Kunne ikke legge inn mål: " + err.message;
  }
}

// Overdekning: trykk på knappen, klikk deretter på vegoverflaten over røret.
let pendingCover = null;
const prevViewerEvent = window.onViewerEvent;
window.onViewerEvent = (event, data) => {
  prevViewerEvent?.(event, data);
  if (event !== "viewer.onPicked" || !pendingCover) return;
  const p = data?.data ?? data;
  if (!p?.position || p.objectRuntimeId === pendingCover.id) return;
  const g = pendingCover;
  pendingCover = null;
  placeCover(g, p.position);
};

// Lagret overdekning fra IFC (GH_Prinsipptegning): punkt med minste overdekning
// fra topp rør utvendig til topp veg. Krav: minst 1,0 m.
const COVER_MIN = 1.0;
function storedCover() {
  const x = num(propValue("PT13_Overdekning_min_X")),
    y = num(propValue("PT13_Overdekning_min_Y")),
    top = num(propValue("PT14_Topp_veg_Z")),
    pipe = num(propValue("PT15_Topp_rør_utv_Z"));
  if ([x, y, top, pipe].some((v) => v === undefined)) return null;
  return { x, y, top, pipe, cover: top - pipe };
}

async function drawCover(P, pipeTop, cover, note) {
  const warn = cover < COVER_MIN;
  const s = mm({ x: P.x, y: P.y, z: pipeTop }),
    e = mm({ x: P.x, y: P.y, z: P.top });
  await addMarkups("addMeasurementMarkups", [
    { color: warn ? RED : BLUE, start: s, end: e, mainLineStart: s, mainLineEnd: e },
  ]);
  const text =
    (warn ? "⚠ " : "") +
    "Min. overdekning " + nb(cover) + " m" +
    (warn ? " < krav 1,0 m" : " (krav 1,0 m OK)") + note;
  await addMarkups("addTextMarkup", [
    {
      color: warn ? RED : BLUE,
      text,
      start: mm({ x: P.x, y: P.y, z: (pipeTop + P.top) / 2 }),
      end: mm({ x: P.x, y: P.y, z: P.top + 3 }),
    },
  ]);
  return text;
}

async function addCover() {
  const info = $("sectionInfo");
  try {
    const st = storedCover();
    if (st) {
      const text = await drawCover({ x: st.x, y: st.y, top: st.top }, st.pipe, st.cover, "");
      info.textContent = text + " · topp rør utv. " + nb(st.pipe) + " · topp veg " + nb(st.top);
      info.classList.toggle("warn", st.cover < COVER_MIN);
      return;
    }
    // Uten lagrede verdier: brukeren klikker på vegoverflaten.
    const g = await pipeGeometry();
    g.id = sectionTarget.id;
    pendingCover = g;
    info.textContent =
      "Objektet mangler lagret overdekning. Last vegmodellen og klikk på vegoverflaten over røret.";
  } catch (err) {
    info.textContent = "Kunne ikke måle overdekning: " + err.message;
  }
}

// Varsel i panelet når et objekt med for liten overdekning velges.
const prevSetTarget = window.setSectionTarget;
window.setSectionTarget = setSectionTarget = (target) => {
  prevSetTarget(target);
  if (!$("sectionInfo").textContent) $("sectionInfo").classList.remove("warn");
  const w = $("coverWarn");
  const st = target ? storedCover() : null;
  w.hidden = !(st && st.cover < COVER_MIN);
  if (!w.hidden)
    w.textContent =
      "⚠ Minste overdekning " + nb(st.cover) + " m er under kravet på 1,0 m (topp rør utv. – topp veg).";
};

async function placeCover(g, P) {
  const info = $("sectionInfo");
  try {
    const c = g.a.c,
      d = g.a.d;
    // Projiser klikkpunktet på rørets akse i plan.
    let t = (P.x - c.x) * d.x + (P.y - c.y) * d.y;
    t = Math.max(-g.Lh / 2, Math.min(g.Lh / 2, t));
    const A = { x: c.x + d.x * t, y: c.y + d.y * t };
    // Topp rør antas i midthøyde + halv diameter; fallretningen er ukjent.
    const top = c.z + g.D / 2;
    const cover = P.z - top;
    const tol = (g.dz / 2) * (Math.abs(t) / (g.Lh / 2 || 1));
    const text = await drawCover(
      { x: A.x, y: A.y, top: P.z }, top, cover, " (antatt, ±" + nb(tol) + " m)");
    info.textContent = text + " · usikkerheten skyldes at fallretningen ikke er kjent";
    info.classList.toggle("warn", cover < COVER_MIN);
  } catch (err) {
    info.textContent = "Kunne ikke måle overdekning: " + err.message;
  }
}

$("dims").onclick = addDimensions;
$("cover").onclick = addCover;
