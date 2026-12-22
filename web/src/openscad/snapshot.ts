import * as THREE from "three";
import { edgesFor } from "./edges";
import { objectLabel, type ModelStats } from "./render";

// Eigener, unsichtbarer Renderer für die Kontrollbilder, die Claude zurückbekommt –
// unabhängig davon, welchen Tab der Nutzer gerade offen hat.
let renderer: THREE.WebGLRenderer | undefined;
const W = 768, H = 576;

function getRenderer() {
  if (!renderer) {
    const canvas = document.createElement("canvas");
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, stencil: true });
    renderer.localClippingEnabled = true; // für die Schnittbilder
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
  name?: string;
  label?: string;
  /** Verschiebung durch die Anordnung, siehe layout.ts. */
  offset?: [number, number, number];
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

/** Eine Kachel eines 2×2-Blatts: Blickrichtung, „oben“ im Bild und sichtbare Ausdehnung (Breite × Höhe in mm). */
interface Tile {
  label: string;
  dir: THREE.Vector3;
  up: THREE.Vector3;
  ext: number[];
  /** Schrägansicht: verkürzt dargestellt, darum ohne Maßstabsbalken. */
  oblique?: boolean;
  /** Direkt vor dem Zeichnen der Kachel (z. B. Raster ausblenden, Schnittebene setzen). */
  prepare?: () => void;
}

/** Was ein Blatt zum Zeichnen braucht. */
interface SheetScene {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  center: THREE.Vector3;
  radius: number;
}

/** Blatt mit orthografischen Ansichten (2×2, bei höchstens zwei nebeneinander), beschriftet und mit Maßstabsbalken. */
function tileSheet(b: SheetScene, tiles: Tile[], title?: string): string {
  const r = getRenderer();
  const { scene, sun, center, radius } = b;
  const tw = W / 2, th = tiles.length > 2 ? H / 2 : H, aspect = tw / th;
  const scales: number[] = [];
  r.setScissorTest(true);
  try {
    // Leere Kacheln sollen nicht den Rest des vorigen Bilds zeigen.
    r.setViewport(0, 0, W, H);
    r.setScissor(0, 0, W, H);
    r.setClearColor("#E9EDF2");
    r.clear();
    tiles.forEach((v, i) => {
      const [eh, ev] = v.ext;
      const half = Math.max(ev / 2, eh / 2 / aspect, 1) * 1.18;
      const cam = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, radius * 0.01, radius * 8);
      cam.up.copy(v.up);
      cam.position.copy(center).addScaledVector(v.dir, radius * 3);
      cam.lookAt(center);
      sun.position.copy(cam.position).add(Math.abs(v.dir.z) > 0.99 ? new THREE.Vector3(radius, -radius, 0) : new THREE.Vector3(0, 0, radius * 2));
      v.prepare?.();
      const x = (i % 2) * tw, y = i < 2 ? H - th : 0; // WebGL zählt von unten
      r.setViewport(x, y, tw, th);
      r.setScissor(x, y, tw, th);
      r.render(scene, cam);
      scales.push(th / (2 * half)); // Pixel je mm
    });
  } finally {
    r.setScissorTest(false);
    r.setViewport(0, 0, W, H);
  }

  const { canvas, ctx } = copyCanvas(r);
  ctx.strokeStyle = "#7d8792";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tw + 0.5, 0);
  ctx.lineTo(tw + 0.5, H);
  if (th < H) {
    ctx.moveTo(0, th + 0.5);
    ctx.lineTo(W, th + 0.5);
  }
  ctx.stroke();
  tiles.forEach((v, i) => {
    const x0 = (i % 2) * tw, y0 = i < 2 ? 0 : th;
    drawLabel(ctx, i === 0 && title ? `${title} – ${v.label}` : v.label, x0 + 6, y0 + 6);
    if (v.oblique) return;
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
  });
  return toPng(canvas);
}

