"use strict";
// Snitt langs og på tvers av valgt objekt (for eksempel en stikkrenne).
// Retningen utledes fra objektets avgrensningsboks (meter) og plasseringspunkt.
// Snittplan og snittboks i Workspace API oppgis i millimeter.
const within = (p, ms = 3000) =>
  Promise.race([p, new Promise((r) => setTimeout(() => r("tidsavbrudd"), ms))]);
let sectionTarget = null,
  sectionFlip = false;

let sectionLastKey = "";
function setSectionTarget(target) {
  sectionTarget = target;
  for (const id of ["along", "across", "box", "flip"])
    $(id).disabled = !target;
  // Tøm status og retning bare når et annet objekt velges.
  if (!target) return;
  const key = target.modelId + ":" + target.id;
  if (key !== sectionLastKey) {
    sectionLastKey = key;
    sectionFlip = false;
    $("sectionInfo").textContent = "";
  }
}

async function sectionAxis() {
  const { modelId, id, position } = sectionTarget;
  const [item] = await api.viewer.getObjectBoundingBoxes(modelId, [id]);
  if (!item?.boundingBox) throw Error("Fant ikke avgrensningsboks for objektet.");
  const { min, max } = item.boundingBox;
  const c = {
    x: (min.x + max.x) / 2,
    y: (min.y + max.y) / 2,
    z: (min.z + max.z) / 2,
  };
  const ex = max.x - min.x,
    ey = max.y - min.y,
    ez = max.z - min.z;
  // To mulige diagonaler i plan. Velg den som går nærmest plasseringspunktet.
  const cands = [
    { x: ex, y: ey },
    { x: ex, y: -ey },
  ].map((d) => {
    const l = Math.hypot(d.x, d.y) || 1;
    return { x: d.x / l, y: d.y / l };
  });
  let pick = 0,
    method = "diagonal";
  const small = Math.min(ex, ey) < 0.05 * Math.max(ex, ey);
  if (small) {
    cands[0] = ex >= ey ? { x: 1, y: 0 } : { x: 0, y: 1 };
    method = "akse";
  } else if (position) {
    const px = position.x - c.x,
      py = position.y - c.y;
    const off = cands.map((d) => Math.abs(px * d.y - py * d.x));
    pick = off[1] < off[0] ? 1 : 0;
    method = "plasseringspunkt";
  }
  if (sectionFlip && !small) pick = 1 - pick;
  const d = cands[pick];
  const r = (v) => v && [v.x, v.y, v.z].map((n) => +n.toFixed(2)).join(",");
  window.sectionDebug = "bb " + r(min) + " / " + r(max) + " · pos " + r(position);
  return { c, d, ex, ey, ez, len: Math.hypot(ex, ey), method };
}

function sectionText(a, what) {
  const deg = ((Math.atan2(a.d.y, a.d.x) * 180) / Math.PI).toFixed(1);
  return (
    what +
    " · retning " +
    deg +
    "° (" +
    a.method +
    (sectionFlip ? ", byttet" : "") +
    ") · senter " +
    [a.c.x, a.c.y, a.c.z].map((v) => v.toFixed(2)).join(", ") +
    " m"
  );
}

async function sectionPlane(along) {
  const info = $("sectionInfo");
  try {
    const a = await within(sectionAxis());
    if (a === "tidsavbrudd") throw Error("avgrensningsboks svarte ikke");
    // Lengdesnitt: normal vinkelrett på renna i plan. Tverrsnitt: normal langs renna.
    const n = along ? { x: -a.d.y, y: a.d.x } : { x: a.d.x, y: a.d.y };
    const text = sectionText(a, along ? "Lengdesnitt" : "Tverrsnitt");
    info.textContent = text + " · " + window.sectionDebug;
    await within(api.viewer.removeSectionBox().catch(() => {}));
    await within(api.viewer.removeSectionPlanes());
    const added = await within(
      api.viewer.addSectionPlane({
        directionX: n.x,
        directionY: n.y,
        directionZ: 0,
        positionX: a.c.x * 1000,
        positionY: a.c.y * 1000,
        positionZ: a.c.z * 1000,
      }),
    );
    const pl = await within(api.viewer.getSectionPlanes());
    const fmt = (p) =>
      [p.positionX, p.positionY, p.positionZ, p.directionX, p.directionY, p.directionZ]
        .map((v) => +(+v).toFixed(3))
        .join(",");
    info.textContent =
      text + " · " + window.sectionDebug +
      " · lagt til " + (Array.isArray(added) ? added.map(fmt).join(" | ") : added) +
      " · plan " + (Array.isArray(pl) ? pl.map(fmt).join(" | ") : pl);
  } catch (e) {
    info.textContent = "Kunne ikke lage snitt: " + e.message;
  }
}

async function sectionBox() {
  try {
    const a = await sectionAxis();
    const t = Math.atan2(a.d.y, a.d.x);
    await api.viewer.removeSectionPlanes().catch(() => {});
    await api.viewer.removeSectionBox().catch(() => {});
    await api.viewer.addSectionBox({
      positionX: a.c.x * 1000,
      positionY: a.c.y * 1000,
      positionZ: a.c.z * 1000,
      sizeX: (a.len + 4) * 1000,
      sizeY: 6000,
      sizeZ: (a.ez + 6) * 1000,
      rotationX: 0,
      rotationY: 0,
      rotationZ: Math.sin(t / 2),
      rotationW: Math.cos(t / 2),
    });
    $("sectionInfo").textContent = sectionText(a, "Snittboks");
  } catch (e) {
    $("sectionInfo").textContent = "Kunne ikke lage snittboks: " + e.message;
  }
}

async function clearSections() {
  if (!api) return;
  await api.viewer.removeSectionPlanes().catch(() => {});
  await api.viewer.removeSectionBox().catch(() => {});
  $("sectionInfo").textContent = "Snitt fjernet";
}

$("along").onclick = () => sectionPlane(true);
$("across").onclick = () => sectionPlane(false);
$("box").onclick = sectionBox;
$("clearSection").onclick = clearSections;
$("flip").onclick = () => {
  sectionFlip = !sectionFlip;
  $("sectionInfo").textContent =
    "Retning byttet. Trykk på ønsket snitt på nytt.";
};
