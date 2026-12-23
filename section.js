"use strict";
// Lengdesnitt, tverrsnitt og snittboks for valgt objekt, og kamera rett mot snittet.
// Aksen kommer fra objectAxis() i geo.js. Snitt oppgis i millimeter.
let sectionTarget = null,
  sectionKey = "",
  sectionFlip = false,
  lastSection = null,
  viewSide = 1,
  cameraMethod = null;

function setStatus(text, warn = false) {
  const el = $("sectionInfo");
  el.textContent = text;
  el.classList.toggle("warn", warn);
}

hooks.connect.push((a) => {
  $("sections").hidden = !a.viewer?.addSectionPlane;
});

hooks.target.push((t) => {
  sectionTarget = t;
  for (const id of ["along", "across", "box", "flip", "dims", "cover"])
    $(id).disabled = !t;
  // Status, retning og siste snitt nullstilles bare når et annet objekt velges.
  if (!t) return;
  const k = t.modelId + ":" + t.id;
  const exact = !!culvertData(t)?.exact;
  $("flip").hidden = exact;
  if (k !== sectionKey) {
    sectionKey = k;
    sectionFlip = false;
    lastSection = null;
    $("view").disabled = true;
    setStatus(exact ? "" : "Objektet mangler innløp og utløp i IFC-en. Retningen anslås.");
  }
});

function axisText(a, what) {
  if (a.exact) return what + " · " + a.method;
  const deg = ((Math.atan2(a.d.y, a.d.x) * 180) / Math.PI).toFixed(1);
  return what + " · retning " + deg + "° (" + a.method + (sectionFlip ? ", byttet" : "") + ")";
}

async function removeSections() {
  await quiet(api.viewer.removeSectionBox());
  await quiet(api.viewer.removeSectionPlanes());
}

async function sectionPlane(along) {
  try {
    const a = await objectAxis(sectionTarget, sectionFlip);
    // Lengdesnitt: loddrett plan gjennom aksen. Tverrsnitt: loddrett plan på tvers,
    // ved minste overdekning når IFC-en har det punktet (samme sted som prinsippsnittet).
    const normal = along ? { x: -a.d.y, y: a.d.x, z: 0 } : { x: a.d.x, y: a.d.y, z: 0 };
    const cp = a.culvert?.coverPoint;
    const point = !along && a.exact && cp ? onAxis(a, cp) : a.c;
    await removeSections();
    await within(
      api.viewer.addSectionPlane({
        directionX: normal.x,
        directionY: normal.y,
        directionZ: 0,
        positionX: point.x * 1000,
        positionY: point.y * 1000,
        positionZ: point.z * 1000,
      }),
    );
    lastSection = { along, point, normal, a };
    viewSide = 1;
    $("view").disabled = false;
    const where = !along && a.exact && cp ? " ved minste overdekning" : "";
    setStatus(axisText(a, (along ? "Lengdesnitt" : "Tverrsnitt") + where));
  } catch (e) {
    setStatus("Kunne ikke lage snitt: " + e.message, true);
  }
}

async function sectionBox() {
  try {
    const a = await objectAxis(sectionTarget, sectionFlip);
    const t = Math.atan2(a.d.y, a.d.x);
    // Høyde fra under røret til over vegen, når toppen av vegen er kjent.
    const top = a.culvert?.coverPoint?.top ?? a.zHigh + 2;
    const zMin = a.zLow - 1.5,
      zMax = Math.max(top, a.zHigh) + 1.5;
    await removeSections();
    await within(
      api.viewer.addSectionBox({
        positionX: a.c.x * 1000,
        positionY: a.c.y * 1000,
        positionZ: ((zMin + zMax) / 2) * 1000,
        sizeX: (a.len + 4) * 1000,
        sizeY: 6000,
        sizeZ: (zMax - zMin) * 1000,
        rotationX: 0,
        rotationY: 0,
        rotationZ: Math.sin(t / 2),
        rotationW: Math.cos(t / 2),
      }),
    );
    lastSection = { box: true, point: a.c, normal: { x: -a.d.y, y: a.d.x, z: 0 }, a };
    viewSide = 1;
    $("view").disabled = false;
    setStatus(axisText(a, "Snittboks"));
  } catch (e) {
    setStatus("Kunne ikke lage snittboks: " + e.message, true);
  }
}

