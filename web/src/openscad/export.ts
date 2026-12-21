import { strToU8, zipSync } from "fflate";

// Export-Dateien (3MF, STL) werden im Browser gebaut – die CPU des PCs/Macs ist um ein
// Vielfaches schneller als die des NAS, und der Server bleibt währenddessen ansprechbar.

export interface MeshPart {
  name: string;
  stl: ArrayBuffer | Uint8Array; // binäres STL
  color?: string; // #RRGGBB
}

const bytes = (b: ArrayBuffer | Uint8Array) => (b instanceof Uint8Array ? b : new Uint8Array(b));

interface Mesh {
  vertices: Float32Array; // x,y,z flach
  triangles: Uint32Array; // v1,v2,v3 flach
}

/**
 * Binäres STL einlesen und identische Eckpunkte zusammenführen (3MF braucht indizierte Netze).
 * Hashtabelle über die Bitmuster der Koordinaten in typisierten Arrays – deutlich schneller und
 * sparsamer als eine Map mit Text-Schlüsseln.
 */
export function stlToMesh(stl: Uint8Array): Mesh {
  const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
  const count = dv.getUint32(80, true);
  const corners = count * 3;
  let cap = 1024;
  while (cap < corners * 2) cap *= 2;
  const mask = cap - 1;
  const table = new Int32Array(cap).fill(-1);
  const bits = new Uint32Array(corners * 3); // Bitmuster der eindeutigen Eckpunkte
  const triangles = new Uint32Array(corners);
  let n = 0;
  let off = 84;
  for (let c = 0; c < corners; c++) {
    if (c % 3 === 0) off += c ? 14 : 12; // Attribut (2 Byte) des vorigen Dreiecks + Normale überspringen
    let x = dv.getUint32(off, true);
    let y = dv.getUint32(off + 4, true);
    let z = dv.getUint32(off + 8, true);
    off += 12;
    // -0 und 0 als denselben Punkt behandeln
    if (x === 0x80000000) x = 0;
    if (y === 0x80000000) y = 0;
    if (z === 0x80000000) z = 0;
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y ^ (y >>> 15), 0x85ebca77) ^ Math.imul(z ^ (z >>> 13), 0xc2b2ae3d);
    h ^= h >>> 16;
    let slot = h & mask;
    for (;;) {
      const i = table[slot];
      if (i < 0) {
        table[slot] = n;
        bits[n * 3] = x;
        bits[n * 3 + 1] = y;
        bits[n * 3 + 2] = z;
        triangles[c] = n++;
        break;
      }
      if (bits[i * 3] === x && bits[i * 3 + 1] === y && bits[i * 3 + 2] === z) {
        triangles[c] = i;
        break;
      }
      slot = (slot + 1) & mask;
    }
  }
  return { vertices: new Float32Array(bits.buffer, 0, n * 3), triangles };
}

/** Körper mit weniger Abstand gehören zusammen (z. B. Buchstaben eines Schriftzugs). */
const BODY_GAP_MM = 5;

/**
 * Anzahl getrennt liegender Körper im Netz (zusammenhängende Flächenverbände mit eigenem Volumen).
 * Innere Hohlräume bilden zwar eigene Schalen, haben aber negatives Volumen und zählen nicht;
 * Krümel unter 0,2 % des Gesamtvolumens (mind. 1 mm³) ebenfalls nicht. Körper, die näher als
 * BODY_GAP_MM beieinanderliegen (Hüllquader), zählen als einer – sonst wäre jeder Buchstabe ein Objekt.
 */
export function countBodies(stl: ArrayBuffer | Uint8Array): number {
  const bodies = solidShells(stl);
  if (bodies.length < 2 || bodies.length > 2000) return Math.min(bodies.length, 1);

  // Nahe beieinanderliegende Körper zu Gruppen zusammenfassen
  const group = bodies.map((_, i) => i);
  const top = (i: number): number => (group[i] === i ? i : (group[i] = top(group[i])));
  const near = (p: Shell, q: Shell) => [0, 1, 2].every((k) => p.min[k] - BODY_GAP_MM <= q.max[k] && q.min[k] - BODY_GAP_MM <= p.max[k]);
  for (let i = 0; i < bodies.length; i++)
    for (let j = i + 1; j < bodies.length; j++) if (near(bodies[i], bodies[j])) group[top(j)] = top(i);
  return new Set(bodies.map((_, i) => top(i))).size;
}

