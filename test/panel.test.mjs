// Kjør: npm test
// Testene bruker oppdiktede koordinater, ingen prosjektdata.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DBL, LEN, STR, fakeApi, loadPanel, prop, sleep, svg64 } from "./harness.mjs";

const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;
const set = (name, properties) => ({ name, properties });

// A: eldre eksport der koordinatene er IfcLengthMeasure (Connect gir mm). Uten punkt for overdekning.
const A = {
  modelId: "m1",
  id: 10,
  class: "IFCFLOWSEGMENT",
  product: { name: "Testprosjekt VA, TS_Tr1, Stikkrenne" },
  bbox: { min: { x: 999.65, y: 1999.65, z: 50.05 }, max: { x: 1008.35, y: 2006.35, z: 51.1 } },
  properties: [
    set("GH_DREN-VA", [
      prop("GH13_Dimensjon", 600),
      prop("GH14_Rørmateriale", "Betong", STR),
      prop("GH17_Lengde", 10.008),
    ]),
    set("GH_Prinsipptegning", [
      prop("Prinsipptegning", svg64(), STR),
      prop("PT01_Innløp_X", 1000000, LEN),
      prop("PT01_Innløp_Y", 2000000, LEN),
      prop("PT01_Innløp_Z_BunnInnv", 50400, LEN),
      prop("PT02_Utløp_X", 1008000, LEN),
      prop("PT02_Utløp_Y", 2006000, LEN),
      prop("PT02_Utløp_Z_BunnInnv", 50000, LEN),
      prop("PT03_Utvendig_diameter_mm", 700),
      prop("PT04_Overdekning_min_m", 800, LEN),
    ]),
  ],
};
// B: ny eksport med tall i meter og lagret punkt for minste overdekning.
const ptB = [
  prop("Prinsipptegning", svg64(), STR),
  prop("PT01_Innløp_X", 1100),
  prop("PT01_Innløp_Y", 2100),
  prop("PT01_Innløp_Z_BunnInnv", 60.0),
  prop("PT02_Utløp_X", 1100),
  prop("PT02_Utløp_Y", 2110),
  prop("PT02_Utløp_Z_BunnInnv", 59.9),
  prop("PT03_Utvendig_diameter_mm", 450),
  prop("PT04_Overdekning_min_m", 1.03),
  prop("PT13_Overdekning_min_X", 1100),
  prop("PT13_Overdekning_min_Y", 2104),
  prop("PT14_Topp_veg_Z", 61.4),
  prop("PT15_Topp_rør_utv_Z", 60.37),
  prop("PT16_Overdekning_krav_m", 1.0),
];
const ghB = set("GH_DREN-VA", [prop("GH13_Dimensjon", 400), prop("GH14_Rørmateriale", "DV", STR)]);
const B = {
  modelId: "m1",
  id: 20,
  class: "IFCFLOWSEGMENT",
  product: { name: "Testprosjekt VA, TS_Tr2, Stikkrenne" },
  properties: [ghB, set("GH_Prinsipptegning", ptB)],
};
const Bbunn = {
  modelId: "m1",
  id: 21,
  class: "IFCFLOWSEGMENT",
  product: { name: "Testprosjekt VA, TS_Tr2, Stikkrenne_BunnInnv" },
  properties: [ghB, set("GH_Prinsipptegning", ptB)],
};
// C: bare tegning, uten innløp og utløp. Retningen må anslås fra boksen.
const C = {
  modelId: "m1",
  id: 30,
  class: "IFCFLOWSEGMENT",
  product: { name: "Testprosjekt VA, TS_Tr3, Stikkrenne" },
  bbox: { min: { x: 0, y: 0, z: 10 }, max: { x: 6, y: 8, z: 10.5 } },
  properties: [set("GH_VA-DREN", [prop("Prinsipptegning", svg64(), STR)])],
};
// K: kumbilde med innebygd PNG (fra Multi-Vis Felt).
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const K = {
  modelId: "m2",
  id: 40,
  class: "IFCDISTRIBUTIONCHAMBERELEMENT",
  product: { name: "Kum K1" },
  properties: [
    set("Multi-Vis", [
      prop("Kumbilde", svg64(`<image href="data:image/png;base64,${png}" width="10" height="10"/>`), STR),
    ]),
  ],
};
// U: tegning med ekstern lenke skal avvises.
const U = {
  modelId: "m2",
  id: 50,
  class: "IFCFLOWSEGMENT",
  product: { name: "Ugyldig" },
  properties: [set("X", [prop("Prinsipptegning", svg64('<image href="https://evil.test/a.png"/>'), STR)])],
};
const objects = [A, B, Bbunn, C, K, U];

