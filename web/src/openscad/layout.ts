import * as THREE from "three";

// Getrennte Druckobjekte (Teile-Konvention mit „@objekt“) werden automatisch nebeneinander
// auf Druckplatten verteilt; passt nicht alles auf eine, kommt rechts eine weitere dazu.
// Die Anordnung ist eine Vorschau – in Bambu Studio verteilt „Anordnen“ (Taste A) neu.

/** Abstand zwischen Objekten auf einer Platte (mm). */
const GAP = 8;
/** Abstand der Platten in der Vorschau, wie in Bambu Studio (20 % der Bettbreite). */
export const plateStride = (bedWidth: number) => bedWidth * 1.2;

export interface LayoutPart {
  object: string;
  stl: ArrayBuffer;
  geometry: THREE.BufferGeometry;
  /** Verschiebung durch die Anordnung: Anzeige-Koordinate − offset = Koordinate im OpenSCAD-Code. */
  offset?: [number, number, number];
}

export interface PlacedObject {
  key: string;
  size: number[]; // X × Y × Z des Objekts
  plate: number; // 0-basiert
}

/** Binäres STL um (dx, dy, dz) verschieben – Normalen bleiben gleich. */
function translateStl(stl: ArrayBuffer, dx: number, dy: number, dz: number): ArrayBuffer {
  const out = stl.slice(0);
  const dv = new DataView(out);
  const count = dv.getUint32(80, true);
  for (let t = 0; t < count; t++) {
    let o = 84 + t * 50 + 12;
    for (let v = 0; v < 3; v++, o += 12) {
      dv.setFloat32(o, dv.getFloat32(o, true) + dx, true);
      dv.setFloat32(o + 4, dv.getFloat32(o + 4, true) + dy, true);
      dv.setFloat32(o + 8, dv.getFloat32(o + 8, true) + dz, true);
    }
  }
  return out;
}

/**
 * Verteilt die Objekte auf Platten (Regal-Packung: Reihen von links nach rechts, dann nach hinten)
 * und verschiebt Geometrie und STL der Teile entsprechend. Jedes Objekt liegt danach auf z = 0.
 * Bei nur einem Objekt bleibt alles unverändert.
 */
export function arrange<T extends LayoutPart>(parts: T[], bed: [number, number, number]): { parts: T[]; objects: PlacedObject[]; plates: number } {
  const keys = [...new Set(parts.map((p) => p.object))];
  if (keys.length < 2) {
    const box = new THREE.Box3();
    for (const p of parts) box.union((p.geometry.computeBoundingBox(), p.geometry.boundingBox!));
    return { parts, objects: [{ key: keys[0] ?? "", size: box.getSize(new THREE.Vector3()).toArray(), plate: 0 }], plates: 1 };
  }

  const [bw, bd] = bed;
  const objs = keys.map((key) => {
    const box = new THREE.Box3();
    for (const p of parts) if (p.object === key) box.union((p.geometry.computeBoundingBox(), p.geometry.boundingBox!));
    return { key, box, size: box.getSize(new THREE.Vector3()), plate: 0, x: 0, y: 0 };
  });

  // Tiefe Objekte zuerst, damit die Reihen gleichmäßig werden; Reihenfolge sonst stabil.
  const order = objs.map((_, i) => i).sort((a, b) => objs[b].size.y - objs[a].size.y || a - b);
  let plate = 0, x = 0, y = 0, rowDepth = 0, used = false;
  for (const i of order) {
    const o = objs[i];
    if (used && x + o.size.x > bw) {
      // neue Reihe
      y += rowDepth + GAP;
      x = 0;
      rowDepth = 0;
    }
    if (used && y + o.size.y > bd) {
      // neue Platte
      plate++;
      x = y = rowDepth = 0;
    }
    o.plate = plate;
    o.x = x;
    o.y = y;
    x += o.size.x + GAP;
    rowDepth = Math.max(rowDepth, o.size.y);
    used = true;
  }
  const plates = plate + 1;

  // Belegung jeder Platte mittig ausrichten. Reihen wachsen nach hinten (+Y), wie gewohnt vorne beginnend.
  const offsets = new Map<string, THREE.Vector3>();
  for (let pl = 0; pl < plates; pl++) {
    const on = objs.filter((o) => o.plate === pl);
    const w = Math.max(...on.map((o) => o.x + o.size.x));
    const d = Math.max(...on.map((o) => o.y + o.size.y));
    const cx = pl * plateStride(bw);
    for (const o of on) {
      const targetMinX = cx - w / 2 + o.x;
      const targetMinY = -d / 2 + o.y;
      offsets.set(o.key, new THREE.Vector3(targetMinX - o.box.min.x, targetMinY - o.box.min.y, -o.box.min.z));
    }
  }

  const moved = parts.map((p) => {
    const d = offsets.get(p.object)!;
    if (d.lengthSq() < 1e-12) return p;
    const geometry = p.geometry.clone();
    geometry.translate(d.x, d.y, d.z);
    return { ...p, geometry, stl: translateStl(p.stl, d.x, d.y, d.z), offset: [d.x, d.y, d.z] as [number, number, number] };
  });
  return { parts: moved, objects: objs.map((o) => ({ key: o.key, size: o.size.toArray(), plate: o.plate })), plates };
}