/** Kopie des gerenderten Bilds zum Beschriften. */
function copyCanvas(r: THREE.WebGLRenderer) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(r.domElement, 0, 0);
  return { canvas, ctx };
}

const toPng = (canvas: HTMLCanvasElement) => canvas.toDataURL("image/png").split(",")[1];

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.font = "bold 13px sans-serif";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillRect(x, y, ctx.measureText(text).width + 10, 19);
  ctx.fillStyle = "#1d2329";
  ctx.fillText(text, x + 5, y + 3);
}

const Y_UP = new THREE.Vector3(0, 1, 0);
const Z_UP = new THREE.Vector3(0, 0, 1);

/** Die vier maßstäblichen Außenansichten: oben, vorne, rechts, unten. */
function orthoSheet(b: Built, title?: string): string {
  const { grid, axes, size: s } = b;
  // Von unten würde das Raster genau auf der Bodenfläche liegen und sie verdecken.
  const showGrid = (on: boolean) => () => void (grid.visible = on);
  // Die Kacheln sind beschriftet; das Achsenkreuz läge hier nur angeschnitten am Rand.
  if (axes) axes.visible = false;
  try {
    return tileSheet(
      b,
      [
        { label: "Oben", dir: new THREE.Vector3(0, 0, 1), up: Y_UP, ext: [s.x, s.y], prepare: showGrid(true) },
        { label: "Vorne (−Y)", dir: new THREE.Vector3(0, -1, 0), up: Z_UP, ext: [s.x, s.z], prepare: showGrid(true) },
        { label: "Rechts (+X)", dir: new THREE.Vector3(1, 0, 0), up: Z_UP, ext: [s.y, s.z], prepare: showGrid(true) },
        { label: "Unten (von unten, X gespiegelt)", dir: new THREE.Vector3(0, 0, -1), up: Y_UP, ext: [s.x, s.y], prepare: showGrid(false) },
      ],
      title,
    );
  } finally {
    grid.visible = true;
    if (axes) axes.visible = true;
  }
}

// --- Schnitte: Wandstärken und Innenleben ---

/** Gewünschter Schnitt: Lage in Koordinaten des OpenSCAD-Codes; `objekt` nur bei getrennten Druckobjekten. */
export interface Cut {
  achse: "x" | "y" | "z";
  position: number;
  objekt?: string;
}

const AXIS = { x: 0, y: 1, z: 2 } as const;
/** Weggeschnitten wird die Seite, aus der man schaut – wie bei der Schnittansicht im Viewer. */
const CUT_VIEW = {
  x: { normal: new THREE.Vector3(-1, 0, 0), dir: new THREE.Vector3(1, 0, 0), up: Z_UP, from: "von rechts", ext: (s: THREE.Vector3) => [s.y, s.z] },
  y: { normal: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(0, -1, 0), up: Z_UP, from: "von vorne", ext: (s: THREE.Vector3) => [s.x, s.z] },
  z: { normal: new THREE.Vector3(0, 0, -1), dir: new THREE.Vector3(0, 0, 1), up: Y_UP, from: "von oben", ext: (s: THREE.Vector3) => [s.x, s.y] },
};
/** Schnittflächen je Teil in anderer Farbe, damit Passungen zwischen Teilen erkennbar sind. */
const CAP_COLORS = ["#E0475B", "#2F7DE1", "#2FA866", "#B565E0", "#E08A1E", "#1FA7A7"];
/** Winziger Versatz: Liegt eine Fläche genau in der Schnittebene, wäre das Ergebnis Zufall. */
const CUT_NUDGE = 0.013;

/**
 * Szene mit einer verschiebbaren Schnittebene; das Material in der Ebene wird als farbige Fläche gefüllt.
 * `neutral`: alles andere hellgrau statt in den Teilfarben – so sind Schnittflächen eindeutig und dunkle Teile lesbar.
 */
