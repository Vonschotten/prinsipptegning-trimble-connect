"use strict";
// Snitt langs og på tvers av valgt objekt (for eksempel en stikkrenne).
// Retningen utledes fra objektets avgrensningsboks (meter) og plasseringspunkt.
// Snittplan og snittboks i Workspace API oppgis i millimeter.
const within = (p, ms = 3000) =>
  Promise.race([p, new Promise((r) => setTimeout(() => r("tidsavbrudd"), ms))]);
let sectionTarget = null,
  sectionFlip = false;

let sectionLastKey = "",
  lastPick = null;
// Klikkpunktet på objektet ligger på overflaten, altså nær rørets akse.
window.onViewerEvent = (event, data) => {
  if (event !== "viewer.onPicked") return;
  const p = data?.data ?? data;
  if (p?.position) lastPick = p;
};
function setSectionTarget(target) {
  sectionTarget = target;
  for (const id of ["along", "across", "box", "flip", "dims", "cover"])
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
    method = "diagonal, usikker";
  const small = Math.min(ex, ey) < 0.05 * Math.max(ex, ey);
  const inside = (p) =>
    p &&
    p.x > min.x - 1 && p.x < max.x + 1 &&
    p.y > min.y - 1 && p.y < max.y + 1;
  // Plasseringspunkt eller klikkpunkt innenfor boksen avgjør diagonalen.
  const pickHit =
    lastPick && (!lastPick.objectRuntimeId || lastPick.objectRuntimeId === id)
      ? lastPick.position
      : null;
  const ref = inside(pickHit) ? pickHit : inside(position) ? position : null;
  if (small) {
    cands[0] = ex >= ey ? { x: 1, y: 0 } : { x: 0, y: 1 };
    method = "akse";
  } else if (ref) {
    const px = ref.x - c.x,
      py = ref.y - c.y;
    const off = cands.map((d) => Math.abs(px * d.y - py * d.x));
    pick = off[1] < off[0] ? 1 : 0;
    // Nær senteret skiller ikke punktet diagonalene.
    method =
      Math.abs(off[0] - off[1]) < 0.15
        ? "usikker, klikk nærmere en ende"
        : ref === pickHit
          ? "klikkpunkt"
          : "plasseringspunkt";
  }
  if (sectionFlip && !small) pick = 1 - pick;
  const d = cands[pick];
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
    ")"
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
    await within(api.viewer.removeSectionBox().catch(() => {}));
    await within(api.viewer.removeSectionPlanes());
    await within(
      api.viewer.addSectionPlane({
        directionX: n.x,
        directionY: n.y,
        directionZ: 0,
        positionX: a.c.x * 1000,
        positionY: a.c.y * 1000,
        positionZ: a.c.z * 1000,
      }),
    );
    info.textContent = text;
  } catch (e) {
    info.textContent = "Kunne ikke lage snitt: " + e.message;
  }
}

async function sectionBox() {
  try {
    const a = await sectionAxis();
    const t = Math.atan2(a.d.y, a.d.x);
    await within(api.viewer.removeSectionPlanes().catch(() => {}));
    await within(api.viewer.removeSectionBox().catch(() => {}));
    await within(api.viewer.addSectionBox({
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
    }));
    $("sectionInfo").textContent = sectionText(a, "Snittboks");
  } catch (e) {
    $("sectionInfo").textContent = "Kunne ikke lage snittboks: " + e.message;
  }
}

async function clearSections() {
  if (!api) return;
  await within(api.viewer.removeSectionPlanes().catch(() => {}));
  await within(api.viewer.removeSectionBox().catch(() => {}));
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
