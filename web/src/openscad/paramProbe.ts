// „Parameter im Modell“: Jeder Regler wird testweise ein Stück verstellt und im Hintergrund neu
// gerendert. Der Vergleich der Dreiecke zeigt, welche Flächen des Modells er verändert (gelb) und wie
// sie mit dem Probewert aussähen (orange). Gerendert wird in einem eigenen Worker, der Anzeige-Render
// hat immer Vorrang.
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import type { WorkerRequest, WorkerResponse } from "./worker";
import { parseParts, setParam, type Param, type ParamValue } from "./params";
import { arrange } from "./layout";
import { renderIdle, spawnWorker } from "./render";

export interface ParamEffect {
  name: string;
  /** ok = sichtbare Wirkung, none = keine Änderung am Modell, error = Probewert rendert nicht. */
  status: "ok" | "none" | "error";
  from: ParamValue;
  to?: ParamValue;
  /** Flächen des aktuellen Modells, die sich ändern (Anzeige-Koordinaten). */
  changed?: THREE.BufferGeometry;
  /** Flächen, die es mit dem Probewert neu gibt. */
  added?: THREE.BufferGeometry;
  /** Punkt auf der veränderten Fläche für die Markierung. */
  anchor?: [number, number, number];
  /** Anteil der Oberfläche, der sich ändert (0 … 1). */
  share: number;
  /** Änderung der Außenmaße X/Y/Z in mm (größte je Druckobjekt). */
  sizeDelta: number[];
}

/** Welcher Wert zum Probieren eingesetzt wird – deutlich sichtbar, aber im erlaubten Bereich. */
export function probeValues(p: Param): ParamValue[] {
  if (p.options && p.options.length > 1) {
    const i = p.options.findIndex((o) => o.value === p.value);
    return [p.options[(i + 1) % p.options.length].value];
  }
  if (p.type === "boolean") return [!p.value];
  if (p.type === "string") return [`${p.value}W`];
  const v = p.value as number;
  const step = p.range?.step ?? (Number.isInteger(v) ? 1 : 0.1);
  const round = (n: number) => Number(n.toFixed(6));
  let d: number;
  if (p.range) d = Math.max(step, Math.round(((p.range.max - p.range.min) * 0.1) / step) * step);
  else if (Number.isInteger(v)) d = Math.max(1, Math.round(Math.abs(v) * 0.15));
  else d = Math.max(round(Math.abs(v) * 0.15), 0.5);
  const inRange = (n: number) => !p.range || (n >= p.range.min - 1e-9 && n <= p.range.max + 1e-9);
  return [round(v + d), round(v - d)].filter((n) => n !== v && inRange(n));
}

interface Target {
  name: string;
  object: string;
  defines?: Record<string, string>;
}

/** Wie beim Anzeige-Render: getrennte Druckobjekte einzeln, sonst alles in einem Durchgang. */
function targetsFor(code: string): Target[] {
  const defs = parseParts(code);
  if (defs.some((d) => d.object)) return defs.map((d) => ({ name: d.name, object: d.object, defines: { part: JSON.stringify(d.name) } }));
  if (defs.length) return [{ name: "all", object: "", defines: { part: '"all"' } }];
  return [{ name: "modell", object: "" }];
}

const loader = new STLLoader();
type RawPart = { name: string; object: string; geometry: THREE.BufferGeometry; stl: ArrayBuffer };

class Aborted extends Error {}

/** Rendert alle Ziele in einem eigenen Worker. Leere Teile sind erlaubt (z. B. ausgeschaltetes Teil). */
async function renderRaw(code: string, targets: Target[], files: Record<string, Uint8Array> | undefined, signal: AbortSignal): Promise<RawPart[] | null> {
  await renderIdle();
  if (signal.aborted) throw new Aborted();
  const w = spawnWorker();
  try {
    const out: RawPart[] = [];
    let id = 0;
    for (const t of targets) {
      const r = await new Promise<WorkerResponse | null>((resolve) => {
        const myId = ++id;
        const onAbort = () => resolve(null);
        signal.addEventListener("abort", onAbort, { once: true });
        w.onmessage = (e: MessageEvent<WorkerResponse>) => {
          if (e.data.id !== myId) return;
          signal.removeEventListener("abort", onAbort);
          resolve(e.data);
        };
        w.onerror = () => {
          signal.removeEventListener("abort", onAbort);
          resolve({ id: myId, ok: false, log: [], error: "Worker abgestürzt" });
        };
        w.postMessage({ id: myId, code, defines: t.defines, files } satisfies WorkerRequest);
      });
      if (!r) throw new Aborted();
      if (!r.ok && r.error === "Das Modell ist leer.") {
        out.push({ name: t.name, object: t.object, geometry: new THREE.BufferGeometry(), stl: new ArrayBuffer(84) });
        continue;
      }
      if (!r.ok || !r.stl) return null;
      out.push({ name: t.name, object: t.object, geometry: loader.parse(r.stl), stl: r.stl });
    }
    return out;
  } finally {
    w.terminate();
  }
}

