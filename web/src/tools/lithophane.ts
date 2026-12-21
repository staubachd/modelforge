// Lithophan: aus einem Foto wird ein Relief, dessen Stärke der Helligkeit folgt (dunkel = dick). Gegen das Licht gehalten
// erscheint das Bild. Das Netz wird direkt im Browser berechnet (Höhenfeld mit Vorder-/Rückseite und geschlossenen Rändern),
// nicht über OpenSCAD – mit über 100 000 Messpunkten wäre der Code dafür viel zu groß und zu langsam.
import type { ParamValue } from "../openscad/params";

export type LithoForm = "flach" | "gebogen" | "zylinder";

export interface LithoSettings {
  form: LithoForm;
  values: Record<string, ParamValue>;
}

/** Graustufenbild: Helligkeit 0 (schwarz) … 1 (weiß), zeilenweise von oben links. */
export interface LithoImage {
  width: number;
  height: number;
  data: Float32Array;
}

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  breite: 100,
  winkel: 90,
  durchmesser: 80,
  wiederholungen: 1,
  staerke_min: 0.8,
  staerke_max: 3,
  helligkeit: 0,
  kontrast: 100,
  glaettung: 0.2,
  negativ: false,
  rand: 3,
  rand_staerke: 4,
  fuss: true,
  fuss_tiefe: 20,
  fuss_hoehe: 5,
  aufloesung: 0.25,
};

export const DEFAULT_SETTINGS: LithoSettings = { form: "flach", values: { ...DEFAULT_VALUES } };

/** Obergrenze der Messpunkte je Fläche – darüber wird das Raster automatisch gröber (Dateigröße, Rechenzeit). */
const MAX_POINTS = 140_000;

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Regler der Seite im Customizer-Format (nur für die Anzeige – das Netz entsteht in buildLithophane). */
export function lithoParamSpec(s: LithoSettings): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const cyl = s.form === "zylinder";
  const lines = [
    "/* [Größe] */",
    ...(cyl
      ? [
          "// Innendurchmesser des Zylinders in mm",
          `durchmesser = ${num(v.durchmesser, 80)}; // [30:1:200]`,
          "// Wie oft das Bild rundherum erscheint (bei Hochformat 2–3)",
          `wiederholungen = ${num(v.wiederholungen, 1)}; // [1:1:6]`,
        ]
      : [
          "// Gesamtbreite in mm (die Höhe folgt dem Seitenverhältnis des Fotos)",
          `breite = ${num(v.breite, 100)}; // [30:1:250]`,
        ]),
    ...(s.form === "gebogen" ? ["// Biegung in Grad", `winkel = ${num(v.winkel, 90)}; // [20:5:180]`] : []),
    "/* [Stärke] */",
    "// Stärke an hellen Stellen in mm",
    `staerke_min = ${num(v.staerke_min, 0.8)}; // [0.4:0.1:3]`,
    "// Stärke an dunklen Stellen in mm",
    `staerke_max = ${num(v.staerke_max, 3)}; // [1:0.1:8]`,
    "/* [Bild] */",
    "// Helligkeit in Prozent",
    `helligkeit = ${num(v.helligkeit, 0)}; // [-50:1:50]`,
    "// Kontrast in Prozent",
    `kontrast = ${num(v.kontrast, 100)}; // [50:5:250]`,
    "// Glättung in mm – mildert Bildrauschen",
    `glaettung = ${num(v.glaettung, 0.2)}; // [0:0.05:1.5]`,
    "// Negativ (hell und dunkel vertauschen)",
    `negativ = ${v.negativ === true};`,
    "/* [Rahmen] */",
    cyl ? "// Ring oben und unten in mm (0 = ohne)" : "// Rahmenbreite in mm (0 = ohne)",
    `rand = ${num(v.rand, 3)}; // [0:0.5:15]`,
    "// Stärke des Rahmens in mm",
    `rand_staerke = ${num(v.rand_staerke, 4)}; // [1:0.5:10]`,
    ...(cyl
      ? []
      : [
          "// Standfuß unten – das Lithophan steht von selbst und druckt stehend sicher",
          `fuss = ${v.fuss !== false};`,
          "// Tiefe des Standfußes in mm",
          `fuss_tiefe = ${num(v.fuss_tiefe, 20)}; // [5:1:50]`,
          "// Höhe des Standfußes in mm",
          `fuss_hoehe = ${num(v.fuss_hoehe, 5)}; // [2:1:20]`,
        ]),
    "/* [Detail] */",
    "// Rasterabstand in mm (kleiner = feiner, größere Datei)",
    `aufloesung = ${num(v.aufloesung, 0.25)}; // [0.1:0.05:0.6]`,
  ];
  return lines.join("\n");
}

