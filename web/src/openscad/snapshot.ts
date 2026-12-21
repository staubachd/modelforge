import * as THREE from "three";
import { edgesFor } from "./edges";
import type { ModelStats } from "./render";

// Eigener, unsichtbarer Renderer für die Kontrollbilder, die Claude zurückbekommt –
// unabhängig davon, welchen Tab der Nutzer gerade offen hat.
let renderer: THREE.WebGLRenderer | undefined;
const W = 768, H = 576;

function getRenderer() {
  if (!renderer) {
    const canvas = document.createElement("canvas");
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H, false);
    renderer.setPixelRatio(1);
  }
  return renderer;
}

/** Standard: zwei Schrägansichten (für Render-Ergebnisse). */
export const VIEWS = [new THREE.Vector3(1, -1.3, 0.9), new THREE.Vector3(-1.1, 1, 0.8)];
/** Für Referenzdateien zusätzlich Drauf- und Vorderansicht (Reihenfolge wie REF_IMAGE_VIEWS im Server). */
export const REF_VIEWS = [...VIEWS, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)];

export interface SnapPart {
  geometry: THREE.BufferGeometry;
  color: string;
  /** Druckobjekt (für Ansichten je Platte). */
  object?: string;
}

interface SnapOpts {
  /** Referenzdatei, halbtransparent orange über dem Modell. */
  ghost?: THREE.BufferGeometry;
  /** Kantenlinien und Achsenkreuz (für Render-Ergebnisse). */
  lines?: boolean;
}

/**
 * Eigene Geometrie mit denselben Attributen: dispose() danach gibt nur die GPU-Puffer
 * dieses Renderers frei, die Anzeige im Viewer bleibt unberührt.
 */
function shared(g: THREE.BufferGeometry) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) geometry.setAttribute(name, attr);
  geometry.setIndex(g.index);
  return geometry;
}

const isLight = (hex: string) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l > 0.35;

function buildScene(parts: SnapPart[], opts: SnapOpts) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#E9EDF2");
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  scene.add(sun);

  const box = new THREE.Box3();
  const owned: { dispose(): void }[] = [];
  for (const p of parts) {
    const color = p.color.toUpperCase() === "#F2F2F2" || p.color.toUpperCase() === "#FFFFFF" ? "#D8D8D8" : p.color;
    const geometry = shared(p.geometry);
    // Leicht zurückversetzt, damit die Kantenlinien nicht mit den Flächen flimmern.
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    owned.push(geometry, material);
    scene.add(new THREE.Mesh(geometry, material));
    if (opts.lines) {
      const edges = shared(edgesFor(p.geometry));
      const lineMat = new THREE.LineBasicMaterial({ color: isLight(color) ? "#2a3038" : "#dfe4ea", transparent: true, opacity: 0.6 });
      owned.push(edges, lineMat);
      scene.add(new THREE.LineSegments(edges, lineMat));
    }
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  if (opts.ghost) {
    // Wie im Viewer: durch das Modell hindurch sichtbar, mit orangefarbenen Kanten.
    const geometry = shared(opts.ghost);
    const material = new THREE.MeshStandardMaterial({ color: "#FF9F43", transparent: true, opacity: 0.3, depthWrite: false, depthTest: false });
    const edges = shared(edgesFor(opts.ghost));
    const lineMat = new THREE.LineBasicMaterial({ color: "#E07A10", transparent: true, opacity: 0.9, depthTest: false });
    owned.push(geometry, material, edges, lineMat);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 2;
    const lines = new THREE.LineSegments(edges, lineMat);
    lines.renderOrder = 3;
    scene.add(mesh, lines);
    opts.ghost.computeBoundingBox();
    box.union(opts.ghost.boundingBox!);
  }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);

  // Druckbett-Raster unter dem Modell als Größenreferenz (10-mm-Raster).
  const gridSize = Math.ceil((radius * 2.6) / 10) * 10;
  const grid = new THREE.GridHelper(gridSize, gridSize / 10, 0x9aa3ad, 0xc5ccd4);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(center.x, center.y, 0);
  scene.add(grid);
  owned.push(grid);

  let axes: THREE.AxesHelper | undefined;
  if (opts.lines) {
    // Achsenkreuz vorne links neben dem Modell: X rot, Y grün, Z blau.
    axes = new THREE.AxesHelper(Math.max(radius * 0.3, 5));
    axes.position.set(box.min.x - radius * 0.12, box.min.y - radius * 0.12, 0);
    scene.add(axes);
    owned.push(axes);
  }
  return { scene, sun, grid, axes, box, center, size, radius, dispose: () => owned.forEach((o) => o.dispose()) };
}