const Q = 1000; // Raster für den Vergleich: 1 µm
const vkey = (p: ArrayLike<number>, o: number) => `${Math.round(p[o] * Q)},${Math.round(p[o + 1] * Q)},${Math.round(p[o + 2] * Q)}`;

/** Lageunabhängiger Schlüssel je Dreieck (Reihenfolge der Ecken egal). */
function triKeys(g: THREE.BufferGeometry): string[] {
  const pos = g.getAttribute("position")?.array;
  if (!pos) return [];
  const n = pos.length / 9;
  const keys = new Array<string>(n);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    keys[t] = [vkey(pos, o), vkey(pos, o + 3), vkey(pos, o + 6)].sort().join("|");
  }
  return keys;
}

const triArea = (p: ArrayLike<number>, o: number) => {
  const ax = p[o + 3] - p[o], ay = p[o + 4] - p[o + 1], az = p[o + 5] - p[o + 2];
  const bx = p[o + 6] - p[o], by = p[o + 7] - p[o + 1], bz = p[o + 8] - p[o + 2];
  return Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
};

/** Dreiecke, deren Schlüssel im anderen Modell fehlt (Rohkoordinaten). */
function unmatched(g: THREE.BufferGeometry, keys: string[], other: Set<string>): number[] {
  const pos = g.getAttribute("position")?.array;
  const out: number[] = [];
  if (!pos) return out;
  for (let t = 0; t < keys.length; t++) {
    if (other.has(keys[t])) continue;
    for (let o = t * 9, e = o + 9; o < e; o++) out.push(pos[o]);
  }
  return out;
}

/**
 * Räumlicher Index über Dreiecke: Liegt ein Punkt (mit gegebener Flächennormale) auf einem davon?
 * Grundlage für den Flächenvergleich – OpenSCAD zerlegt eine unveränderte ebene Fläche nach einer
 * Änderung oft in ganz andere Dreiecke (z. B. Fächer von einer Bohrung zum Rand), die Fläche bleibt dieselbe.
 */