async function panel() {
  const api = fakeApi(objects);
  const p = await loadPanel({ api });
  return { api, p, last: (name) => api.calls.filter((c) => c[0] === name).at(-1)?.[1] };
}

test("kobler til og viser snitt og kontroll", async () => {
  const { p } = await panel();
  assert.equal(p.$("mode").textContent, "Tilkoblet");
  assert.equal(p.$("sections").hidden, false);
  assert.equal(p.$("control").hidden, false);
});

test("objektnavn, varsel og eksakt akse fra lengder i mm", async () => {
  const { p, last } = await panel();
  await p.select(A);
  assert.match(p.$("meta").textContent, /TS_Tr1/);
  assert.equal(p.$("drawing").hidden, false);
  assert.equal(p.$("coverWarn").hidden, false);
  assert.match(p.$("coverWarn").textContent, /0,80 m.*1,0 m/);
  assert.equal(p.$("flip").hidden, true, "Bytt retning trengs ikke med eksakt akse");
  await p.click("along");
  const [pl] = last("addSectionPlane");
  // d = (0,8; 0,6) → normal (−0,6; 0,8). Senter i rørets midthøyde: 50,2 + 0,3.
  assert.ok(near(pl.directionX, -0.6) && near(pl.directionY, 0.8), JSON.stringify(pl));
  assert.ok(near(pl.positionX, 1004000, 1) && near(pl.positionY, 2003000, 1));
  assert.ok(near(pl.positionZ, 50500, 1), "positionZ " + pl.positionZ);
  assert.match(p.$("sectionInfo").textContent, /akse fra IFC/);
});

test("tverrsnitt ved minste overdekning og overdekning fra lagret punkt", async () => {
  const { p, last } = await panel();
  await p.select(B);
  assert.equal(p.$("coverWarn").hidden, true, "1,03 m oppfyller kravet");
  await p.click("across");
  const [pl] = last("addSectionPlane");
  assert.ok(near(pl.directionX, 0) && near(pl.directionY, 1));
  // Punktet (1100, 2104) ligger 1 m før senteret; kote 59,95 + 0,2 + 0,01.
  assert.ok(near(pl.positionY, 2104000, 1), "positionY " + pl.positionY);
  assert.ok(near(pl.positionZ, 60160, 1), "positionZ " + pl.positionZ);
  assert.match(p.$("sectionInfo").textContent, /ved minste overdekning/);
  await p.click("cover");
  const [[m]] = [last("addMeasurementMarkups")];
  assert.ok(near(m[0].start.positionZ, 60370, 1) && near(m[0].end.positionZ, 61400, 1));
  const [[t]] = [last("addTextMarkup")];
  assert.match(t[0].text, /1,03 m \(krav 1,0 m OK\)/);
});