// ---------- Kamera ----------
// Workspace API har to måter å styre kameraretningen på: lookAt (eldre) og
// yaw/pitch (nyere, konvensjonen er ikke dokumentert). Panelet prøver lookAt
// først, leser kameraet tilbake og kontrollerer retningen. Virker ikke det,
// prøves de vanlige yaw-konvensjonene. Metoden som virker, huskes.
function cameraDirection(cam) {
  if (cam?.lookAt && cam?.position) {
    const v = {
      x: cam.lookAt.x - cam.position.x,
      y: cam.lookAt.y - cam.position.y,
      z: cam.lookAt.z - cam.position.z,
    };
    const l = Math.hypot(v.x, v.y, v.z);
    if (l > 1e-6) return { x: v.x / l, y: v.y / l, z: v.z / l };
  }
  const q = cam?.quaternion;
  if (q) {
    // Kameraet ser langs lokal −Z: v' = q · (0, 0, −1) · q⁻¹
    return {
      x: -2 * (q.x * q.z + q.w * q.y),
      y: -2 * (q.y * q.z - q.w * q.x),
      z: -(1 - 2 * (q.x * q.x + q.y * q.y)),
    };
  }
  return null;
}

function cameraFor(method, pos, look, dir) {
  if (method === "lookAt")
    return { position: pos, lookAt: look, upDirection: { x: 0, y: 0, z: 1 } };
  const h = Math.atan2(dir.y, dir.x);
  const yaw = { yawA: h, yawB: h - Math.PI / 2, yawC: Math.PI / 2 - h, yawD: -h }[method];
  return { position: pos, yaw, pitch: Math.asin(Math.max(-1, Math.min(1, dir.z))) };
}

async function lookAlong(look, dir, dist) {
  const pos = offset(look, dir, -dist);
  const tries = cameraMethod ? [cameraMethod] : ["lookAt", "yawA", "yawB", "yawC", "yawD"];
  for (const m of tries) {
    try {
      await within(api.viewer.setCamera(cameraFor(m, pos, look, dir), { animationTime: 0 }));
    } catch {
      continue; // denne måten avvises av API-et; prøv neste
    }
    if (cameraMethod) return true;
    const got = cameraDirection(await within(api.viewer.getCamera()).catch(() => null));
    if (!got) {
      cameraMethod = m; // kan ikke kontrolleres; godta
      return true;
    }
    if (got.x * dir.x + got.y * dir.y + got.z * dir.z > 0.98) {
      cameraMethod = m;
      return true;
    }
  }
  cameraMethod = null;
  await quiet(api.viewer.setCamera(cameraFor("lookAt", pos, look, dir), { animationTime: 0 }));
  return false;
}

async function viewSection() {
  if (!lastSection) return setStatus("Lag et snitt først.");
  try {
    const { along, box, point, normal, a } = lastSection;
    // Lengdesnitt og snittboks sees fra siden, tverrsnittet langs røret.
    const dir = { x: normal.x * viewSide, y: normal.y * viewSide, z: 0 };
    const Do = a.culvert?.Do || 1;
    const dist = along || box ? Math.max(a.len * 1.2, 10) : Math.max(Do * 10, 10);
    const look = along || box ? { ...a.c, z: a.c.z + 1 } : { ...point, z: point.z + 0.5 };
    const ok = await lookAlong(look, dir, dist);
    setStatus(
      (ok ? "Kameraet ser rett på snittet" : "Kameraretningen kunne ikke kontrolleres") +
        ". Trykk igjen for å se fra andre siden.",
    );
    viewSide = -viewSide;
  } catch (e) {
    setStatus("Kunne ikke flytte kameraet: " + e.message, true);
  }
}

$("along").onclick = () => sectionPlane(true);
$("across").onclick = () => sectionPlane(false);
$("box").onclick = sectionBox;
$("view").onclick = viewSection;
$("flip").onclick = () => {
  sectionFlip = !sectionFlip;
  setStatus("Retning byttet. Trykk på ønsket snitt på nytt.");
};
$("clearSection").onclick = async () => {
  if (!api) return;
  await removeSections();
  for (const fn of hooks.clear) await fn();
  lastSection = null;
  $("view").disabled = true;
  setStatus("Snitt og mål fjernet");
};