class SurfaceIndex {
  private grid = new Map<number, number[]>();
  private big: number[] = [];
  private n: Float64Array;
  private d: Float64Array;
  private min: Vec;
  constructor(
    private pos: number[],
    private cell: number,
    private eps: number,
  ) {
    const count = pos.length / 9;
    this.n = new Float64Array(count * 3);
    this.d = new Float64Array(count);
    this.min = [Infinity, Infinity, Infinity];
    for (let i = 0; i < pos.length; i++) this.min[i % 3] = Math.min(this.min[i % 3], pos[i]);
    for (let t = 0; t < count; t++) {
      const o = t * 9;
      const n = normalOf(pos, o);
      if (!n) continue;
      this.n.set(n, t * 3);
      this.d[t] = n[0] * pos[o] + n[1] * pos[o + 1] + n[2] * pos[o + 2];
      const lo = [0, 1, 2].map((k) => this.idx(Math.min(pos[o + k], pos[o + 3 + k], pos[o + 6 + k]) - eps, k));
      const hi = [0, 1, 2].map((k) => this.idx(Math.max(pos[o + k], pos[o + 3 + k], pos[o + 6 + k]) + eps, k));
      if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4000) {
        this.big.push(t);
        continue;
      }
      for (let x = lo[0]; x <= hi[0]; x++)
        for (let y = lo[1]; y <= hi[1]; y++)
          for (let z = lo[2]; z <= hi[2]; z++) {
            const key = this.key(x, y, z);
            const list = this.grid.get(key);
            if (list) list.push(t);
            else this.grid.set(key, [t]);
          }
    }
  }
  private idx(v: number, k: number) {
    return Math.max(0, Math.floor((v - this.min[k]) / this.cell));
  }
  private key(x: number, y: number, z: number) {
    return x + y * 4096 + z * 4096 * 4096;
  }
  /** Liegt p auf einer gleich ausgerichteten Fläche des Index? */
  covers(p: Vec, n: Vec): boolean {
    const list = this.grid.get(this.key(this.idx(p[0], 0), this.idx(p[1], 1), this.idx(p[2], 2)));
    return (!!list && list.some((t) => this.on(t, p, n))) || this.big.some((t) => this.on(t, p, n));
  }
  private on(t: number, p: Vec, n: Vec) {
    const nx = this.n[t * 3], ny = this.n[t * 3 + 1], nz = this.n[t * 3 + 2];
    if (nx * n[0] + ny * n[1] + nz * n[2] < 0.995) return false;
    if (Math.abs(nx * p[0] + ny * p[1] + nz * p[2] - this.d[t]) > this.eps) return false;
    const P = this.pos, o = t * 9;
    const v0x = P[o + 6] - P[o], v0y = P[o + 7] - P[o + 1], v0z = P[o + 8] - P[o + 2];
    const v1x = P[o + 3] - P[o], v1y = P[o + 4] - P[o + 1], v1z = P[o + 5] - P[o + 2];
    const v2x = p[0] - P[o], v2y = p[1] - P[o + 1], v2z = p[2] - P[o + 2];
    const d00 = v0x * v0x + v0y * v0y + v0z * v0z, d01 = v0x * v1x + v0y * v1y + v0z * v1z, d11 = v1x * v1x + v1y * v1y + v1z * v1z;
    const d20 = v2x * v0x + v2y * v0y + v2z * v0z, d21 = v2x * v1x + v2y * v1y + v2z * v1z;
    const den = d00 * d11 - d01 * d01;
    if (den <= 1e-18) return false;
    const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
    return v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6;
  }
}

function normalOf(p: ArrayLike<number>, o: number): Vec | undefined {
  const ax = p[o + 3] - p[o], ay = p[o + 4] - p[o + 1], az = p[o + 5] - p[o + 2];
  const bx = p[o + 6] - p[o], by = p[o + 7] - p[o + 1], bz = p[o + 8] - p[o + 2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz);
  return len < 1e-12 ? undefined : [nx / len, ny / len, nz / len];
}

const MAX_PIECES = 400_000;

/**
 * Die Teile der Dreiecke `src`, die nicht auf der Oberfläche `other` liegen – verschoben um `offset`.
 * Große Dreiecke werden zerlegt, an der Grenze zwischen gleich und verändert bis auf Kantenlänge `h`.
 */
function subtractSurface(src: number[], other: SurfaceIndex, h: number, offset: THREE.Vector3, into: number[]) {
  const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const emit = (a: Vec, b: Vec, c: Vec) => {
    for (const v of [a, b, c]) into.push(v[0] + offset.x, v[1] + offset.y, v[2] + offset.z);
  };
  for (let o = 0; o < src.length; o += 9) {
    const n = normalOf(src, o);
    if (!n) continue;
    const stack: [Vec, Vec, Vec][] = [[[src[o], src[o + 1], src[o + 2]], [src[o + 3], src[o + 4], src[o + 5]], [src[o + 6], src[o + 7], src[o + 8]]]];
    while (stack.length) {
      const [a, b, c] = stack.pop()!;
      const g: Vec = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      // Ecken leicht zur Mitte gerückt, damit sie nicht genau auf Kanten der anderen Fläche liegen.
      const centerOn = other.covers(g, n);
      const k = [a, b, c].filter((v) => other.covers(lerp(v, g, 0.08), n)).length + (centerOn ? 1 : 0);
      const eab = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const ebc = Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]);
      const eca = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const edge = Math.max(eab, ebc, eca);
      const split = into.length / 9 + stack.length < MAX_PIECES && (edge > h * 4 || (k > 0 && k < 4 && edge > h));
      if (split) {
        // An der längsten Kante halbieren – lange, schmale Dreiecke zerfallen so nicht in Tausende Stücke.
        if (edge === eab) {
          const m = lerp(a, b, 0.5);
          stack.push([a, m, c], [m, b, c]);
        } else if (edge === ebc) {
          const m = lerp(b, c, 0.5);
          stack.push([a, b, m], [a, m, c]);
        } else {
          const m = lerp(c, a, 0.5);
          stack.push([a, b, m], [m, b, c]);
        }
      } else if (k === 0 || (k < 4 && !centerOn)) emit(a, b, c);
    }
  }
}

