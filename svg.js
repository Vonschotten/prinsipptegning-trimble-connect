"use strict";
// Hvert treff holdes innenfor ett sett på ett objekt.
function key(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_.-]+/g, "");
}
function findDrawings(obj, field, pset) {
  const found = [],
    target = key(field);
  if (!target) throw Error("Angi et egenskapsnavn under IFC-egenskaper.");
  for (const set of obj.properties || []) {
    if (key(pset) && key(pset) !== key(set.name)) continue;
    const parts = [];
    for (const p of set.properties || []) {
      const base = String(p.name || "").trim();
      const suffix = base.match(/^(.+?)[\s_.-]+(\d+)$/);
      if (key(base) === target) {
        found.push({ set: set.name, field: base, value: p.value });
      } else if (suffix && key(suffix[1]) === target) {
        parts.push({ n: Number(suffix[2]), value: p.value });
      }
    }
    if (!parts.length) continue;
    parts.sort((a, b) => a.n - b.n);
    const bad = parts.some(
      (p, i) => p.n !== i + 1 || typeof p.value !== "string" || !p.value,
    );
    found.push({
      set: set.name,
      field: field + " (" + parts.length + " deler)",
      error: bad
        ? "Sjekk nummereringen fra 001. En del mangler, er tom eller er registrert flere ganger."
        : "",
      value: bad ? "" : parts.map((p) => p.value).join(""),
    });
  }
  return found;
}
function from64(s) {
  try {
    const binary = atob(s.replace(/\s/g, ""));
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(binary, (c) => c.charCodeAt(0)),
    );
  } catch {
    throw Error(
      "Kontroller at Base64-strengen inneholder en fullstendig SVG i UTF-8.",
    );
  }
}
function decodeSvg(value) {
  if (typeof value !== "string" || !value.trim())
    throw Error("Egenskapen mangler en tekstverdi.");
  if (value.length > 2000000)
    throw Error("Tegningen overstiger panelets grense på 2 millioner tegn.");
  let s = value.trim();
  const uri = s.match(/^data:image\/svg\+xml([^,]*),/i);
  if (uri || /^%3c/i.test(s)) {
    try {
      s = decodeURIComponent(s.slice(uri?.[0].length || 0));
    } catch {
      throw Error("Ugyldig prosentkoding i SVG-strengen.");
    }
    if (/;base64/i.test(uri?.[1] || "")) s = from64(s);
  } else if (/^&lt;/i.test(s)) {
    s = s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;/g, "'")
      .replace(/&amp;/g, "&");
  } else if (/^[a-z0-9+/=\s]+$/i.test(s)) s = from64(s);
  s = s.trim();
  if (!s.startsWith("<"))
    throw Error(
      "Forventet SVG-tekst eller Base64. Filstier og nettadresser støttes ikke.",
    );
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(s))
    throw Error(
      "Eksporter SVG uten DTD, entitetsdeklarasjoner eller eksterne stilark.",
    );
  if (!s.includes("xmlns=") && !s.includes("xmlns ")) {
    s = s.replace(/<svg(?=[\s/>])/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const xml = new DOMParser().parseFromString(s, "image/svg+xml");
  const root = xml.documentElement;
  const ns = "http://www.w3.org/2000/svg";
  if (
    root.localName !== "svg" ||
    root.namespaceURI !== ns ||
    xml.getElementsByTagName("parsererror").length
  )
    throw Error(
      "Ugyldig SVG. Sjekk at hele teksten, inkludert avslutningen </svg>, er med i IFC-eksporten.",
    );
  const elements = xml.getElementsByTagName("*");
  if (elements.length > 30000)
    throw Error("For mange elementer. Forenkle tegningen før eksport.");
  for (const el of elements) {
    if (
      /^(script|foreignObject|iframe|object|embed|animate.*|set|discard)$/i.test(
        el.localName,
      )
    )
      throw Error(
        "Bare statiske SVG-tegninger støttes. Fjern skript, animasjon og innebygd HTML.",
      );
    for (const a of el.attributes) {
      if (
        /^on/i.test(a.localName) ||
        (a.localName === "href" &&
          !a.value.trim().startsWith("#") &&
          !(
            el.localName === "image" &&
            /^data:image\/(jpeg|png);base64,[a-z0-9+/=\s]+$/i.test(a.value)
          ))
      )
        throw Error(
          "Fjern hendelseskode og eksterne lenker fra SVG-filen. Bilder må være innebygd som JPEG eller PNG.",
        );
    }
  }
  // Aldri sett IFC-innhold inn som HTML. Tegn kun i nettleserens bildemodus.
  return new Blob([new XMLSerializer().serializeToString(root)], {
    type: "image/svg+xml;charset=utf-8",
  });
}
