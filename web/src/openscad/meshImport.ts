// Hochgeladene STL/3MF-Dateien einlesen und in eine normalisierte binäre STL umwandeln.
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { strFromU8, unzipSync } from "fflate";
import { t } from "../i18n";

/** Ein Netz der Datei: bei 3MF ein Teil eines Objekts (Bambu: „Teil“ mit eigenem Filament), bei STL die ganze Datei. */
export interface MeshPiece {
  name: string;
  /** Schlüssel des Druckobjekts (3MF-Build-Item), zu dem das Netz gehört. */
  object: string;
  objectName: string;
  /** Farbe laut Datei (3MF-Material oder Bambu-Filament), falls angegeben. */
  color?: string;
  /** Filament-Nummer (Bambu, ab 1), falls angegeben. */
  extruder?: number;
  /** Ausschnitt aus `ImportedMesh.positions` – Verschieben/Zentrieren dort wirkt auch hier. */
  positions: Float32Array;
}

export interface ImportedMesh {
  /** Alle Dreiecke als flache Liste x,y,z (9 Werte pro Dreieck). */
  positions: Float32Array;
  objects: number; // Anzahl Objekte (3MF)
  /** Netze einzeln, in denselben Koordinaten wie `positions`. */
  pieces: MeshPiece[];
  /** Die Datei enthält aufgemalte Farben (Bambu-/Prusa-Farbmalen) – die werden nicht übernommen. */
  painted: boolean;
}

// --- STL ---------------------------------------------------------------------------

function parseStl(buf: ArrayBuffer): ImportedMesh {
  const g = new STLLoader().parse(buf);
  const positions = new Float32Array(g.getAttribute("position").array as Float32Array);
  return { positions, objects: 1, pieces: [{ name: "Modell", object: "1", objectName: "Modell", positions }], painted: false };
}

// --- 3MF ---------------------------------------------------------------------------
// 3MF-Transformation: "m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32", Zeilenvektor-Konvention:
// x' = x·m00 + y·m10 + z·m20 + m30 (usw.).
type Mat = number[];
const IDENTITY: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

const parseMat = (s: string | null): Mat => {
  const v = (s ?? "").trim().split(/\s+/).map(Number);
  return v.length === 12 && v.every(Number.isFinite) ? v : IDENTITY;
};

/** Erst a, dann b anwenden. */
function compose(a: Mat, b: Mat): Mat {
  const r: Mat = new Array(12);
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 3; col++) {
      const ar = [a[row * 3], a[row * 3 + 1], a[row * 3 + 2]];
      r[row * 3 + col] = ar[0] * b[col] + ar[1] * b[3 + col] + ar[2] * b[6 + col] + (row === 3 ? b[9 + col] : 0);
    }
  return r;
}

const byLocal = (el: Element | Document, name: string) =>
  Array.from(el.getElementsByTagNameNS("*", name));

function attrLocal(el: Element, name: string): string | null {
  for (const a of Array.from(el.attributes)) if (a.localName === name || a.name.endsWith(`:${name}`)) return a.value;
  return null;
}