function toGeometry(pos: number[]): THREE.BufferGeometry | undefined {
  if (!pos.length) return undefined;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function areaOf(pos: ArrayLike<number>) {
  let a = 0;
  for (let o = 0; o < pos.length; o += 9) a += triArea(pos, o);
  return a;
}

type Vec = [number, number, number];
const centroidOf = (p: ArrayLike<number>, o: number): Vec => [
  (p[o] + p[o + 3] + p[o + 6]) / 3,
  (p[o + 1] + p[o + 4] + p[o + 7]) / 3,
  (p[o + 2] + p[o + 5] + p[o + 8]) / 3,
];

/** Fläche-gewichteter Schwerpunkt der Dreiecke. */
function centerOf(pos: number[]): Vec {
  let sx = 0, sy = 0, sz = 0, sa = 0;
  for (let o = 0; o < pos.length; o += 9) {
    const a = triArea(pos, o) || 1e-9;
    const [x, y, z] = centroidOf(pos, o);
    sx += x * a;
    sy += y * a;
    sz += z * a;
    sa += a;
  }
  return [sx / sa, sy / sa, sz / sa];
}

/**
 * Punkt auf der veränderten Fläche für die Markierung. Wandert die Geometrie in eine Richtung
 * (z. B. „Breite“ schiebt die rechte Wand nach +X), sitzt die Markierung an der Seite, die sich
 * bewegt; sonst am Dreieck nächst dem Schwerpunkt.
 */
function anchorOf(pos: number[], added: number[], scale: number): Vec | undefined {
  if (!pos.length) return undefined;
  const c = centerOf(pos);
  const dir = added.length ? centerOf(added).map((n, i) => n - c[i]) : [0, 0, 0];
  const len = Math.hypot(...dir);
  const tris: { p: Vec; along: number; off: number }[] = [];
  for (let o = 0; o < pos.length; o += 9) {
    const p = centroidOf(pos, o);
    const r = p.map((n, i) => n - c[i]);
    const along = len > scale * 0.02 ? (r[0] * dir[0] + r[1] * dir[1] + r[2] * dir[2]) / len : 0;
    tris.push({ p, along, off: Math.sqrt(Math.max(0, r[0] ** 2 + r[1] ** 2 + r[2] ** 2 - along * along)) });
  }
  const maxAlong = Math.max(...tris.map((t) => t.along));
  // Vorderste Flächen in Bewegungsrichtung, davon die der Mittelachse nächste.
  const front = maxAlong > 0 ? tris.filter((t) => t.along >= maxAlong - scale * 0.02) : tris;
  return front.reduce((a, b) => (b.off < a.off ? b : a)).p;
}

function sizesByObject(parts: RawPart[]) {
  const m = new Map<string, THREE.Box3>();
  for (const p of parts) {
    if (!p.geometry.getAttribute("position")) continue;
    p.geometry.computeBoundingBox();
    const b = m.get(p.object) ?? new THREE.Box3();
    m.set(p.object, b.union(p.geometry.boundingBox!));
  }
  return new Map([...m].map(([k, b]) => [k, b.isEmpty() ? [0, 0, 0] : b.getSize(new THREE.Vector3()).toArray()]));
}

interface Base {
  parts: RawPart[];
  keys: Map<string, string[]>;
  sets: Map<string, Set<string>>;
  offsets: Map<string, THREE.Vector3>;
  area: number;
  sizes: Map<string, number[]>;
  /** Diagonale des Modells (Maßstab für Abstände). */
  scale: number;
}

function prepareBase(parts: RawPart[], bed: [number, number, number]): Base {
  const keys = new Map(parts.map((p) => [p.name, triKeys(p.geometry)]));
  // Versatz, den die Anordnung auf den Druckplatten jedem Teil gibt (bei einem Objekt: keiner).
  const shown = parts.filter((p) => p.geometry.getAttribute("position")?.count);
  const laid = arrange(shown, bed).parts;
  const offsets = new Map<string, THREE.Vector3>();
  shown.forEach((p, i) => {
    p.geometry.computeBoundingBox();
    laid[i].geometry.computeBoundingBox();
    offsets.set(p.name, laid[i].geometry.boundingBox!.min.clone().sub(p.geometry.boundingBox!.min));
  });
  let area = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute("position")?.array;
    if (pos) area += areaOf(pos);
  }
  const box = new THREE.Box3();
  for (const p of laid) box.union((p.geometry.computeBoundingBox(), p.geometry.boundingBox!));
  const scale = box.isEmpty() ? 1 : Math.max(box.getSize(new THREE.Vector3()).length(), 1);
  return { parts, keys, sets: new Map([...keys].map(([k, v]) => [k, new Set(v)])), offsets, area, sizes: sizesByObject(parts), scale };
}

