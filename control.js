"use strict";
// Kontroll av alle stikkrenner i lastede modeller: minste overdekning mot kravet,
// fargekart og klikk for å velge og zoome til renna. Leser objekter med
// egenskapssettet GH_Prinsipptegning (PT01–PT17).
const OK_COLOR = "#2e9e5b",
  BAD_COLOR = "#d62828";
let culverts = [],
  scanning = false;

function controlStatus(text, warn = false) {
  const el = $("controlInfo");
  el.textContent = text;
  el.classList.toggle("warn", warn);
}

hooks.connect.push((a) => {
  $("control").hidden = !(a.viewer?.getObjects && a.viewer?.getObjectProperties);
});

hooks.event.push((event) => {
  if (event === "viewer.onModelStateChanged" && culverts.length)
    controlStatus("Modellene er endret. Trykk «Les inn» for å oppdatere listen.");
});

function addIds(map, modelId, objects) {
  if (!map.has(modelId)) map.set(modelId, new Set());
  for (const o of objects || []) if (o?.id != null) map.get(modelId).add(o.id);
}
const countIds = (map) => [...map.values()].reduce((n, s) => n + s.size, 0);

// Kandidater: prøv å filtrere på IFC-klasse først, ellers alle objekter.
async function candidates() {
  const found = new Map();
  for (const cls of ["IFCFLOWSEGMENT", "IfcFlowSegment", "IFCPIPESEGMENT", "IfcPipeSegment"]) {
    try {
      const res = await within(api.viewer.getObjects({ parameter: { class: cls } }), 30000);
      for (const m of res || []) addIds(found, m.modelId, m.objects);
    } catch {
      // Klassefilter støttes ikke; prøv neste eller alle objekter.
    }
  }
  if (countIds(found)) return found;
  const all = await within(api.viewer.getObjects(), 60000);
  for (const m of all || [])
    addIds(
      found,
      m.modelId,
      (m.objects || []).filter((o) => !o.class || /FLOW|PIPE|PROXY|CHAMBER|DISTRIBUTION/i.test(o.class)),
    );
  return found;
}

function selectorFor(items) {
  const byModel = new Map();
  for (const { modelId, id } of items) {
    if (!byModel.has(modelId)) byModel.set(modelId, []);
    byModel.get(modelId).push(id);
  }
  return {
    modelObjectIds: [...byModel].map(([modelId, ids]) => ({ modelId, objectRuntimeIds: ids })),
  };
}

// Rør og bunnlinje med samme innløp hører til samme renne.
function group(found) {
  const groups = new Map();
  for (const t of found) {
    const c = culvertData(t);
    const k =
      t.modelId + "|" + (c.inlet ? c.inlet.x.toFixed(2) + "," + c.inlet.y.toFixed(2) : t.id);
    let g = groups.get(k);
    if (!g) {
      g = { modelId: t.modelId, name: shortName(t.name) || "ID " + t.id, c, objects: [], main: t };
      groups.set(k, g);
    }
    g.objects.push({ modelId: t.modelId, id: t.id });
    // Hovedobjektet er selve røret, ikke bunnlinja.
    if (/bunn/i.test(g.main.name) && !/bunn/i.test(t.name)) {
      g.main = t;
      g.c = c;
    }
  }
  const list = [...groups.values()];
  // Like navn (flere rør i samme renne) får løpenummer.
  const count = {};
  for (const g of list) count[g.name] = (count[g.name] || 0) + 1;
  const seen = {};
  for (const g of list) {
    g.ok = g.c.coverMin === undefined ? null : g.c.coverMin >= g.c.krav;
    if (count[g.name] > 1) g.label = g.name + " (" + (seen[g.name] = (seen[g.name] || 0) + 1) + ")";
    else g.label = g.name;
  }
  const rank = (g) => (g.ok === false ? 0 : g.ok === null ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b) || (a.c.coverMin ?? 99) - (b.c.coverMin ?? 99));
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function renderList() {
  const only = $("onlyBad").checked;
  const ul = $("culverts");
  ul.replaceChildren();
  for (const g of culverts) {
    if (only && g.ok !== false) continue;
    const b = el("button", g.ok === false ? "bad" : g.ok ? "ok" : "");
    const c = g.c;
    b.append(
      el("span", "", g.label + (c.dn ? " · DN " + c.dn : "") + (c.material ? " " + c.material : "")),
      el("span", "num", c.coverMin !== undefined ? nb(c.coverMin) + " m" + (g.ok === false ? " ⚠" : "") : "–"),
    );
    b.title =
      c.coverMin !== undefined
        ? "Minste overdekning " + nb(c.coverMin) + " m, krav " + nb(c.krav, 1) + " m. Klikk for å velge og zoome."
        : "Mangler overdekning i IFC-en. Klikk for å velge og zoome.";
    b.onclick = () => focusCulvert(g);
    const li = el("li");
    li.append(b);
    ul.append(li);
  }
  const bad = culverts.filter((g) => g.ok === false).length;
  const krav = [...new Set(culverts.map((g) => g.c.krav))];
  controlStatus(
    culverts.length
      ? bad +
          " av " +
          culverts.length +
          " stikkrenner har minste overdekning under kravet" +
          (krav.length === 1 ? " på " + nb(krav[0], 1) + " m." : ".")
      : "Fant ingen objekter med egenskapssettet GH_Prinsipptegning i de lastede modellene.",
    bad > 0,
  );
}