function buildCutScene(parts: SnapPart[], neutral = false) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#E9EDF2");
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  scene.add(sun);
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);

  const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6);
  const clippingPlanes = [plane];
  const owned: { dispose(): void }[] = [];
  const caps: THREE.Mesh[] = [];
  const quad = new THREE.PlaneGeometry(radius * 6, radius * 6);
  owned.push(quad);
  parts.forEach((p, i) => {
    const color = neutral ? "#C3C9D0" : isLight(p.color) && /^#f/i.test(p.color) ? "#D8D8D8" : p.color;
    const geometry = shared(p.geometry);
    const edges = shared(edgesFor(p.geometry));
    const solid = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, clippingPlanes, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const line = new THREE.LineBasicMaterial({ color: isLight(color) ? "#2a3038" : "#dfe4ea", transparent: true, opacity: 0.6, clippingPlanes });
    // Hinter der Ebene Rückseiten zählen, Vorderseiten abziehen: Übrig bleibt, wo die Ebene Material trifft.
    const count = (side: THREE.Side, op: THREE.StencilOp) =>
      new THREE.MeshBasicMaterial({
        side, clippingPlanes, colorWrite: false, depthWrite: false, depthFunc: THREE.AlwaysDepth,
        stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op,
      });
    const back = count(THREE.BackSide, THREE.IncrementWrapStencilOp);
    const front = count(THREE.FrontSide, THREE.DecrementWrapStencilOp);
    const capMat = new THREE.MeshBasicMaterial({
      color: CAP_COLORS[i % CAP_COLORS.length], side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    });
    owned.push(geometry, edges, solid, line, back, front, capMat);
    const add = (o: THREE.Object3D, order: number) => {
      o.renderOrder = order;
      scene.add(o);
    };
    add(new THREE.Mesh(geometry, back), i * 3 + 1);
    add(new THREE.Mesh(geometry, front), i * 3 + 2);
    const cap = new THREE.Mesh(quad, capMat);
    cap.onAfterRender = (r) => r.clearStencil();
    caps.push(cap);
    add(cap, i * 3 + 3);
    add(new THREE.Mesh(geometry, solid), 1000);
    add(new THREE.LineSegments(edges, line), 1001);
  });

  /** Schnittebene setzen (sichtbar bleibt normal·p + constant ≥ 0); null = ungeschnitten. */
  const setCut = (cut: { normal: THREE.Vector3; constant: number } | null) => {
    plane.normal.copy(cut?.normal ?? new THREE.Vector3(0, 0, -1));
    plane.constant = cut?.constant ?? 1e6;
    for (const cap of caps) {
      cap.visible = !!cut;
      if (!cut) continue;
      plane.projectPoint(center, cap.position);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), plane.normal);
    }
  };
  setCut(null);
  return { scene, sun, box, center, size, radius, plane, setCut, dispose: () => owned.forEach((o) => o.dispose()) };
}

const OBLIQUE = new THREE.Vector3(0.75, -1.15, 0.85).normalize();

/** Ausdehnung eines Quaders im Bild einer Kamera mit Blickrichtung `dir`. */
function projectedSize(size: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3) {
  const right = up.clone().cross(dir).normalize();
  const vert = dir.clone().cross(right).normalize();
  const along = (v: THREE.Vector3) => Math.abs(v.x) * size.x + Math.abs(v.y) * size.y + Math.abs(v.z) * size.z;
  return [along(right), along(vert)];
}

const mm = (n: number) => (Math.abs(n) < 0.05 ? 0 : n).toFixed(1).replace("-", "−").replace(".", ",");