test("mål: lengde, fall og koter ved innløp og utløp", async () => {
  const { p, last } = await panel();
  await p.select(A);
  await p.click("dims");
  const [[m]] = [last("addMeasurementMarkups")];
  assert.ok(near(m[0].start.positionX, 1000000, 1) && near(m[0].start.positionZ, 50700, 1));
  assert.ok(near(m[0].end.positionX, 1008000, 1) && near(m[0].end.positionZ, 50300, 1));
  const [[s]] = [last("addSlopeMeasurementMarkups")];
  assert.ok(near(s[0].start.positionZ, 50400, 1) && near(s[0].end.positionZ, 50000, 1));
  const [[t]] = [last("addTextMarkup")];
  const texts = t.map((x) => x.text).join(" | ");
  assert.match(texts, /TS_Tr1 · Betong DN 600 · L 10,01 m · fall 4,00 %/);
  assert.match(texts, /Innløp · bunn innv\. 50,40/);
  assert.match(texts, /Utløp · bunn innv\. 50,00/);
});

test("overdekning ved klikk på veg når punktet mangler", async () => {
  const { p, last, api } = await panel();
  await p.select(A);
  await p.click("cover");
  assert.match(p.$("sectionInfo").textContent, /Klikk på vegoverflaten/);
  p.emit("viewer.onPicked", { position: { x: 1004.5, y: 2003, z: 52 }, objectRuntimeId: 999 });
  await sleep(60);
  const [[m]] = [last("addMeasurementMarkups")];
  // s = 0,4 m langs aksen: senter 50,5 − 0,016; topp rør + 0,35.
  assert.ok(near(m[0].start.positionZ, 50834, 1), "topp rør " + m[0].start.positionZ);
  assert.match(p.$("sectionInfo").textContent, /1,17 m \(krav 1,0 m OK\)/);
  assert.ok(api.calls.some((c) => c[0] === "addTextMarkup"));
});

test("snitt uten innløp og utløp bruker klikkpunkt og kan bytte retning", async () => {
  const { p, last } = await panel();
  p.emit("viewer.onPicked", { position: { x: 0.5, y: 7.5, z: 10.2 }, objectRuntimeId: 30 });
  await p.select(C);
  assert.equal(p.$("flip").hidden, false);
  await p.click("along");
  let [pl] = last("addSectionPlane");
  // Klikk nær (0, 8): diagonalen går fra (0, 8) til (6, 0), d = (0,6; −0,8).
  assert.ok(near(Math.abs(pl.directionX), 0.8) && near(Math.abs(pl.directionY), 0.6), JSON.stringify(pl));
  assert.ok(pl.directionX * pl.directionY > 0, "normalen står på diagonalen (0,8) → (6,0)");
  await p.click("flip");
  await p.click("along");
  [pl] = last("addSectionPlane");
  assert.ok(pl.directionX * pl.directionY < 0, "byttet retning");
});

test("kamera rett mot snittet, også når API-et bare godtar yaw", async () => {
  const { p, api, last } = await panel();
  await p.select(A);
  await p.click("along");
  await p.click("view");
  let [cam] = last("setCamera");
  assert.ok(cam.lookAt, "første forsøk med lookAt");
  assert.match(p.$("sectionInfo").textContent, /ser rett på snittet/);
  // Nytt panel der kameraet ignorerer lookAt og bruker yaw = h − 90°.
  const r = await panel();
  r.api.camera.set = (c) => {
    const yaw = c.yaw ?? null;
    r.cam = yaw === null ? r.cam : { yaw };
    r.pos = c.position;
  };
  r.api.camera.get = () => {
    const yaw = r.cam?.yaw ?? 0;
    const h = yaw + Math.PI / 2;
    return { position: r.pos, lookAt: { x: r.pos.x + Math.cos(h), y: r.pos.y + Math.sin(h), z: r.pos.z } };
  };
  await r.p.select(A);
  await r.p.click("along");
  await r.p.click("view", 120);
  [cam] = r.last("setCamera");
  assert.ok(cam.yaw !== undefined, "fant yaw-konvensjonen");
  const h = cam.yaw + Math.PI / 2;
  assert.ok(near(Math.cos(h), -0.6, 1e-6) && near(Math.sin(h), 0.8, 1e-6));
  assert.match(r.p.$("sectionInfo").textContent, /ser rett på snittet/);
});

