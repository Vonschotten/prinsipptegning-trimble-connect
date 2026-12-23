// Laster panelet i jsdom med en simulert Trimble Connect Workspace API.
// Alle kall til API-et registreres i `calls`, slik at testene kan kontrollere
// enheter, retninger og rekkefølge uten å åpne Connect.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// PropertyType i Workspace API: 0 = lengde (mm), 5 = tekst, 7 = desimaltall.
export const LEN = 0,
  STR = 5,
  DBL = 7;
export const prop = (name, value, type = DBL) => ({ name, value, type });
export const svg64 = (body = '<rect width="10" height="10"/>') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${body}</svg>`).toString("base64");

export function fakeApi(objects) {
  const calls = [];
  const log = (name) => (...args) => {
    calls.push([name, args]);
    return Promise.resolve(undefined);
  };
  let selection = [];
  let camera = { position: { x: 0, y: 0, z: 10 }, lookAt: { x: 0, y: 1, z: 10 } };
  let markupId = 1;
  const markup = (name) => (list) => {
    calls.push([name, [list]]);
    return Promise.resolve(list.map((m) => ({ ...m, id: markupId++ })));
  };
  const api = {
    calls,
    objects,
    // Kameraet kan erstattes i testene for å etterligne andre konvensjoner.
    camera: {
      set(c) {
        if (c.lookAt) camera = { position: c.position, lookAt: c.lookAt };
        else camera = { ...camera, position: c.position };
      },
      get: () => camera,
    },
    setSelection(sel) {
      selection = sel;
    },
    viewer: {
      getSelection: () => Promise.resolve(selection),
      getObjectProperties: (modelId, ids) => {
        calls.push(["getObjectProperties", [modelId, ids]]);
        return Promise.resolve(
          ids.map((id) => objects.find((o) => o.modelId === modelId && o.id === id)).filter(Boolean),
        );
      },
      getObjectBoundingBoxes: (modelId, ids) =>
        Promise.resolve(
          ids.map((id) => ({ id, boundingBox: objects.find((o) => o.id === id)?.bbox })),
        ),
      getObjects: (selector) => {
        calls.push(["getObjects", [selector]]);
        const cls = selector?.parameter?.class;
        const byModel = new Map();
        for (const o of objects) {
          if (cls && o.class !== cls) continue;
          if (!byModel.has(o.modelId)) byModel.set(o.modelId, []);
          byModel.get(o.modelId).push({ id: o.id, class: o.class });
        }
        return Promise.resolve([...byModel].map(([modelId, objs]) => ({ modelId, objects: objs })));
      },
      addSectionPlane: log("addSectionPlane"),
      addSectionBox: log("addSectionBox"),
      removeSectionPlanes: log("removeSectionPlanes"),
      removeSectionBox: log("removeSectionBox"),
      setSelection: (sel, mode) => {
        calls.push(["setSelection", [sel, mode]]);
        selection = sel.modelObjectIds;
        api.afterSelect?.(); // Connect sender en utvalgshendelse
        return Promise.resolve();
      },
      setObjectState: log("setObjectState"),
      setCamera: (c, o) => {
        calls.push(["setCamera", [c, o]]);
        if (c && c.position) api.camera.set(c);
        return Promise.resolve();
      },
      getCamera: () => Promise.resolve(api.camera.get()),
    },
    markup: {
      addMeasurementMarkups: markup("addMeasurementMarkups"),
      addTextMarkup: markup("addTextMarkup"),
      addSlopeMeasurementMarkups: markup("addSlopeMeasurementMarkups"),
      removeMarkups: log("removeMarkups"),
    },
  };
  return api;
}

// Bygger index.html med skriptene innebygd, i samme rekkefølge som i nettleseren.
function inlineHtml() {
  let html = readFileSync(join(root, "index.html"), "utf8");
  html = html.replace(/<script src="([^"?]+)(\?[^"]*)?"><\/script>/g, (_, file) => {
    const code = readFileSync(join(root, file), "utf8");
    return `<script>${code.replace(/<\/script/gi, "<\\/script")}</script>`;
  });
  return html.replace(/<link rel="stylesheet"[^>]*>/, "");
}

export async function loadPanel({ api, embedded = true } = {}) {
  let callback = null;
  const dom = new JSDOM(inlineHtml(), {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "https://example.test/panel/index.html",
    beforeParse(window) {
      if (embedded) {
        // Panelet tror det ligger i en iframe i Connect.
        Object.defineProperty(window, "parent", { value: {}, configurable: true });
        window.TrimbleConnectWorkspace = {
          connect: async (_target, cb) => {
            callback = cb;
            return api;
          },
        };
      }
      window.TextDecoder = TextDecoder;
      window.ResizeObserver = class {
        observe() {}
      };
      window.URL.createObjectURL = () => "blob:test";
      window.URL.revokeObjectURL = () => {};
      window.console.error = () => {};
    },
  });
  const w = dom.window;
  await sleep(50);
  const $ = (id) => w.document.getElementById(id);
  const emit = (event, data) => callback?.(event, { data });
  api.afterSelect = () => emit("viewer.onSelectionChanged", []);
  return {
    dom,
    window: w,
    $,
    emit,
    async select(obj) {
      api.setSelection(obj ? [{ modelId: obj.modelId, objectRuntimeIds: [obj.id] }] : []);
      emit("viewer.onSelectionChanged", []);
      await sleep(220);
    },
    async click(id, wait = 60) {
      $(id).click();
      await sleep(wait);
    },
  };
}