/** Blatt mit bis zu drei Schnitten (Anzeige-Koordinaten) und einer aufgeschnittenen Schrägansicht. */
function cutSheet(parts: SnapPart[], cuts: { achse: Cut["achse"]; pos: number }[], title?: string): string {
  const offset = parts[0].offset ?? [0, 0, 0];
  const b = buildCutScene(parts, true);
  const plane = (c: (typeof cuts)[number]) => {
    const { normal } = CUT_VIEW[c.achse];
    const pos = c.pos + CUT_NUDGE;
    return { normal, constant: -normal.getComponent(AXIS[c.achse]) * pos };
  };
  try {
    const tiles: Tile[] = cuts.map((c) => {
      const v = CUT_VIEW[c.achse];
      const label = `Schnitt ${c.achse.toUpperCase()} = ${mm(c.pos - offset[AXIS[c.achse]])} (${v.from})`;
      return { label, dir: v.dir, up: v.up, ext: v.ext(b.size), prepare: () => b.setCut(plane(c)) };
    });
    // Schräg aufgeschnitten: der Schnitt längs (Y) zeigt am meisten, sonst der erste gewünschte.
    const main = cuts.find((c) => c.achse === "y") ?? cuts[0];
    tiles.push({
      label: `Schräg, aufgeschnitten bei ${main.achse.toUpperCase()} = ${mm(main.pos - offset[AXIS[main.achse]])}`,
      dir: OBLIQUE, up: Z_UP, ext: projectedSize(b.size, OBLIQUE, Z_UP), oblique: true,
      prepare: () => b.setCut(plane(main)),
    });
    return tileSheet(b, tiles, title);
  } finally {
    b.dispose();
  }
}

/** So viele Druckobjekte bekommen von selbst ein Schnittblatt (mehr würde nur Token kosten). */
const MAX_CUT_OBJECTS = 3;

/** Schnittblätter: je Druckobjekt einmal durch die Mitte, dazu die von Claude gewünschten Schnitte. */
function cutImages(parts: SnapPart[], cuts: Cut[]) {
  const out: { images: string[]; labels: string[]; notes: string[] } = { images: [], labels: [], notes: [] };
  const keys = [...new Set(parts.map((p) => p.object ?? ""))];
  const named = parts.map((p) => ({ name: p.name ?? "", label: p.label ?? "" }));
  const objects = keys.map((key) => {
    const own = parts.filter((p) => (p.object ?? "") === key);
    const box = new THREE.Box3();
    for (const p of own) box.union((p.geometry.computeBoundingBox(), p.geometry.boundingBox!));
    return { key, label: keys.length > 1 ? objectLabel(key, named) : "", parts: own, box, cuts: [] as { achse: Cut["achse"]; pos: number }[] };
  });
  for (const c of cuts) {
    const wanted = c.objekt?.trim().replace(/^@/, "").toLowerCase();
    const o = keys.length < 2 ? objects[0] : objects.find((x) => x.key.toLowerCase() === wanted || x.label.toLowerCase() === wanted);
    if (!o) {
      out.notes.push(`Schnitt ${c.achse.toUpperCase()} = ${c.position} ausgelassen: ${wanted ? `Objekt „${c.objekt}“ gibt es nicht` : "objekt fehlt"} (vorhanden: ${keys.join(", ")}).`);
      continue;
    }
    const i = AXIS[c.achse], off = o.parts[0].offset?.[i] ?? 0;
    const lo = o.box.min.getComponent(i), hi = o.box.max.getComponent(i), pos = c.position + off;
    if (pos <= lo || pos >= hi) {
      out.notes.push(`Schnitt ${c.achse.toUpperCase()} = ${c.position} ausgelassen: liegt außerhalb des Modells (${mm(lo - off)} bis ${mm(hi - off)}).`);
      continue;
    }
    o.cuts.push({ achse: c.achse, pos });
  }
  objects.forEach((o, n) => {
    const of = o.label ? ` „${o.label}“` : "";
    if (n < MAX_CUT_OBJECTS) {
      const mid = o.box.getCenter(new THREE.Vector3());
      out.images.push(cutSheet(o.parts, (["x", "y", "z"] as const).map((achse) => ({ achse, pos: mid.getComponent(AXIS[achse]) })), o.label));
      out.labels.push(`Schnitte durch die Mitte${of} (X, Y, Z und schräg aufgeschnitten)`);
    }
    if (o.cuts.length) {
      out.images.push(cutSheet(o.parts, o.cuts.slice(0, 3), o.label));
      out.labels.push(`gewünschte Schnitte${of}`);
    }
  });
  if (objects.length > MAX_CUT_OBJECTS)
    out.notes.push(`Schnitte gibt es von selbst nur für die ersten ${MAX_CUT_OBJECTS} Objekte; weitere bei Bedarf über \`schnitte\` anfordern.`);
  return out;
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
 * Kontrollbilder eines Render-Ergebnisses für Claude: zwei Schrägansichten, ein Blatt mit maßstäblichen
 * Ansichten (oben/vorne/rechts/unten) und Schnitte durch das Innere. Bei mehreren Druckplatten ein Blatt je
 * Platte (höchstens drei), damit die Objekte nicht winzig werden. Bild 0 dient auch als Vorschaubild.
 * `labels` beschreibt jedes Bild, `notes` nennt nicht ausführbare Schnitte.
 */
export function modelImages(parts: SnapPart[], stats?: ModelStats, ghost?: THREE.BufferGeometry, cuts: Cut[] = []) {
  const all = buildScene(parts, { lines: true, ghost });
  const images: string[] = [];
  const labels = ["Schrägansicht von vorne rechts oben", "Ansicht von hinten links oben"];
  try {
    images.push(...renderViews(all, VIEWS));
    if ((stats?.plates ?? 1) <= 1) {
      images.push(orthoSheet(all));
      labels.push("maßstäbliche Ansichten (oben, vorne, rechts, unten)");
    }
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
        labels.push(`Druckplatte ${pl}: maßstäbliche Ansichten (oben, vorne, rechts, unten)`);
      } finally {
        b.dispose();
      }
    }
  }
  const inside = cutImages(parts, cuts);
  return { images: [...images, ...inside.images], labels: [...labels, ...inside.labels], notes: inside.notes };
}

