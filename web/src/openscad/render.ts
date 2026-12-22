import * as THREE from "three";
import { gzipSync } from "fflate";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import type { WorkerRequest, WorkerResponse } from "./worker";
import { parseParts } from "./params";
import { arrange } from "./layout";
import { countBodies } from "./export";

export interface RenderedPart {
  name: string;
  label: string;
  color: string;
  /** Druckobjekt, zu dem das Teil gehört ("" = ein gemeinsames Objekt). */
  object: string;
  stl: ArrayBuffer;
  geometry: THREE.BufferGeometry;
  /** Verschiebung durch die Anordnung auf Platten (fehlt = nicht verschoben), siehe layout.ts. */
  offset?: [number, number, number];
}

export interface ModelStats {
  size: number[];
  min: number[];
  max: number[];
  volume: number;
  /** Oberfläche in mm² (fehlt bei älteren gespeicherten Versionen). */
  area?: number;
  triangles: number;
  /** Getrennte Körper in einem Modell ohne Teile-Konvention (> 1 = sollten eigene Druckobjekte sein). */
  bodies?: number;
  /** Nur bei getrennten Druckobjekten: Anzahl Platten der Vorschau und Maße je Objekt. */
  plates?: number;
  objects?: { name: string; label: string; size: number[]; plate: number }[];
}

export interface Diagnostic {
  /** 1-basierte Zeilennummer in model.scad */
  line: number;
  severity: "error" | "warning";
  message: string;
}

export interface RenderOutput {
  ok: boolean;
  error?: string;
  log: string[];
  parts: RenderedPart[];
  stats?: ModelStats;
  ms: number;
  /** Fehler und Warnungen von OpenSCAD mit Zeilenangabe (für den Editor). */
  diagnostics?: Diagnostic[];
  /** Vorschau-Auftrag wurde von einem neueren Auftrag überholt und nicht fertig gerendert. */
  superseded?: boolean;
  /** Ergebnis stammt aus dem Zwischenspeicher (`ms` ist die Dauer des ursprünglichen Renders). */
  cached?: boolean;
}

/** OpenSCAD-Meldungen wie `ERROR: Parser error in file "/model.scad", line 12: syntax error` auswerten. */
export function parseDiagnostics(log: string[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const l of log) {
    const m = l.match(/^(ERROR|WARNING):\s*(.*)$/);
    const ln = l.match(/line (\d+)/);
    if (!m || !ln) continue;
    const message = m[2].replace(/,?\s*in file "?[^",]*"?,\s*line \d+:?/, "").trim();
    const key = `${ln[1]}|${message}`;
    if (seen.has(key)) continue; // bei mehreren Teilen kommt dieselbe Meldung je Teil
    seen.add(key);
    out.push({ line: Number(ln[1]), severity: m[1] === "ERROR" ? "error" : "warning", message });
  }
  return out;
}

export const PART_COLORS = ["#4C8DFF", "#F2F2F2", "#FF8A3D", "#34C27A", "#E0475B", "#B07CFF"];
export const DEFAULT_COLOR = "#4C8DFF";
const TIMEOUT_MS = 180_000;

// Jeder Render-Auftrag bekommt einen eigenen Worker, der danach beendet wird – das gibt die
// WASM-Speicher aller Teile sofort frei. Ein Reserve-Worker lädt im Leerlauf schon vor.
let spare: Worker | undefined;
let seq = 0;
let queue: Promise<unknown> = Promise.resolve();
// Zählt alle Render-Aufträge; ein Vorschau-Auftrag bricht ab, sobald ein neuerer existiert.
let generation = 0;

export const spawnWorker = () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });

/** Wartet, bis die Render-Warteschlange leer ist (Hintergrundarbeit lässt der Anzeige den Vortritt). */
export async function renderIdle() {
  for (;;) {
    const q = queue;
    await q;
    if (q === queue) return;
  }
}