type Built = ReturnType<typeof buildScene>;

function renderViews(b: Built, views: THREE.Vector3[]): string[] {
  const r = getRenderer();
  const { scene, sun, center, radius } = b;
  const persp = new THREE.PerspectiveCamera(35, W / H, radius / 100, radius * 100);
  // Achsparallele Ansichten (oben/vorne) orthografisch, damit Proportionen maßstäblich bleiben.
  const half = radius * 1.1;
  const ortho = new THREE.OrthographicCamera(-half * (W / H), half * (W / H), half, -half, radius / 100, radius * 100);
  const dist = (radius / Math.sin(THREE.MathUtils.degToRad(35 / 2))) * 1.05;
  return views.map((dir) => {
    const d = dir.clone().normalize();
    const axis = Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) > 0.99;
    const camera = axis ? ortho : persp;
    // Bei Blick senkrecht von oben ist Z als „oben“ unbrauchbar → Y nach oben.
    camera.up.set(0, Math.abs(d.z) > 0.99 ? 1 : 0, Math.abs(d.z) > 0.99 ? 0 : 1);
    camera.position.copy(center).addScaledVector(d, dist);
    camera.lookAt(center);
    sun.position.copy(camera.position).add(new THREE.Vector3(0, 0, radius * 2));
    r.render(scene, camera);
    return r.domElement.toDataURL("image/png").split(",")[1];
  });
}

/** Die vier maßstäblichen Ansichten eines Blatts: Blickrichtung, „oben“ im Bild, sichtbare Ausdehnung. */
const SHEET = [
  { label: "Oben", dir: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), ext: (s: THREE.Vector3) => [s.x, s.y] },
  { label: "Vorne (−Y)", dir: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, 1), ext: (s: THREE.Vector3) => [s.x, s.z] },
  { label: "Rechts (+X)", dir: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1), ext: (s: THREE.Vector3) => [s.y, s.z] },
  { label: "Unten (von unten, X gespiegelt)", dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), ext: (s: THREE.Vector3) => [s.x, s.y] },
];