// --- „Stelle zeigen“: vom Nutzer markierte Stellen ---

/** Eine angeklickte Stelle in Anzeige-Koordinaten. */
export interface Spot {
  nr: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  /** Getroffenes Teil. */
  part: { name: string; label: string; object: string; offset?: [number, number, number] };
  /** Schnittebene, die beim Klicken aktiv war (Stelle liegt evtl. im Inneren). */
  cut?: { normal: THREE.Vector3; constant: number };
}

const SPOT_COLOR = "#0E7C8B";

function drawSpot(ctx: CanvasRenderingContext2D, x: number, y: number, nr: number, hidden: boolean) {
  // Die Nummer steht neben der Stelle, damit sie das gemeinte Detail nicht verdeckt.
  const nx = x + (x > W - 60 ? -34 : 34), ny = y + (y < 60 ? 34 : -34);
  ctx.save();
  for (const [color, width] of [["#ffffff", 5], [SPOT_COLOR, 2.5]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x + Math.sign(nx - x) * 6, y + Math.sign(ny - y) * 6);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    ctx.setLineDash(hidden ? [4, 3] : []);
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(nx, ny, 13, 0, Math.PI * 2);
  ctx.fillStyle = SPOT_COLOR;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(nr), nx, ny + 1);
  ctx.restore();
}