function compare(base: Base, variant: RawPart[], p: Param, to: ParamValue): ParamEffect {
  const changed: number[] = [];
  const added: number[] = [];
  const zero = new THREE.Vector3();
  const h = base.scale / 120; // feinste Auflösung an der Grenze verändert/unverändert
  const eps = 0.002 + base.scale * 1e-5;
  for (const bp of base.parts) {
    const vp = variant.find((x) => x.name === bp.name);
    const off = base.offsets.get(bp.name) ?? zero;
    const vKeys = vp ? triKeys(vp.geometry) : [];
    // Gleiche Dreiecke fallen sofort weg; der Rest wird als Fläche verglichen.
    const oldTris = unmatched(bp.geometry, base.keys.get(bp.name)!, new Set(vKeys));
    const newTris = vp ? unmatched(vp.geometry, vKeys, base.sets.get(bp.name)!) : [];
    subtractSurface(oldTris, new SurfaceIndex(newTris, base.scale / 40, eps), h, off, changed);
    subtractSurface(newTris, new SurfaceIndex(oldTris, base.scale / 40, eps), h, off, added);
  }
  if (!changed.length && !added.length) return { name: p.name, status: "none", from: p.value, to, share: 0, sizeDelta: [0, 0, 0] };
  const vSizes = sizesByObject(variant);
  let sizeDelta = [0, 0, 0];
  for (const [k, s] of base.sizes) {
    const v = vSizes.get(k) ?? [0, 0, 0];
    const d = v.map((n, i) => n - s[i]);
    if (Math.max(...d.map(Math.abs)) > Math.max(...sizeDelta.map(Math.abs))) sizeDelta = d;
  }
  const changedArea = areaOf(changed);
  return {
    name: p.name,
    status: "ok",
    from: p.value,
    to,
    changed: toGeometry(changed),
    added: toGeometry(added),
    // Nur hinzugekommene Flächen (z. B. Teil eingeschaltet): Markierung dort, wo sie entstehen.
    anchor: changedArea > base.area * 0.002 || !added.length ? anchorOf(changed, added, base.scale) : anchorOf(added, [], base.scale),
    share: base.area ? Math.min(1, changedArea / base.area) : 0,
    sizeDelta: sizeDelta.map((n) => (Math.abs(n) < 1e-3 ? 0 : n)),
  };
}

/**
 * Wertet die Parameter nacheinander aus und meldet jedes Ergebnis sofort. Bricht mit dem Signal ab.
 * Rendert das Modell selbst einmal neu (unangeordnet), damit beide Seiten des Vergleichs gleich entstehen.
 */
export async function probeParams(
  code: string,
  params: Param[],
  files: Record<string, Uint8Array> | undefined,
  bed: [number, number, number],
  signal: AbortSignal,
  onEffect: (e: ParamEffect) => void,
): Promise<boolean> {
  try {
    const targets = targetsFor(code);
    const raw = await renderRaw(code, targets, files, signal);
    if (!raw) return false;
    const base = prepareBase(raw, bed);
    for (const p of params) {
      let effect: ParamEffect = { name: p.name, status: "error", from: p.value, share: 0, sizeDelta: [0, 0, 0] };
      for (const to of probeValues(p)) {
        const variant = await renderRaw(setParam(code, p, to), targets, files, signal);
        if (!variant) continue; // anderen Probewert versuchen
        effect = compare(base, variant, p, to);
        break;
      }
      if (signal.aborted) return false;
      onEffect(effect);
    }
    return true;
  } catch (e) {
    if (e instanceof Aborted) return false;
    throw e;
  }
}