/** 2×2-Blatt mit orthografischen Ansichten, beschriftet und mit Maßstabsbalken. */
function orthoSheet(b: Built, title?: string): string {
  const r = getRenderer();
  const { scene, sun, grid, axes, center, size, radius } = b;
  const tw = W / 2, th = H / 2, aspect = tw / th;
  const scales: number[] = [];
  // Die Kacheln sind beschriftet; das Achsenkreuz läge hier nur angeschnitten am Rand.
  if (axes) axes.visible = false;
  r.setScissorTest(true);
  try {
    SHEET.forEach((v, i) => {
      const [eh, ev] = v.ext(size);
      const half = Math.max(ev / 2, eh / 2 / aspect, 1) * 1.18;
      const cam = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, radius * 0.01, radius * 8);
      cam.up.copy(v.up);
      cam.position.copy(center).addScaledVector(v.dir, radius * 3);
      cam.lookAt(center);
      sun.position.copy(cam.position).add(v.dir.z ? new THREE.Vector3(radius, -radius, 0) : new THREE.Vector3(0, 0, radius * 2));
      // Von unten würde das Raster genau auf der Bodenfläche liegen und sie verdecken.
      grid.visible = v.dir.z >= 0;
      const x = (i % 2) * tw, y = i < 2 ? th : 0; // WebGL zählt von unten
      r.setViewport(x, y, tw, th);
      r.setScissor(x, y, tw, th);
      r.render(scene, cam);
      scales.push(th / (2 * half)); // Pixel je mm
    });
  } finally {
    grid.visible = true;
    if (axes) axes.visible = true;
    r.setScissorTest(false);
    r.setViewport(0, 0, W, H);
  }

  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d")!;
  ctx.drawImage(r.domElement, 0, 0);
  ctx.strokeStyle = "#7d8792";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tw + 0.5, 0);
  ctx.lineTo(tw + 0.5, H);
  ctx.moveTo(0, th + 0.5);
  ctx.lineTo(W, th + 0.5);
  ctx.stroke();
  ctx.font = "bold 13px sans-serif";
  ctx.textBaseline = "top";
  SHEET.forEach((v, i) => {
    const x0 = (i % 2) * tw, y0 = i < 2 ? 0 : th;
    const text = i === 0 && title ? `${title} – ${v.label}` : v.label;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillRect(x0 + 6, y0 + 6, ctx.measureText(text).width + 10, 19);
    ctx.fillStyle = "#1d2329";
    ctx.fillText(text, x0 + 11, y0 + 9);
    // Maßstabsbalken unten rechts: größte „runde“ Länge bis ca. ein Viertel der Kachelbreite.
    const pxPerMm = scales[i];
    const mm = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter((n) => n * pxPerMm <= tw * 0.28).pop() ?? 1;
    const len = mm * pxPerMm, bx = x0 + tw - 14 - len, by = y0 + th - 16;
    ctx.fillStyle = "#1d2329";
    ctx.fillRect(bx, by, len, 3);
    ctx.fillRect(bx, by - 4, 1.5, 11);
    ctx.fillRect(bx + len - 1.5, by - 4, 1.5, 11);
    ctx.font = "12px sans-serif";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${mm} mm`, bx, by - 5);
    ctx.font = "bold 13px sans-serif";
    ctx.textBaseline = "top";
  });
  return out.toDataURL("image/png").split(",")[1];
}

/** Liefert PNG-Bilder (base64 ohne Präfix) aus den angegebenen Blickrichtungen. */
export function snapshots(parts: SnapPart[], views = VIEWS, opts: SnapOpts = {}): string[] {
  const b = buildScene(parts, opts);
  try {
    return renderViews(b, views);
  } finally {
    b.dispose();
  }
}

/**
 * Kontrollbilder eines Render-Ergebnisses für Claude: zwei Schrägansichten und ein Blatt mit
 * maßstäblichen Ansichten (oben/vorne/rechts/unten). Bei mehreren Druckplatten ein Blatt je Platte
 * (höchstens drei), damit die Objekte nicht winzig werden. Bild 0 dient auch als Vorschaubild.
 */
export function modelImages(parts: SnapPart[], stats?: ModelStats, ghost?: THREE.BufferGeometry): string[] {
  const all = buildScene(parts, { lines: true, ghost });
  const images: string[] = [];
  try {
    images.push(...renderViews(all, VIEWS));
    if ((stats?.plates ?? 1) <= 1) images.push(orthoSheet(all));
  } finally {
    all.dispose();
  }
  if ((stats?.plates ?? 1) > 1 && stats?.objects) {
    const plateOf = new Map(stats.objects.map((o) => [o.name, o.plate]));
    for (let pl = 1; pl <= Math.min(stats.plates!, 3); pl++) {
      const on = parts.filter((p) => plateOf.get(p.object ?? "") === pl);
      if (!on.length) continue;
      // Die Referenz liegt am Ursprung, also auf Platte 1.
      const b = buildScene(on, { lines: true, ghost: pl === 1 ? ghost : undefined });
      try {
        images.push(orthoSheet(b, `Platte ${pl}`));
      } finally {
        b.dispose();
      }
    }
  }
  return images;
}