/** Bilder zu den markierten Stellen: zuerst eine Übersicht mit allen Nummern, dann jede Stelle aus der Nähe. */
export function spotImages(parts: SnapPart[], spots: Spot[]): string[] {
  const b = buildCutScene(parts);
  const r = getRenderer();
  const targets = parts.map((p) => new THREE.Mesh(p.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const ray = new THREE.Raycaster();
  /** Abstand zum nächsten (nicht weggeschnittenen) Hindernis von der Stelle aus in Richtung Kamera. */
  const blockedAt = (s: Spot, dir: THREE.Vector3, cut: Spot["cut"]) => {
    ray.set(s.point.clone().addScaledVector(s.normal, 0.02), dir);
    const plane = cut && new THREE.Plane(cut.normal, cut.constant);
    return ray.intersectObjects(targets, false).find((h) => h.distance > 0.02 && (!plane || plane.distanceToPoint(h.point) >= -1e-3))?.distance ?? Infinity;
  };
  const shot = (dir: THREE.Vector3, target: THREE.Vector3, half: number, dist: number, label: string, marks: { spot: Spot; hidden: boolean }[]) => {
    const cam = new THREE.OrthographicCamera(-half * (W / H), half * (W / H), half, -half, 0, dist + b.radius * 4);
    cam.up.copy(Math.abs(dir.z) > 0.99 ? Y_UP : Z_UP);
    cam.position.copy(target).addScaledVector(dir, dist);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    b.sun.position.copy(cam.position).add(new THREE.Vector3(0, 0, b.radius));
    r.setViewport(0, 0, W, H);
    r.render(b.scene, cam);
    const { canvas, ctx } = copyCanvas(r);
    drawLabel(ctx, label, 8, 8);
    for (const { spot, hidden } of marks) {
      const v = spot.point.clone().project(cam);
      drawSpot(ctx, ((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H, spot.nr, hidden);
    }
    return toPng(canvas);
  };

  try {
    const images: string[] = [];
    // Übersicht: die Blickrichtung, aus der die meisten Stellen zu sehen sind.
    const first = spots[0].cut;
    const cut = first && spots.every((s) => s.cut && s.cut.normal.equals(first.normal) && s.cut.constant === first.constant) ? first : undefined;
    const visible = (dir: THREE.Vector3) => spots.map((s) => s.normal.dot(dir) > 0.05 && blockedAt(s, dir, cut) === Infinity);
    let best = { dir: OBLIQUE, seen: visible(OBLIQUE) };
    for (const [x, y, z] of [[-1, -1.1, 0.85], [1, 1.1, 0.85], [-1, 1.1, 0.85], [0.75, -1.15, -0.85], [-1, 1.1, -0.85], [0.1, -0.2, 1], [0.1, -0.2, -1]]) {
      const dir = new THREE.Vector3(x, y, z).normalize();
      const seen = visible(dir);
      if (seen.filter(Boolean).length > best.seen.filter(Boolean).length) best = { dir, seen };
    }
    b.setCut(cut ?? null);
    const [eh, ev] = projectedSize(b.size, best.dir, Z_UP);
    images.push(
      shot(best.dir, b.center, Math.max(ev / 2, eh / 2 / (W / H), 1) * 1.15, b.radius * 3, `Übersicht${best.dir.z < 0 ? " (von unten)" : ""}`, spots.map((spot, i) => ({ spot, hidden: !best.seen[i] }))),
    );
    // Nahaufnahmen: leicht schräg auf die Fläche geschaut.
    for (const s of spots) {
      const n = s.normal;
      const dir = Math.abs(n.z) > 0.9
        ? n.clone().add(new THREE.Vector3(0.3, -0.45, 0)).normalize()
        : n.clone().add(Z_UP.clone().cross(n).normalize().multiplyScalar(0.3)).add(new THREE.Vector3(0, 0, 0.35)).normalize();
      const half = Math.min(Math.max(b.radius * 0.4, 8), b.radius * 1.1);
      // Liegt etwas davor (Innenseite, Nut), beginnt das Bild erst dahinter.
      const dist = Math.min(b.radius * 3, blockedAt(s, dir, s.cut) * 0.95);
      b.setCut(s.cut ?? null);
      images.push(shot(dir, s.point, half, dist, `Stelle ${s.nr}`, [{ spot: s, hidden: false }]));
    }
    return images;
  } finally {
    for (const t of targets) (t.material as THREE.Material).dispose();
    b.dispose();
  }
}