export interface LithoLayout {
  form: LithoForm;
  /** Abgewickelte Breite (Zylinder: Umfang) und Gesamthöhe in mm. */
  W: number;
  H: number;
  /** Bildfläche in mm (beim Zylinder: eine Wiederholung). */
  imgW: number;
  imgH: number;
  /** Tatsächlicher Rasterabstand (nach der Begrenzung der Punktzahl). */
  res: number;
  nx: number;
  nz: number;
  /** Radius der Innen-/Vorderseite (gebogen, Zylinder). */
  R: number;
}

export function lithoLayout(s: LithoSettings, img: { width: number; height: number }): LithoLayout {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const aspect = img.height / img.width;
  const rand = Math.max(0, num(v.rand, 3));
  const foot = s.form !== "zylinder" && v.fuss !== false ? Math.max(0, num(v.fuss_hoehe, 5)) : 0;
  let W: number, imgW: number, R = 0;
  if (s.form === "zylinder") {
    R = Math.max(10, num(v.durchmesser, 80)) / 2;
    W = 2 * Math.PI * R;
    imgW = W / Math.max(1, Math.round(num(v.wiederholungen, 1)));
  } else {
    W = Math.max(10, num(v.breite, 100));
    imgW = Math.max(5, W - 2 * rand);
    if (s.form === "gebogen") {
      // Das Relief zeigt in die Wölbung – der Radius muss deutlich größer bleiben als die größte Stärke (auch am Fuß)
      const thick = Math.max(num(v.staerke_max, 3), num(v.rand_staerke, 4), (num(v.fuss_tiefe, 20) + num(v.rand_staerke, 4)) / 2);
      R = Math.max(W / ((Math.max(5, num(v.winkel, 90)) * Math.PI) / 180), thick + 5);
    }
  }
  const imgH = imgW * aspect;
  const H = imgH + 2 * rand + foot;
  const res = Math.max(num(v.aufloesung, 0.25), Math.sqrt((W * H) / MAX_POINTS));
  const nx = s.form === "zylinder" ? Math.max(8, Math.round(W / res)) : Math.max(2, Math.round(W / res) + 1);
  const nz = Math.max(2, Math.round(H / res) + 1);
  return { form: s.form, W, H, imgW, imgH, res, nx, nz, R };
}

/** Bild auf das Messraster bringen: verkleinern per Mittelwert, vergrößern bilinear. */
function resample(img: LithoImage, cw: number, ch: number): Float32Array {
  const out = new Float32Array(cw * ch);
  const sx = img.width / cw, sy = img.height / ch;
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      if (sx > 1 || sy > 1) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
        let sum = 0, n = 0;
        for (let yy = y0; yy < Math.min(y1, img.height); yy++)
          for (let xx = x0; xx < Math.min(x1, img.width); xx++, n++) sum += img.data[yy * img.width + xx];
        out[y * cw + x] = n ? sum / n : 0;
      } else {
        const fx = Math.min(img.width - 1, Math.max(0, (x + 0.5) * sx - 0.5)), fy = Math.min(img.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
        const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
        const ix1 = Math.min(img.width - 1, ix + 1), iy1 = Math.min(img.height - 1, iy + 1);
        const a = img.data[iy * img.width + ix], b = img.data[iy * img.width + ix1];
        const c = img.data[iy1 * img.width + ix], d = img.data[iy1 * img.width + ix1];
        out[y * cw + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    }
  return out;
}

/** Gaußsche Glättung (getrennt in x und y); `wrap` für den Zylinder (Bild läuft rundherum). */
function blur(data: Float32Array, w: number, h: number, sigma: number, wrap: boolean): Float32Array {
  if (sigma < 0.3) return data;
  const r = Math.ceil(sigma * 3);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const ks = k.reduce((a, b) => a + b, 0);
  const tmp = new Float32Array(data.length), out = new Float32Array(data.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = wrap ? (((x + i) % w) + w) % w : Math.min(w - 1, Math.max(0, x + i));
        s += data[y * w + xx] * k[i + r];
      }
      tmp[y * w + x] = s / ks;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r];
      out[y * w + x] = s / ks;
    }
  return out;
}