async function scan() {
  if (scanning || !api) return;
  scanning = true;
  $("scan").disabled = true;
  try {
    controlStatus("Leser objekter …");
    const cand = await candidates();
    const total = countIds(cand);
    let done = 0;
    const found = [];
    for (const [modelId, ids] of cand) {
      const list = [...ids];
      for (let i = 0; i < list.length; i += 200) {
        const part = list.slice(i, i + 200);
        const props = await within(api.viewer.getObjectProperties(modelId, part), 30000);
        for (const o of props || []) {
          const t = {
            modelId,
            id: o.id,
            properties: o.properties || [],
            name: o.name || o.product?.name || "",
          };
          if (findProp(t.properties, "PT04_Overdekning_min_m", "PT01_Innløp_X")) found.push(t);
        }
        done += part.length;
        controlStatus("Leser egenskaper … " + done + " av " + total);
      }
    }
    culverts = group(found);
    $("colorize").disabled = !culverts.length;
    renderList();
  } catch (e) {
    controlStatus("Kunne ikke lese modellene: " + e.message, true);
  } finally {
    scanning = false;
    $("scan").disabled = false;
  }
}

async function focusCulvert(g) {
  try {
    const sel = selectorFor([{ modelId: g.modelId, id: g.main.id }]);
    await within(api.viewer.setSelection(sel, "set"));
    await quiet(api.viewer.setCamera(sel, { animationTime: 400 }));
  } catch (e) {
    controlStatus("Kunne ikke velge " + g.label + ": " + e.message, true);
  }
}

async function colorize() {
  try {
    const ok = culverts.filter((g) => g.ok === true).flatMap((g) => g.objects);
    const bad = culverts.filter((g) => g.ok === false).flatMap((g) => g.objects);
    if (ok.length) await within(api.viewer.setObjectState(selectorFor(ok), { color: OK_COLOR }));
    if (bad.length) await within(api.viewer.setObjectState(selectorFor(bad), { color: BAD_COLOR }));
    $("uncolor").disabled = false;
    controlStatus("Fargekart: rødt under kravet, grønt oppfyller kravet.");
  } catch (e) {
    controlStatus("Kunne ikke farge objektene: " + e.message, true);
  }
}

async function uncolor() {
  try {
    const all = culverts.flatMap((g) => g.objects);
    if (all.length) await within(api.viewer.setObjectState(selectorFor(all), { color: "reset" }));
    $("uncolor").disabled = true;
    controlStatus("Fargene er tilbakestilt.");
  } catch (e) {
    controlStatus("Kunne ikke tilbakestille fargene: " + e.message, true);
  }
}

$("scan").onclick = scan;
// Les inn automatisk første gang seksjonen åpnes.
$("control").ontoggle = () => {
  if ($("control").open && !culverts.length && !scanning && api) scan();
};
$("colorize").onclick = colorize;
$("uncolor").onclick = uncolor;
$("onlyBad").onchange = renderList;