// Der gerade laufende Auftrag. Eine Vorschau (Regler, Editor) wird sofort abgebrochen, sobald ein
// neuerer Auftrag kommt – ihr Ergebnis würde ohnehin nicht mehr angezeigt.
let current: { preview: boolean; cancel?: () => void } | undefined;

type WorkerResult = WorkerResponse & { cancelled?: boolean };

function runWorker(w: Worker, code: string, defines?: Record<string, string>, files?: Record<string, Uint8Array>): Promise<WorkerResult> {
  const id = ++seq;
  return new Promise((resolve) => {
    const done = (r: WorkerResult) => {
      clearTimeout(timer);
      if (current) current.cancel = undefined;
      resolve(r);
    };
    const timer = setTimeout(() => {
      // Endlosschleife o. Ä. – der Worker wird sofort beendet.
      w.terminate();
      done({ id, ok: false, log: [], error: `Rendern nach ${TIMEOUT_MS / 1000} s abgebrochen (zu aufwendig?).` });
    }, TIMEOUT_MS);
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (e.data.id !== id) return;
      done(e.data);
    };
    w.onerror = (e) => done({ id, ok: false, log: [], error: `OpenSCAD-Worker abgestürzt: ${e.message || "unbekannter Fehler"}` });
    if (current)
      current.cancel = () => {
        w.terminate();
        done({ id, ok: false, log: [], cancelled: true });
      };
    w.postMessage({ id, code, defines, files } satisfies WorkerRequest);
  });
}

// Zwischenspeicher der letzten erfolgreichen Ergebnisse: Rückgängig, Regler hin und zurück und
// Versionswechsel brauchen so keinen neuen Render.
const CACHE_SIZE = 8;
const CACHE_MAX_TRIANGLES = 1_000_000;
const cache = new Map<string, RenderOutput>();

function cacheKey(code: string, files: Record<string, Uint8Array> | undefined, bed: [number, number, number]) {
  const f = Object.entries(files ?? {})
    .map(([name, data]) => `${name}:${data.byteLength}`)
    .sort()
    .join(",");
  return `${bed.join("x")}|${f}|${code}`;
}

const loader = new STLLoader();

export function computeStats(geometries: THREE.BufferGeometry[]): ModelStats {
  const box = new THREE.Box3();
  let volume = 0;
  let area = 0;
  let triangles = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const t = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const g of geometries) {
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    const pos = g.getAttribute("position");
    triangles += pos.count / 3;
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      volume += a.dot(t.copy(b).cross(c)) / 6;
      area += e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() / 2;
    }
  }
  const size = box.getSize(new THREE.Vector3());
  return {
    size: [size.x, size.y, size.z],
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
    volume: Math.abs(volume),
    area,
    triangles,
  };
}

/**
 * Rendert den Code; bei Teile-Konvention jedes Teil einzeln (für Farben und Mehrteil-3MF).
 * `files` sind Referenzdateien, die der Code per import() einbindet. Getrennte Druckobjekte
 * werden auf Platten der Größe `bed` angeordnet. Mit `preview` wird der Auftrag übersprungen
 * bzw. zwischen zwei Teilen abgebrochen, sobald ein neuerer Auftrag eingereiht wurde.
 */