export interface LithoMesh {
  /** Binäres STL. */
  stl: ArrayBuffer;
  triangles: number;
  layout: LithoLayout;
}

/**
 * Innen- (a) und Außenversatz (b) je Messpunkt, zeilenweise von unten (j = 0) nach oben. Stärke = b − a.
 * Bild, Rahmen und Standfuß stecken alle in diesen beiden Feldern.
 */
export function lithoOffsets(s: LithoSettings, img: LithoImage) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const L = lithoLayout(s, img);
  const { W, H, imgW, imgH, nx, nz } = L;
  const cyl = L.form === "zylinder";
  const tMin = Math.max(0.2, num(v.staerke_min, 0.8));
  const tMax = Math.max(tMin + 0.1, num(v.staerke_max, 3));
  const rand = Math.max(0, num(v.rand, 3)), rs = Math.max(0.4, num(v.rand_staerke, 4));
  const foot = !cyl && v.fuss !== false ? Math.max(0, num(v.fuss_hoehe, 5)) : 0;
  const ft = Math.max(rs, num(v.fuss_tiefe, 20));
  const bright = num(v.helligkeit, 0) / 100, contrast = num(v.kontrast, 100) / 100, neg = v.negativ === true;

  // Bild auf ein Raster in der Größe der Bildfläche bringen, dann Helligkeit/Kontrast/Glättung
  const cw = Math.max(2, Math.round(imgW / L.res)), ch = Math.max(2, Math.round(imgH / L.res));
  const lum = blur(resample(img, cw, ch), cw, ch, num(v.glaettung, 0.2) / L.res, cyl && rand >= 0);
  const sample = (iu: number, iv: number) => {
    const fx = Math.min(cw - 1, Math.max(0, iu * cw - 0.5)), fy = Math.min(ch - 1, Math.max(0, iv * ch - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const ix1 = cyl ? (ix + 1) % cw : Math.min(cw - 1, ix + 1), iy1 = Math.min(ch - 1, iy + 1);
    const a = lum[iy * cw + ix], b = lum[iy * cw + ix1], c = lum[iy1 * cw + ix], d = lum[iy1 * cw + ix1];
    let l = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    l = (l - 0.5) * contrast + 0.5 + bright;
    l = Math.min(1, Math.max(0, l));
    return neg ? 1 - l : l;
  };

  const a = new Float32Array(nx * nz), b = new Float32Array(nx * nz);
  const du = cyl ? W / nx : W / (nx - 1), dz = H / (nz - 1);
  const imgTop = H - rand;
  for (let j = 0; j < nz; j++) {
    const z = j * dz;
    for (let i = 0; i < nx; i++) {
      const u = i * du, k = j * nx + i;
      if (z < foot) {
        a[k] = -(ft - rs) / 2;
        b[k] = rs + (ft - rs) / 2;
      } else if (z < foot + rand || z > imgTop || (!cyl && (u < rand || u > W - rand))) b[k] = rs;
      else {
        const iu = cyl ? (u % imgW) / imgW : (u - rand) / imgW;
        b[k] = tMin + (1 - sample(iu, (imgTop - z) / imgH)) * (tMax - tMin);
      }
    }
  }
  return { layout: L, a, b, du, dz, tMin };
}

/**
 * Durchlicht-Vorschau: so etwa sieht das Lithophan vor einer Lampe aus (Licht nimmt mit der Stärke exponentiell ab;
 * weißes PLA lässt je mm grob ein Drittel durch). RGBA, oben links zuerst, Blick von vorn bzw. von außen.
 */
export function lithoPreview(s: LithoSettings, img: LithoImage, maxWidth = 360) {
  const { layout: L, a, b, tMin } = lithoOffsets(s, img);
  const step = Math.max(1, Math.ceil(L.nx / maxWidth));
  const w = Math.floor(L.nx / step), h = Math.floor(L.nz / step);
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (L.nz - 1 - y * step) * L.nx + x * step;
      const t = Math.exp(-1.1 * (b[k] - a[k] - tMin));
      const o = (y * w + x) * 4;
      rgba[o] = 255 * t;
      rgba[o + 1] = 232 * t;
      rgba[o + 2] = 190 * t;
      rgba[o + 3] = 255;
    }
  return { width: w, height: h, data: rgba };
}

