"use strict";
// Felles hjelpefunksjoner for snitt, mål og kontroll.
//
// Enheter: viseren bruker meter for posisjoner, men millimeter for snitt og
// markeringer. Connect leverer egenskaper av typen lengde (IfcLengthMeasure)
// i millimeter (PropertyType 0). Andre tall kommer slik de står i IFC-en.
const LENGTH_MM = 0;
// Krav til overdekning (topp rør utvendig – topp veg) når IFC-en ikke har eget krav.
const COVER_DEFAULT = 1.0;
const RED = { r: 200, g: 30, b: 30, a: 255 },
  BLUE = { r: 0, g: 90, b: 160, a: 255 },
  GREEN = { r: 30, g: 140, b: 80, a: 255 };

// Avvis et kall som ikke svarer, slik at panelet ikke henger.
function within(promise, ms = 5000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error("Connect svarte ikke i tide")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
// For opprydding der feil ikke betyr noe (for eksempel ingen snitt å fjerne).
const quiet = (promise) => within(promise).catch(() => {});

function nb(v, d = 2) {
  return Number(v).toLocaleString("nb-NO", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}
function mm(p) {
  return { positionX: p.x * 1000, positionY: p.y * 1000, positionZ: p.z * 1000 };
}
function offset(p, dir, k, dz = 0) {
  return { x: p.x + dir.x * k, y: p.y + dir.y * k, z: p.z + (dir.z || 0) * k + dz };
}

// Egenskap etter navn: først eksakt treff, deretter treff på begynnelsen av navnet.
function findProp(sets, ...names) {
  const keys = names.map(key).filter(Boolean);
  for (const exact of [true, false])
    for (const k of keys)
      for (const set of sets || [])
        for (const p of set.properties || []) {
          const n = key(p.name);
          if (exact ? n === k : n.startsWith(k)) return p;
        }
  return undefined;
}
function toNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}
function propText(t, ...names) {
  const v = findProp(t?.properties, ...names)?.value;
  return v == null || v === "" ? undefined : String(v);
}
function propNumber(t, ...names) {
  return toNumber(findProp(t?.properties, ...names)?.value);
}
// Lengde i meter, uansett om Connect leverer den som lengde (mm) eller som tall.
function propMeters(t, ...names) {
  const p = findProp(t?.properties, ...names);
  const v = toNumber(p?.value);
  if (v === undefined) return undefined;
  return p.type === LENGTH_MM ? v / 1000 : v;
}

// «Prosjekt VA, Tr12, Stikkrenne» → «Tr12».
function shortName(name) {
  const parts = String(name || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts[1] : parts[0] || "";
}

// Stikkrennedata fra egenskapssettet GH_Prinsipptegning (PT01–PT17), om de finnes.
function culvertData(t) {
  if (!t) return null;
  const point = (...names) => {
    const [x, y, z] = names.map((n) => propMeters(t, n));
    return [x, y, z].every((v) => v !== undefined) ? { x, y, z } : null;
  };
  const inlet = point("PT01_Innløp_X", "PT01_Innløp_Y", "PT01_Innløp_Z");
  const outlet = point("PT02_Utløp_X", "PT02_Utløp_Y", "PT02_Utløp_Z");
  const dn = propNumber(t, "GH13_Dimensjon", "Dimensjon");
  const doMm = propNumber(t, "PT03_Utvendig_diameter_mm");
  const cp = {
    x: propMeters(t, "PT13_Overdekning_min_X"),
    y: propMeters(t, "PT13_Overdekning_min_Y"),
    top: propMeters(t, "PT14_Topp_veg_Z"),
    pipeTop: propMeters(t, "PT15_Topp_rør_utv_Z"),
  };
  const coverPoint = Object.values(cp).every((v) => v !== undefined) ? cp : null;
  const coverMin = coverPoint
    ? coverPoint.top - coverPoint.pipeTop
    : propMeters(t, "PT04_Overdekning_min_m");
  return {
    inlet,
    outlet,
    exact: !!(inlet && outlet && Math.hypot(outlet.x - inlet.x, outlet.y - inlet.y) > 0.01),
    dn,
    Do: doMm ? doMm / 1000 : dn ? dn / 1000 : undefined,
    coverPoint,
    coverMin,
    krav: propMeters(t, "PT16_Overdekning_krav_m") ?? COVER_DEFAULT,
    material: propText(t, "GH14_Rørmateriale", "Rørmateriale", "A17_Material"),
    length: propNumber(t, "GH17_Lengde"),
  };
}

// Siste klikkpunkt i viseren. Brukes til å velge retning når IFC-en mangler innløp og utløp.
let lastPick = null;
hooks.event.push((event, data) => {
  if (event !== "viewer.onPicked") return;
  const p = data?.data ?? data;
  if (p?.position) lastPick = p;
});

// Rørets akse: eksakt fra IFC (innløp → utløp) eller anslått fra avgrensningsboksen.
// Returnerer senter c (meter, i rørets midthøyde), enhetsvektor d i plan,
// horisontal lengde, fall (positivt fra innløp mot utløp) og høyeste/laveste kote.
async function objectAxis(t, flip = false) {
  const c = culvertData(t);
  if (c?.exact) {
    const I = c.inlet,
      U = c.outlet;
    const len = Math.hypot(U.x - I.x, U.y - I.y);
    const r = (c.dn || 0) / 2000; // fra bunn innvendig til rørets senter
    return {
      exact: true,
      c: { x: (I.x + U.x) / 2, y: (I.y + U.y) / 2, z: (I.z + U.z) / 2 + r },
      d: { x: (U.x - I.x) / len, y: (U.y - I.y) / len, z: 0 },
      len,
      fall: (I.z - U.z) / len,
      zLow: Math.min(I.z, U.z),
      zHigh: Math.max(I.z, U.z) + (c.Do || 2 * r),
      culvert: c,
      method: "akse fra IFC (innløp → utløp)",
    };
  }
  const [item] = await within(api.viewer.getObjectBoundingBoxes(t.modelId, [t.id]));
  if (!item?.boundingBox) throw Error("Fant ikke avgrensningsboks for objektet.");
  const { min, max } = item.boundingBox;
  const ctr = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const ex = max.x - min.x,
    ey = max.y - min.y;
  // To mulige diagonaler i plan. Klikkpunkt eller plasseringspunkt avgjør.
  const cands = [
    { x: ex, y: ey },
    { x: ex, y: -ey },
  ].map((v) => {
    const l = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / l, y: v.y / l, z: 0 };
  });
  let pick = 0,
    method = "anslått fra avgrensningsboks, usikker retning";
  const small = Math.min(ex, ey) < 0.05 * Math.max(ex, ey);
  const inside = (p) =>
    p && p.x > min.x - 1 && p.x < max.x + 1 && p.y > min.y - 1 && p.y < max.y + 1;
  const pickHit =
    lastPick && (!lastPick.objectRuntimeId || lastPick.objectRuntimeId === t.id)
      ? lastPick.position
      : null;
  const ref = inside(pickHit) ? pickHit : inside(t.position) ? t.position : null;
  if (small) {
    cands[0] = ex >= ey ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    method = "anslått fra avgrensningsboks";
  } else if (ref) {
    const px = ref.x - ctr.x,
      py = ref.y - ctr.y;
    const off = cands.map((v) => Math.abs(px * v.y - py * v.x));
    pick = off[1] < off[0] ? 1 : 0;
    method =
      Math.abs(off[0] - off[1]) < 0.15
        ? "anslått, usikker: klikk nærmere en ende av røret"
        : "anslått fra " + (ref === pickHit ? "klikkpunkt" : "plasseringspunkt");
  }
  if (flip && !small) pick = 1 - pick;
  return {
    exact: false,
    c: ctr,
    d: cands[pick],
    len: Math.hypot(ex, ey),
    fall: 0,
    zLow: min.z,
    zHigh: max.z,
    culvert: c,
    method,
  };
}

// Punkt på aksen nærmest p (i plan), med kote langs fallet.
function onAxis(a, p) {
  let s = (p.x - a.c.x) * a.d.x + (p.y - a.c.y) * a.d.y;
  s = Math.max(-a.len / 2, Math.min(a.len / 2, s));
  return { x: a.c.x + a.d.x * s, y: a.c.y + a.d.y * s, z: a.c.z - a.fall * s, s };
}