export function renderModel(
  code: string,
  files: Record<string, Uint8Array> | undefined,
  bed: [number, number, number],
  opts: { preview?: boolean; background?: boolean } = {},
): Promise<RenderOutput> {
  // `background` (z. B. Vergleichsversion): reiht sich ein, ohne laufende Vorschauen zu verdrängen.
  const gen = opts.background ? generation : ++generation;
  if (current?.preview && !opts.background) current.cancel?.();
  const key = cacheKey(code, files, bed);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // als zuletzt benutzt nach hinten
    cache.set(key, hit);
    return Promise.resolve({ ...hit, cached: true });
  }
  const job = queue.then(async (): Promise<RenderOutput> => {
    const t0 = performance.now();
    const superseded = () => !!opts.preview && gen !== generation;
    if (superseded()) return { ok: false, superseded: true, log: [], parts: [], ms: 0 };
    const defs = parseParts(code);
    const targets = defs.length
      ? defs.map((d, i) => ({ ...d, color: d.color ?? PART_COLORS[i % PART_COLORS.length], defines: { part: JSON.stringify(d.name) } }))
      : [{ name: "modell", label: "Modell", color: DEFAULT_COLOR, object: "", defines: undefined }];
    const log: string[] = [];
    const parts: RenderedPart[] = [];
    const w = spare ?? spawnWorker();
    spare = undefined;
    current = { preview: !!opts.preview };
    try {
      for (const t of targets) {
        if (superseded()) return { ok: false, superseded: true, log, parts: [], ms: performance.now() - t0 };
        const r = await runWorker(w, code, t.defines, files);
        if (r.cancelled) return { ok: false, superseded: true, log, parts: [], ms: performance.now() - t0 };
        log.push(...(defs.length ? [`--- Teil: ${t.label} ---`] : []), ...r.log);
        // Ein leeres Teil unter mehreren (z. B. alle Streumotive verdeckt) überspringen statt das Modell scheitern zu lassen –
        // nur ohne Warnungen, damit z. B. eine fehlende Importdatei weiterhin als Fehler erscheint
        if (!r.ok && r.error === "Das Modell ist leer." && defs.length > 1 && !r.log.some((l) => /WARNING/.test(l))) continue;
        if (!r.ok || !r.stl) {
          const where = defs.length ? `Teil „${t.label}“: ` : "";
          return { ok: false, error: where + (r.error ?? "Unbekannter Fehler"), log, parts: [], ms: performance.now() - t0, diagnostics: parseDiagnostics(log) };
        }
        const geometry = loader.parse(r.stl);
        if (geometry.getAttribute("position").count === 0) continue; // leeres Teil überspringen
        parts.push({ name: t.name, label: t.label, color: t.color, object: t.object, stl: r.stl, geometry });
      }
    } finally {
      current = undefined;
      w.terminate();
      spare = spawnWorker();
    }
    if (!parts.length) return { ok: false, error: "Das Modell ist leer.", log, parts, ms: performance.now() - t0, diagnostics: parseDiagnostics(log) };
    const laid = arrange(parts, bed);
    const stats = computeStats(laid.parts.map((p) => p.geometry));
    // Ohne Teile-Konvention ist alles EIN Druckobjekt – lose Körper darin (z. B. Dose + Deckel
    // nebeneinander) sollten getrennte Objekte sein. Claude bekommt dann eine Warnung.
    if (!defs.length && parts.length === 1) stats.bodies = countBodies(parts[0].stl);
    if (laid.objects.length > 1) {
      stats.plates = laid.plates;
      stats.objects = laid.objects.map((o) => ({ name: o.key, label: objectLabel(o.key, laid.parts), size: o.size, plate: o.plate + 1 }));
    }
    const out: RenderOutput = { ok: true, log, parts: laid.parts, stats, ms: performance.now() - t0, diagnostics: parseDiagnostics(log) };
    if (stats.triangles <= CACHE_MAX_TRIANGLES) {
      cache.set(key, out);
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
    }
    return out;
  });
  queue = job.catch(() => undefined);
  return job;
}

/** Anzeigename eines Druckobjekts: Bezeichnung des gleichnamigen Teils, sonst der Schlüssel. */
export function objectLabel(key: string, parts: { name: string; label: string }[]) {
  return parts.find((p) => p.name === key)?.label ?? key;
}

/** STL-Teil für den Upload: gzip-komprimiert und base64-kodiert. */
export function partPayload(p: RenderedPart) {
  return { name: p.name, label: p.label, color: p.color, stl: toBase64(gzipSync(new Uint8Array(p.stl), { level: 6 })), gz: true };
}

export function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