test("kamera: lookAt som avvises med feil gir neste metode", async () => {
  const { p, api, last } = await panel();
  const setCamera = api.viewer.setCamera;
  api.viewer.setCamera = (c, o) => (c.lookAt ? Promise.reject(Error("ukjent felt")) : setCamera(c, o));
  api.camera.get = () => ({ position: { x: 0, y: 0, z: 0 }, quaternion: null });
  await p.select(A);
  await p.click("along");
  await p.click("view", 120);
  const [cam] = last("setCamera");
  assert.ok(cam.yaw !== undefined && !cam.lookAt, "brukte yaw etter at lookAt ble avvist");
  assert.doesNotMatch(p.$("sectionInfo").textContent, /Kunne ikke/);
});

test("kontroll: liste, sortering, fargekart og klikk for å velge", async () => {
  const { p, api, last } = await panel();
  await p.click("scan", 150);
  const rows = [...p.$("culverts").querySelectorAll("button")].map((b) => b.textContent);
  assert.equal(rows.length, 2, "rør og bunnlinje for TS_Tr2 er samme renne: " + rows);
  assert.match(rows[0], /TS_Tr1.*0,80 m ⚠/);
  assert.match(rows[1], /TS_Tr2.*1,03 m/);
  assert.match(p.$("controlInfo").textContent, /1 av 2 stikkrenner/);
  p.$("onlyBad").checked = true;
  p.$("onlyBad").dispatchEvent(new p.window.Event("change"));
  assert.equal(p.$("culverts").querySelectorAll("button").length, 1);
  await p.click("colorize");
  const states = api.calls.filter((c) => c[0] === "setObjectState").map((c) => c[1]);
  assert.ok(states.some(([sel, s]) => s.color === "#d62828" && sel.modelObjectIds[0].objectRuntimeIds.includes(10)));
  assert.ok(states.some(([sel, s]) => s.color === "#2e9e5b" && sel.modelObjectIds[0].objectRuntimeIds.length === 2));
  await p.click("uncolor");
  assert.equal(last("setObjectState")[1].color, "reset");
  p.$("culverts").querySelector("button").click();
  await sleep(300);
  const [sel, mode] = last("setSelection");
  assert.equal(mode, "set");
  assert.deepEqual([...sel.modelObjectIds[0].objectRuntimeIds], [10]);
  assert.match(p.$("meta").textContent, /TS_Tr1/, "utvalget viser renna i panelet");
});

test("kumbilde med innebygd PNG vises, ekstern lenke avvises", async () => {
  const { p } = await panel();
  await p.select(K);
  assert.equal(p.$("drawing").hidden, false, p.$("message").textContent);
  assert.match(p.$("origin").textContent, /Kumbilde/);
  assert.equal(p.$("coverWarn").hidden, true);
  await p.select(U);
  assert.equal(p.$("drawing").hidden, true);
  assert.match(p.$("message").textContent, /eksterne lenker/);
});

test("fjern snitt og mål fjerner pluginens markeringer", async () => {
  const { p, api, last } = await panel();
  await p.select(B);
  await p.click("dims");
  await p.click("cover");
  await p.click("clearSection");
  const removed = last("removeMarkups")?.[0] || [];
  assert.ok(api.calls.some((c) => c[0] === "removeSectionPlanes"));
  assert.ok(removed.length > 0, "fjernet egne markeringer");
  assert.match(p.$("sectionInfo").textContent, /fjernet/);
});

test("lokal test uten Connect viser eksempler", async () => {
  const p = await loadPanel({ api: fakeApi([]), embedded: false });
  await sleep(80);
  assert.equal(p.$("mode").textContent, "Lokal test");
  assert.equal(p.$("drawing").hidden, false);
  assert.equal(p.$("sections").hidden, true);
});
