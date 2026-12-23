"use strict";
const $ = (id) => document.getElementById(id);
// Modulene (snitt, mål, kontroll) melder seg på her: target = valgt objekt,
// event = hendelser fra Connect, connect = API-et er klart.
const hooks = { target: [], event: [], connect: [], clear: [] };
function emit(kind, ...args) {
  for (const fn of hooks[kind]) {
    try {
      fn(...args);
    } catch (e) {
      console.error(e);
    }
  }
}
const local = window.parent === window;
const img = $("drawing"),
  stage = $("stage"),
  choice = $("choice");
let api,
  revision = 0,
  drawings = [],
  url,
  scale = 1,
  x = 0,
  y = 0,
  drag,
  pending;
function transform() {
  const maxX = ((scale - 1) * stage.clientWidth) / 2,
    maxY = ((scale - 1) * stage.clientHeight) / 2;
  x = Math.min(maxX, Math.max(-maxX, x));
  y = Math.min(maxY, Math.max(-maxY, y));
  img.style.transform =
    "translate(" + x + "px," + y + "px) scale(" + scale + ")";
  $("scale").value = Math.round(scale * 100) + " %";
}
function zoom(factor, dx = 0, dy = 0) {
  if (img.hidden) return;
  const old = scale;
  scale = Math.min(16, Math.max(1, scale * factor));
  x = dx + ((x - dx) * scale) / old;
  y = dy + ((y - dy) * scale) / old;
  transform();
}
function fit() {
  x = y = 0;
  scale = 1;
  transform();
}
$("in").onclick = () => zoom(1.4);
$("out").onclick = () => zoom(1 / 1.4);
$("fit").onclick = fit;
stage.ondblclick = () => (scale > 1 ? fit() : zoom(2));
stage.addEventListener(
  "wheel",
  (e) => {
    if (img.hidden || e.ctrlKey) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoom(
      e.deltaY < 0 ? 1.18 : 1 / 1.18,
      e.clientX - r.left - r.width / 2,
      e.clientY - r.top - r.height / 2,
    );
  },
  { passive: false },
);
img.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  img.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX - x, y: e.clientY - y };
};
img.onpointermove = (e) => {
  if (drag?.id === e.pointerId) {
    x = e.clientX - drag.x;
    y = e.clientY - drag.y;
    transform();
  }
};
img.onlostpointercapture = () => (drag = null);
stage.onkeydown = (e) => {
  if (img.hidden) return;
  switch (e.key) {
    case "+":
    case "=":
      zoom(1.4);
      break;
    case "-":
      zoom(1 / 1.4);
      break;
    case "0":
      fit();
      break;
    case "ArrowLeft":
      x += 30;
      break;
    case "ArrowRight":
      x -= 30;
      break;
    case "ArrowUp":
      y += 30;
      break;
    case "ArrowDown":
      y -= 30;
      break;
    default:
      return;
  }
  e.preventDefault();
  transform();
};
// Høyden på tegningsfeltet følger tegningens format, slik at en liggende
// tegning fyller bredden uten tomrom over og under.
function sizeStage() {
  const r = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
  if (img.hidden || !r) return stage.style.removeProperty("--stage-h");
  const h = Math.min(Math.max(stage.clientWidth / r, 220), window.innerHeight * 0.8);
  stage.style.setProperty("--stage-h", Math.round(h) + "px");
}
new ResizeObserver(() => {
  sizeStage();
  transform();
}).observe(stage);
function clearImage(message) {
  img.hidden = true;
  img.onerror = img.onload = null;
  img.removeAttribute("src");
  if (url) URL.revokeObjectURL(url);
  url = null;
  drag = null;
  fit();
  sizeStage();
  $("message").textContent = message;
  $("origin").textContent = "";
  for (const id of ["in", "out", "fit"]) $(id).disabled = true;
}
function reset(meta, msg) {
  emit("target", null);
  drawings = [];
  choice.hidden = true;
  choice.replaceChildren();
  $("meta").textContent = meta;
  $("available").textContent = "";
  clearImage(msg);
}
function display() {
  clearImage("");
  const item = drawings[choice.selectedIndex];
  if (!item) return;
  try {
    if (item.error) throw Error(item.error);
    const blob = decodeSvg(item.value);
    url = URL.createObjectURL(blob);
    img.onerror = () =>
      clearImage("Nettleseren kunne ikke vise SVG-tegningen.");
    img.onload = sizeStage;
    img.src = url;
    img.hidden = false;
    for (const id of ["in", "out", "fit"]) $(id).disabled = false;
    $("origin").textContent = [
      item.set,
      item.field,
      item.value.length.toLocaleString("nb-NO") + " tegn",
    ]
      .filter(Boolean)
      .join(" · ");
  } catch (e) {
    clearImage(e.message);
  }
}
choice.onchange = display;
function render(obj, id) {
  const props = (obj.properties || []).flatMap((p) => p.properties || []);
  const name =
    obj.name ||
    obj.product?.name ||
    props.find((p) => key(p.name) === "name" || key(p.name) === "navn")?.value;
  $("meta").textContent = [name, obj.class, "ID " + id]
    .filter(Boolean)
    .join(" · ");
  $("available").textContent =
    "Tilgjengelige egenskapssett: " +
    ((obj.properties || [])
      .map((s) => s.name)
      .filter(Boolean)
      .join(", ") || "Ingen navngitte sett");
  const field = $("field").value.trim(),
    pset = $("pset").value.trim();
  try {
    // Flere egenskaper kan oppgis med komma, f.eks. «Prinsipptegning, Kumbilde».
    const names = field.split(",").map((n) => n.trim()).filter(Boolean);
    drawings = (names.length ? names : [""]).flatMap((n) =>
      findDrawings(obj, n, pset),
    );
  } catch (e) {
    return clearImage(e.message);
  }
  if (!drawings.length)
    return clearImage(
      "Fant ikke «" +
        field +
        "»" +
        (pset ? " i «" + pset + "»" : "") +
        " på objektet. Kontroller navn under IFC-egenskaper.",
    );
  drawings.forEach((d, i) =>
    choice.add(new Option((d.set || "Uten navn") + " · " + d.field, String(i))),
  );
  choice.hidden = drawings.length < 2;
  display();
}
function demo() {
  const i = Number($("example").value);
  $("editor").hidden = i !== 3;
  const value = i === 3 ? $("paste").value : samples[i];
  render(
    {
      class: i === 2 ? "IfcPipeSegment" : "IfcDistributionChamberElement",
      name: ["OV01", "OV02", "OV 200", "Egen tekst"][i],
      properties: [
        {
          name: "GH_VA-DREN",
          properties: i === 2 ? [] : [{ name: "Prinsipptegning", value }],
        },
      ],
    },
    i + 1,
  );
}
async function update() {
  const token = ++revision;
  reset("Leser utvalg", "Henter egenskaper …");
  if (local) return demo();
  if (!api) return location.reload();
  try {
    const selection = await api.viewer.getSelection();
    if (token !== revision) return;
    const groups = selection.filter((g) => g.objectRuntimeIds?.length);
    const count = groups.reduce((n, g) => n + g.objectRuntimeIds.length, 0);
    if (!count)
      return reset(
        "Ingen objekter valgt",
        "Velg en kum eller et annet IFC-objekt i 3D-visningen.",
      );
    if (count !== 1 || groups.length !== selection.length)
      return reset(
        "Flere objekter valgt",
        "Velg ett enkelt objekt for å se tilhørende tegning.",
      );
    const {
      modelId,
      objectRuntimeIds: [id],
    } = groups[0];
    const result = await api.viewer.getObjectProperties(modelId, [id]);
    if (token !== revision) return;
    const obj = result.find((item) => item.id === id);
    if (!obj)
      return reset(
        "ID " + id,
        "Fant ingen objektdata. Kontroller at modellen er ferdig lastet.",
      );
    render(obj, id);
    emit("target", {
      modelId,
      id,
      position: obj.position,
      properties: obj.properties || [],
      name: obj.name || obj.product?.name || "",
      cls: obj.class || "",
    });
  } catch {
    if (token === revision)
      reset(
        "Kunne ikke lese objektet",
        "Kontroller modelltilgang og prøv oppdateringsknappen.",
      );
  }
}
function selectionChanged(event, data) {
  emit("event", event, data);
  if (event !== "viewer.onSelectionChanged" || !api) return;
  ++revision;
  reset("Leser utvalg", "Henter egenskaper …");
  clearTimeout(pending);
  pending = setTimeout(update, 100);
}
async function start() {
  $("refresh").onclick = $("apply").onclick = update;
  if (local) {
    $("mode").textContent = "Lokal test";
    $("local").hidden = false;
    $("example").onchange = $("show").onclick = update;
    return update();
  }
  $("refresh").disabled = true;
  try {
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(Error("Tidsavbrudd")), 15000),
    );
    if (!window.TrimbleConnectWorkspace) {
      const script = document.createElement("script");
      script.src =
        "https://components.connect.trimble.com/trimble-connect-workspace-api/index.js";
      const ready = new Promise((resolve, reject) => {
        script.onload = resolve;
        script.onerror = reject;
      });
      document.head.append(script);
      await Promise.race([ready, timeout]);
    }
    api = await Promise.race([
      TrimbleConnectWorkspace.connect(window.parent, selectionChanged),
      timeout,
    ]);
    if (!api.viewer?.getSelection || !api.viewer?.getObjectProperties)
      throw Error("Viewer API mangler");
    $("mode").textContent = "Tilkoblet";
    emit("connect", api);
    await update();
  } catch {
    api = null;
    $("mode").textContent = "Frakoblet";
    reset(
      "Ingen tilkobling",
      "Åpne panelet i Trimble Connect sin 3D-visning. Kontroller tilgang til Trimble Workspace API og trykk på oppdateringsknappen.",
    );
  } finally {
    $("refresh").disabled = false;
  }
}
// Start når alle skript er lastet, slik at modulene har meldt seg på.
if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", start);
else start();