const hex = (c: string | null | undefined) => {
  const m = c?.match(/^#?([0-9a-f]{6})/i);
  return m ? `#${m[1].toUpperCase()}` : undefined;
};

function parse3mf(buf: ArrayBuffer): ImportedMesh {
  const zip = unzipSync(new Uint8Array(buf));
  const norm = (p: string) => p.replace(/^\/+/, "");
  // Hauptmodell über _rels/.rels finden, sonst Standardpfad.
  let root = "3D/3dmodel.model";
  if (zip["_rels/.rels"]) {
    const rels = new DOMParser().parseFromString(strFromU8(zip["_rels/.rels"]), "application/xml");
    const rel = byLocal(rels, "Relationship").find((r) => /3dmodel/.test(r.getAttribute("Type") ?? ""));
    if (rel?.getAttribute("Target")) root = norm(rel.getAttribute("Target")!);
  }
  const docs = new Map<string, Document>();
  const doc = (path: string) => {
    let d = docs.get(path);
    if (!d) {
      const data = zip[path] ?? zip[Object.keys(zip).find((k) => k.toLowerCase() === path.toLowerCase()) ?? ""];
      if (!data) throw new Error(t("3MF: Teil „{path}“ fehlt", { path }));
      d = new DOMParser().parseFromString(strFromU8(data), "application/xml");
      docs.set(path, d);
    }
    return d;
  };
  const findObject = (path: string, id: string) =>
    byLocal(doc(path), "object").find((o) => o.getAttribute("id") === id);

  // Bambu Studio / OrcaSlicer: Namen, Filament und Teiltyp stehen in Metadata/model_settings.config,
  // die Filamentfarben in Metadata/project_settings.config.
  const objMeta = new Map<string, { name?: string; extruder?: number }>();
  const partMeta = new Map<string, { name?: string; extruder?: number; subtype?: string }>();
  const cfg = zip["Metadata/model_settings.config"];
  if (cfg) {
    const d = new DOMParser().parseFromString(strFromU8(cfg), "application/xml");
    const meta = (el: Element, key: string) =>
      Array.from(el.children).find((c) => c.localName === "metadata" && c.getAttribute("key") === key)?.getAttribute("value") ?? undefined;
    const ext = (v: string | undefined) => (Number(v) > 0 ? Number(v) : undefined);
    for (const o of byLocal(d, "object")) {
      objMeta.set(o.getAttribute("id") ?? "", { name: meta(o, "name"), extruder: ext(meta(o, "extruder")) });
      for (const part of Array.from(o.children).filter((c) => c.localName === "part"))
        partMeta.set(part.getAttribute("id") ?? "", {
          name: meta(part, "name"),
          extruder: ext(meta(part, "extruder")),
          subtype: part.getAttribute("subtype") ?? undefined,
        });
    }
  }
  let filamentColors: string[] = [];
  const proj = zip["Metadata/project_settings.config"];
  if (proj)
    try {
      const j = JSON.parse(strFromU8(proj));
      if (Array.isArray(j.filament_colour)) filamentColors = j.filament_colour.map((c: unknown) => String(c));
    } catch {
      /* ohne Farben */
    }
  // Standard-3MF: Farbe über pid/pindex des Objekts (basematerials oder colorgroup)
  const materialColor = (path: string, obj: Element) => {
    const pid = obj.getAttribute("pid");
    if (!pid) return undefined;
    const idx = Number(obj.getAttribute("pindex") ?? 0);
    const group = [...byLocal(doc(path), "basematerials"), ...byLocal(doc(path), "colorgroup")].find((g) => g.getAttribute("id") === pid);
    const entry = group && Array.from(group.children)[idx];
    return hex(entry?.getAttribute("displaycolor") ?? entry?.getAttribute("color"));
  };

  const pieces: MeshPiece[] = [];
  let painted = false;
  const emit = (path: string, id: string, m: Mat, depth: number, item: { key: string; name: string; extruder?: number }) => {
    if (depth > 16) return;
    const obj = findObject(path, id);
    if (!obj) return;
    // Hilfskörper (Modifier, negative Teile, Stützblocker) sind keine druckbare Geometrie
    const type = obj.getAttribute("type");
    if (type && type !== "model" && type !== "solidsupport") return;
    const pm = depth > 0 ? partMeta.get(id) : undefined;
    if (pm?.subtype && pm.subtype !== "normal_part") return;
    const mesh = byLocal(obj, "mesh")[0];
    if (mesh) {
      const verts = byLocal(mesh, "vertex").map((v) => {
        const x = Number(v.getAttribute("x")), y = Number(v.getAttribute("y")), z = Number(v.getAttribute("z"));
        return [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];
      });
      const tris = byLocal(mesh, "triangle");
      const out = new Float32Array(tris.length * 9);
      let o = 0;
      for (const t of tris) {
        if (!painted && (t.hasAttribute("paint_color") || t.hasAttribute("slic3rpe:mmu_segmentation"))) painted = true;
        const a = verts[Number(t.getAttribute("v1"))], b = verts[Number(t.getAttribute("v2"))], c = verts[Number(t.getAttribute("v3"))];
        if (!a || !b || !c) continue;
        out.set(a, o);
        out.set(b, o + 3);
        out.set(c, o + 6);
        o += 9;
      }
      if (o) {
        const extruder = pm?.extruder ?? item.extruder;
        pieces.push({
          name: pm?.name || obj.getAttribute("name") || item.name,
          object: item.key,
          objectName: item.name,
          color: (extruder && hex(filamentColors[extruder - 1])) || materialColor(path, obj),
          extruder,
          positions: o === out.length ? out : out.slice(0, o),
        });
      }
    }
    for (const c of byLocal(obj, "component")) {
      const cpath = attrLocal(c, "path");
      emit(cpath ? norm(cpath) : path, c.getAttribute("objectid") ?? "", compose(parseMat(c.getAttribute("transform")), m), depth + 1, item);
    }
  };
  let n = 0;
  for (const item of byLocal(doc(root), "item")) {
    const ipath = attrLocal(item, "path");
    const path = ipath ? norm(ipath) : root;
    const id = item.getAttribute("objectid") ?? "";
    const om = objMeta.get(id);
    n++;
    const name = om?.name || findObject(path, id)?.getAttribute("name") || `Objekt ${n}`;
    emit(path, id, parseMat(item.getAttribute("transform")), 0, { key: String(n), name, extruder: om?.extruder });
  }
  if (!pieces.length) throw new Error(t("In der 3MF wurde keine Geometrie gefunden."));
  // Alle Netze in einem Puffer, die Teile als Ausschnitte daraus
  const positions = new Float32Array(pieces.reduce((s, p) => s + p.positions.length, 0));
  let off = 0;
  for (const p of pieces) {
    positions.set(p.positions, off);
    p.positions = positions.subarray(off, off + p.positions.length);
    off += p.positions.length;
  }
  return { positions, objects: new Set(pieces.map((p) => p.object)).size, pieces, painted };
}

// --- gemeinsam ----------------------------------------------------------------------

export async function readMeshFile(file: File): Promise<ImportedMesh> {
  const buf = await file.arrayBuffer();
  if (/\.3mf$/i.test(file.name)) return parse3mf(buf);
  if (/\.stl$/i.test(file.name)) return parseStl(buf);
  throw new Error(t("Nur STL- und 3MF-Dateien werden unterstützt."));
}

/** Begrenzungsrahmen eines Netzes. */
export function bounds(positions: Float32Array) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  return { min, max };
}

/** Auf dem Druckbett zentrieren: X/Y-Mitte auf 0, Unterseite auf z = 0. */
export function normalize(positions: Float32Array) {
  const { min, max } = bounds(positions);
  const off = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) positions[i + k] -= off[k];
}

export function toGeometry(positions: Float32Array) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** Binäre STL mit Flächennormalen. */
export function toBinaryStl(positions: Float32Array): Uint8Array {
  const tris = positions.length / 9;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  new Uint8Array(buf).set(new TextEncoder().encode("ModelForge reference"), 0);
  dv.setUint32(80, tris, true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let o = 84;
  for (let t = 0; t < tris; t++) {
    const p = t * 9;
    a.set(positions[p], positions[p + 1], positions[p + 2]);
    b.set(positions[p + 3], positions[p + 4], positions[p + 5]);
    c.set(positions[p + 6], positions[p + 7], positions[p + 8]);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const v of [n, a, b, c]) {
      dv.setFloat32(o, v.x || 0, true);
      dv.setFloat32(o + 4, v.y || 0, true);
      dv.setFloat32(o + 8, v.z || 0, true);
      o += 12;
    }
    o += 2;
  }
  return new Uint8Array(buf);
}