/**
 * Baut das geschlossene Netz. Koordinaten: x = Breite, z = Höhe (gedruckt wird stehend – so bildet die Düse die
 * Stärke in der Ebene ab, das ergibt feinere Übergänge als liegend). Das Relief zeigt zum Betrachter (flach: nach vorn = −y,
 * gebogen: in die Wölbung hinein, Zylinder: nach außen), die glatte Seite zum Licht.
 */
export function buildLithophane(s: LithoSettings, img: LithoImage): LithoMesh {
  const { layout: L, a, b, du, dz } = lithoOffsets(s, img);
  const { W, nx, nz, R, form } = L;
  const cyl = form === "zylinder";
  const inner = new Float32Array(nx * nz * 3), outer = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      place(inner, k * 3, i * du, j * dz, a[k]);
      place(outer, k * 3, i * du, j * dz, b[k]);
    }
  function place(arr: Float32Array, k: number, u: number, z: number, d: number) {
    if (form === "flach") {
      arr[k] = u - W / 2;
      arr[k + 1] = -d;
    } else if (form === "gebogen") {
      const t = (u - W / 2) / R;
      arr[k] = (R - d) * Math.sin(t);
      arr[k + 1] = -R + (R - d) * Math.cos(t);
    } else {
      const t = u / R;
      arr[k] = -(R + d) * Math.sin(t);
      arr[k + 1] = (R + d) * Math.cos(t);
    }
    arr[k + 2] = z;
  }

  // Dreiecke zählen und schreiben. Alle drei Abbildungen kehren die Orientierung des Rasters um (Relief nach vorn bzw. außen,
  // Bild nicht gespiegelt) – die Vierecke werden darum umgedreht geschrieben.
  const cols = cyl ? nx : nx - 1;
  const quads = 2 * cols * (nz - 1) + 2 * cols + (cyl ? 0 : 2 * (nz - 1));
  const triangles = quads * 2;
  const stl = new ArrayBuffer(84 + triangles * 50);
  const dv = new DataView(stl);
  dv.setUint32(80, triangles, true);
  let o = 84;
  const tri = (p: Float32Array, pi: number, q: Float32Array, qi: number, r: Float32Array, ri: number) => {
    const ax = p[pi], ay = p[pi + 1], az = p[pi + 2];
    const ux = q[qi] - ax, uy = q[qi + 1] - ay, uz = q[qi + 2] - az;
    const vx = r[ri] - ax, vy = r[ri + 1] - ay, vz = r[ri + 2] - az;
    let nxv = uy * vz - uz * vy, nyv = uz * vx - ux * vz, nzv = ux * vy - uy * vx;
    const len = Math.hypot(nxv, nyv, nzv) || 1;
    nxv /= len; nyv /= len; nzv /= len;
    dv.setFloat32(o, nxv, true); dv.setFloat32(o + 4, nyv, true); dv.setFloat32(o + 8, nzv, true);
    dv.setFloat32(o + 12, ax, true); dv.setFloat32(o + 16, ay, true); dv.setFloat32(o + 20, az, true);
    dv.setFloat32(o + 24, q[qi], true); dv.setFloat32(o + 28, q[qi + 1], true); dv.setFloat32(o + 32, q[qi + 2], true);
    dv.setFloat32(o + 36, r[ri], true); dv.setFloat32(o + 40, r[ri + 1], true); dv.setFloat32(o + 44, r[ri + 2], true);
    dv.setUint16(o + 48, 0, true);
    o += 50;
  };
  type V = [Float32Array, number];
  // Viereck A-B-C-D im Raster (u, z, Stärke) – umgedreht geschrieben, damit die Flächen nach außen zeigen
  const quad = (A: V, B: V, C: V, D: V) => {
    [B, D] = [D, B];
    tri(A[0], A[1], B[0], B[1], C[0], C[1]);
    tri(A[0], A[1], C[0], C[1], D[0], D[1]);
  };
  const I = (i: number, j: number): V => [inner, (j * nx + (i % nx)) * 3];
  const O = (i: number, j: number): V => [outer, (j * nx + (i % nx)) * 3];
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < cols; i++) {
      quad(O(i, j), O(i, j + 1), O(i + 1, j + 1), O(i + 1, j)); // Relief (nach hinten/außen)
      quad(I(i, j), I(i + 1, j), I(i + 1, j + 1), I(i, j + 1)); // glatte Seite
    }
  for (let i = 0; i < cols; i++) {
    quad(I(i, 0), O(i, 0), O(i + 1, 0), I(i + 1, 0)); // unten
    quad(I(i, nz - 1), I(i + 1, nz - 1), O(i + 1, nz - 1), O(i, nz - 1)); // oben
  }
  if (!cyl)
    for (let j = 0; j < nz - 1; j++) {
      quad(I(0, j), I(0, j + 1), O(0, j + 1), O(0, j)); // links
      quad(I(nx - 1, j), O(nx - 1, j), O(nx - 1, j + 1), I(nx - 1, j + 1)); // rechts
    }

  // In der Ebene mittig auf das Bett
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let t = 0; t < triangles; t++)
    for (let p = 0; p < 3; p++) {
      const x = dv.getFloat32(84 + t * 50 + 12 + p * 12, true), y = dv.getFloat32(84 + t * 50 + 16 + p * 12, true);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (let t = 0; t < triangles; t++)
    for (let p = 0; p < 3; p++) {
      const at = 84 + t * 50 + 12 + p * 12;
      dv.setFloat32(at, dv.getFloat32(at, true) - cx, true);
      dv.setFloat32(at + 4, dv.getFloat32(at + 4, true) - cy, true);
    }
  return { stl, triangles, layout: L };
}

/** OpenSCAD-Datei für das gespeicherte Projekt: bindet das Relief als Referenzdatei ein. */
export function lithoProjectCode(s: LithoSettings, L: LithoLayout, refName: string, photoName: string | null, color: string) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const form = s.form === "zylinder" ? `Zylinder, Ø ${num(v.durchmesser, 80)} mm innen` : s.form === "gebogen" ? `gebogen um ${num(v.winkel, 90)}°` : "flach";
  return `// Lithophan – erstellt mit dem ModelForge-Werkzeug „Lithophan“${photoName ? ` aus dem Foto ${photoName}` : ""}
// Form: ${form}; ${L.W.toFixed(1)} × ${L.H.toFixed(1)} mm (abgewickelt), Stärke ${num(v.staerke_min, 0.8)}–${num(v.staerke_max, 3)} mm.
// Das Relief ist als Referenzdatei ${refName} hinterlegt. Für andere Bildeinstellungen das Werkzeug erneut verwenden;
// hier lassen sich z. B. Halter, Sockel oder Aufhängung ergänzen.
// Druck: stehend, 100 % Füllung, weißes PLA.

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, lithophan:Lithophan ${color}]

if (part == "all" || part == "lithophan") import("${refName}", convexity = 10);
`;
}