/**
 * Anzahl der Körper, die höher beginnen als der tiefste – sie stehen nicht auf dem Boden des Teils und
 * hätten beim Druck keinen Halt (z. B. Umlautpunkte über einer Lücke).
 */
export function floatingBodies(stl: ArrayBuffer | Uint8Array, tolerance = 0.05): number {
  const shells = solidShells(stl);
  const floor = Math.min(...shells.map((s) => s.min[2]));
  return shells.filter((s) => s.min[2] > floor + tolerance).length;
}

/** Anzahl wirklich getrennter Körper – anders als countBodies ohne Zusammenfassen naher Körper. */
export function separateBodies(stl: ArrayBuffer | Uint8Array): number {
  return solidShells(stl).length;
}

interface Shell {
  vol: number;
  min: number[];
  max: number[];
}

/** Zusammenhängende Flächenverbände mit eigenem Volumen (ohne Hohlräume und Krümel, siehe countBodies). */
function solidShells(stl: ArrayBuffer | Uint8Array): Shell[] {
  const { vertices: v, triangles: t } = stlToMesh(bytes(stl));
  const parent = new Int32Array(v.length / 3);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let c = 0; c < t.length; c += 3) {
    const a = find(t[c]);
    for (const o of [t[c + 1], t[c + 2]]) {
      const b = find(o);
      if (b !== a) parent[b] = a;
    }
  }
  // Volumen (Divergenzsatz, wie computeStats) und Hüllquader je Verband
  const shells = new Map<number, Shell>();
  for (let c = 0; c < t.length; c += 3) {
    const [a, b, d] = [t[c] * 3, t[c + 1] * 3, t[c + 2] * 3];
    const cross =
      v[a] * (v[b + 1] * v[d + 2] - v[b + 2] * v[d + 1]) -
      v[a + 1] * (v[b] * v[d + 2] - v[b + 2] * v[d]) +
      v[a + 2] * (v[b] * v[d + 1] - v[b + 1] * v[d]);
    const r = find(t[c]);
    let s = shells.get(r);
    if (!s) shells.set(r, (s = { vol: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
    s.vol += cross / 6;
    for (const o of [a, b, d])
      for (let k = 0; k < 3; k++) {
        if (v[o + k] < s.min[k]) s.min[k] = v[o + k];
        if (v[o + k] > s.max[k]) s.max[k] = v[o + k];
      }
  }
  const total = [...shells.values()].reduce((sum, s) => sum + Math.max(s.vol, 0), 0);
  const minVol = Math.max(1, total * 0.002);
  return [...shells.values()].filter((s) => s.vol > minVol);
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Sammelt Text in Blöcken als UTF-8, damit kein riesiger Einzelstring entsteht. */
class Chunks {
  private parts: Uint8Array[] = [];
  private buf: string[] = [];
  private len = 0;
  private enc = new TextEncoder();
  push(s: string) {
    this.buf.push(s);
    if (this.buf.length >= 20_000) this.flush();
  }
  private flush() {
    if (!this.buf.length) return;
    const b = this.enc.encode(this.buf.join(""));
    this.parts.push(b);
    this.len += b.length;
    this.buf = [];
  }
  result(): Uint8Array {
    this.flush();
    const out = new Uint8Array(this.len);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function meshXml(out: Chunks, m: Mesh) {
  const v = m.vertices;
  const t = m.triangles;
  out.push("<mesh><vertices>");
  for (let i = 0; i < v.length; i += 3) out.push(`<vertex x="${r5(v[i])}" y="${r5(v[i + 1])}" z="${r5(v[i + 2])}"/>`);
  out.push("</vertices><triangles>");
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    if (a === b || b === c || a === c) continue; // degenerierte Dreiecke weglassen
    out.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
  }
  out.push("</triangles></mesh>");
}

export interface MeshObject {
  name: string;
  parts: MeshPart[];
}

/**
 * Gerenderte Teile nach Druckobjekt gruppieren. Ohne @objekt bilden alle Teile ein gemeinsames Objekt,
 * das wie das Modell heißt; einteilige Objekte heißen wie das Objekt selbst.
 */
export function groupObjects(
  parts: { name: string; label: string; color: string; object: string; stl: ArrayBuffer }[],
  title: string,
): MeshObject[] {
  const objects = new Map<string, MeshObject>();
  for (const p of parts) {
    let o = objects.get(p.object);
    const label = p.object ? (parts.find((x) => x.name === p.object)?.label ?? p.object) : title;
    if (!o) objects.set(p.object, (o = { name: label, parts: [] }));
    o.parts.push({ name: p.label || p.name, color: p.color, stl: p.stl });
  }
  for (const o of objects.values()) if (o.parts.length === 1) o.parts[0].name = o.name;
  return [...objects.values()];
}

/**
 * 3MF erzeugen. Jedes Druckobjekt wird ein eigenes Objekt auf der Platte. Hat ein Objekt mehrere
 * (Farb-)Teile, enthält es diese als Komponenten – Bambu Studio/PrusaSlicer laden das als EIN Objekt
 * mit mehreren Teilen, denen man getrennt Filamente zuweisen kann.
 */
export function build3mf(
  title: string,
  objects: MeshObject[],
  opts: { thumbnail?: Uint8Array; designer?: string } = {},
): Uint8Array {
  const parts = objects.flatMap((o) => o.parts);
  const out = new Chunks();
  out.push(
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">` +
      `<metadata name="Title">${esc(title)}</metadata>` +
      (opts.designer ? `<metadata name="Designer">${esc(opts.designer)}</metadata>` : "") +
      `<metadata name="CreationDate">${new Date().toISOString().slice(0, 10)}</metadata>` +
      `<metadata name="Application">ModelForge</metadata>` +
      `<resources><basematerials id="1">` +
      parts.map((p) => `<base name="${esc(p.name)}" displaycolor="${(p.color || "#B0B0B0").toUpperCase()}FF"/>`).join("") +
      `</basematerials>`,
  );
  // Zuerst alle Netze (IDs 2 … n+1), danach je mehrteiligem Objekt eine Baugruppe.
  parts.forEach((p, i) => {
    out.push(`<object id="${i + 2}" name="${esc(p.name)}" type="model" pid="1" pindex="${i}">`);
    meshXml(out, stlToMesh(bytes(p.stl)));
    out.push("</object>");
  });
  const items: string[] = [];
  let first = 2;
  let nextId = parts.length + 2;
  for (const o of objects) {
    const ids = o.parts.map((_, i) => first + i);
    first += o.parts.length;
    if (ids.length === 1) {
      items.push(`<item objectid="${ids[0]}"/>`);
      continue;
    }
    const assemblyId = nextId++;
    out.push(
      `<object id="${assemblyId}" name="${esc(o.name)}" type="model"><components>${ids
        .map((id) => `<component objectid="${id}"/>`)
        .join("")}</components></object>`,
    );
    items.push(`<item objectid="${assemblyId}"/>`);
  }
  out.push(`</resources><build>${items.join("")}</build></model>`);

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
    (opts.thumbnail ? `<Default Extension="png" ContentType="image/png"/>` : "") +
    `</Types>`;
  // Vorschaubild nach 3MF-Standard (Explorer, Slicer und Dateidialoge zeigen es an).
  const rels =
    `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>` +
    (opts.thumbnail
      ? `<Relationship Target="/Metadata/thumbnail.png" Id="rel1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>`
      : "") +
    `</Relationships>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rels),
    // Schnellste Kompressionsstufe: ~15 % größer, aber dreimal so schnell wie die Standardstufe.
    "3D/3dmodel.model": [out.result(), { level: 1 }],
    ...(opts.thumbnail ? { "Metadata/thumbnail.png": [opts.thumbnail, { level: 0 }] as [Uint8Array, { level: 0 }] } : {}),
  });
}

/** Mehrere binäre STLs zu einem zusammenfügen (Gesamt-STL). */
export function mergeStl(stls: (ArrayBuffer | Uint8Array)[]): Uint8Array {
  const list = stls.map(bytes);
  if (list.length === 1) return list[0];
  const count = (s: Uint8Array) => new DataView(s.buffer, s.byteOffset, s.byteLength).getUint32(80, true);
  const total = list.reduce((n, s) => n + count(s), 0);
  const out = new Uint8Array(84 + total * 50);
  out.set(strToU8("ModelForge"), 0);
  new DataView(out.buffer).setUint32(80, total, true);
  let o = 84;
  for (const s of list) {
    const body = s.subarray(84, 84 + count(s) * 50);
    out.set(body, o);
    o += body.length;
  }
  return out;
}

/** Dateinamen-tauglich (wie slug() im Server). */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // ș → s, ă → a, é → e
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "modell";

/** Basis der Exportnamen, z. B. „weihnachtsbaum-v002“. */
export const exportBase = (title: string, nr: number) => `${slug(title)}-v${String(nr).padStart(3, "0")}`;

/** Datei im Browser speichern. */
export function saveFile(data: Uint8Array | string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
