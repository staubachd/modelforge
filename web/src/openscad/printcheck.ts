import * as THREE from "three";
import type { ModelStats, RenderedPart } from "./render";

/** Grobe Druckschätzung: Hülle aus 2 Wänden/Decklagen (≈ 0,9 mm) plus 15 % Füllung, PLA 1,24 g/cm³. */
export const SHELL_MM = 0.9;
export const INFILL = 0.15;
export const PLA_DENSITY = 1.24;

/** Überhang: Flächen, die steiler als 45° nach unten zeigen und nicht auf dem Bett liegen (wie die rote Markierung im Viewer). */
export const OVERHANG_DEG = 45;
// 1° Spielraum: genau 45° geneigte Fasen (z. B. Gridfinity-Rand) drucken sauber und sollen nicht anschlagen.
const OVERHANG_COS = Math.cos(THREE.MathUtils.degToRad(OVERHANG_DEG + 1));
/** Kleinere Überhangflächen (mm²) zählen nicht – Fasen-Reste und Rundungen erzeugen sonst Fehlalarme. */
export const OVERHANG_MIN_MM2 = 50;

/** Geschätztes Druckgewicht in Gramm; ältere Versionen ohne Oberfläche → als massiv gerechnet. */
export function grams(st: ModelStats): number {
  if (st.area == null) return (st.volume / 1000) * PLA_DENSITY;
  const shell = Math.min(st.area * SHELL_MM, st.volume);
  return ((shell + INFILL * (st.volume - shell)) / 1000) * PLA_DENSITY;
}

/** Druckobjekte (oder das ganze Modell), die nicht in den Bauraum passen. */
export function oversized(stats: ModelStats, buildVolume: [number, number, number]) {
  const objects = stats.objects ?? [{ name: "", label: "", size: stats.size, plate: 1 }];
  return objects.filter((o) => o.size.some((s, i) => s > buildVolume[i]));
}

/** Überhangfläche in mm² über alle Teile (Dreiecke sind nicht indiziert, wie aus dem STL-Loader). */
export function overhangArea(parts: RenderedPart[]): number {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let total = 0;
  for (const p of parts) {
    const pos = p.geometry.getAttribute("position");
    if (!pos) continue;
    const step = p.geometry.index ? 0 : 3;
    if (!step) continue; // indizierte Geometrie kommt aus dem Renderer nicht vor
    for (let i = 0; i + 2 < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      if (Math.min(a.z, b.z, c.z) <= 0.3) continue; // liegt auf dem Bett
      const n = e1.subVectors(b, a).cross(e2.subVectors(c, a));
      const len = n.length();
      if (!len) continue;
      if (n.z / len < -OVERHANG_COS) total += len / 2;
    }
  }
  return total;
}
