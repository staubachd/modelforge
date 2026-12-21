// Sortierschale: Schubladeneinsatz mit Fächern, abgerundeten Innenkanten und automatischer Teilung in Druckteile.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";

export interface TraySettings {
  values: Record<string, ParamValue>;
  color: string;
  /** Größer als das Druckbett? Dann in mehrere Schalen teilen, die nebeneinander in der Schublade liegen. */
  split: boolean;
}

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  breite: 200,
  tiefe: 150,
  hoehe: 40,
  spiel: 0.5,
  faecher_x: 3,
  faecher_y: 2,
  aufteilung_x: "",
  aufteilung_y: "",
  wand: 1.6,
  trennwand: 1.2,
  boden: 1.2,
  absenkung: 0,
  eckenradius: 4,
  innen_radius: 6,
};

export const COLORS: Record<string, string> = {
  Weiß: "#F2F2F2",
  Grau: "#8E9196",
  Schwarz: "#1F1F1F",
  Blau: "#2563EB",
  Grün: "#16A34A",
  Rosa: "#F4A6C6",
};

export const DEFAULT_SETTINGS: TraySettings = { values: { ...DEFAULT_VALUES }, color: COLORS.Grau, split: true };

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

/** Wie `gewichte()` im OpenSCAD-Code: Verhältnisse durch Leerzeichen, „;“, „/“ oder „|“ getrennt, Dezimalkomma erlaubt. */
export function parseWeights(s: string, n: number): number[] {
  const w = s
    .split(/[\s;/|]+/)
    .map((t) => Number(t.replace(",", ".").replace(/[^0-9.]/g, "")))
    .filter((x) => Number.isFinite(x) && x > 0);
  return w.length ? w : Array.from({ length: Math.max(1, Math.round(n)) }, () => 1);
}

export interface AxisLayout {
  /** Innenmaße der Fächer entlang der Achse. */
  cells: number[];
  /** Außenmaße der Druckteile entlang der Achse. */
  pieces: number[];
}

/** Rechnet eine Achse so wie der OpenSCAD-Code: `p` Druckteile, Fächer gleichmäßig nach Anzahl auf sie verteilt. */
export function layoutAxis(total: number, weights: number[], p: number, wand: number, trenn: number, spiel: number): AxisLayout {
  const n = weights.length;
  const usable = total - 2 * spiel - p * 2 * wand - (n - p) * trenn - (p - 1) * spiel;
  const sum = weights.reduce((a, b) => a + b, 0);
  const cells = weights.map((g) => (usable * g) / sum);
  const pieces = Array.from({ length: p }, (_, k) => {
    const i0 = Math.floor((k * n) / p), i1 = Math.floor(((k + 1) * n) / p) - 1;
    return 2 * wand + cells.slice(i0, i1 + 1).reduce((a, b) => a + b, 0) + (i1 - i0) * trenn;
  });
  return { cells, pieces };
}

/** Kleinste Teilung, bei der jedes Druckteil aufs Bett passt (höchstens ein Teil je Fach). */
function piecesFor(total: number, weights: number[], bed: number, wand: number, trenn: number, spiel: number, split: boolean) {
  if (!split) return 1;
  for (let p = 1; p <= weights.length; p++) if (Math.max(...layoutAxis(total, weights, p, wand, trenn, spiel).pieces) <= bed - 2) return p;
  return weights.length;
}

export interface TrayLayout {
  x: AxisLayout;
  y: AxisLayout;
  px: number;
  py: number;
  /** Nutzbare Höhe der Fächer (Boden bis Oberkante). */
  depth: number;
  /** Fächer passen nicht – Wände und Spiel brauchen mehr Platz als vorhanden. */
  invalid: boolean;
}

export function trayLayout(s: TraySettings, bed: [number, number, number]): TrayLayout {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const wand = num(v.wand, 1.6), trenn = num(v.trennwand, 1.2), spiel = num(v.spiel, 0.5);
  const gx = parseWeights(String(v.aufteilung_x ?? ""), num(v.faecher_x, 3));
  const gy = parseWeights(String(v.aufteilung_y ?? ""), num(v.faecher_y, 2));
  const px = piecesFor(num(v.breite, 200), gx, bed[0], wand, trenn, spiel, s.split);
  const py = piecesFor(num(v.tiefe, 150), gy, bed[1], wand, trenn, spiel, s.split);
  const x = layoutAxis(num(v.breite, 200), gx, px, wand, trenn, spiel);
  const y = layoutAxis(num(v.tiefe, 150), gy, py, wand, trenn, spiel);
  const depth = num(v.hoehe, 40) - num(v.boden, 1.2);
  return { x, y, px, py, depth, invalid: [...x.cells, ...y.cells].some((c) => c < 2) || depth < 1 };
}

/** Erzeugt den OpenSCAD-Code. Die Teilung in Druckteile (`teile_x`, `teile_y`) kommt aus `trayLayout`. */
export function sortTrayCode(s: TraySettings, layout: TrayLayout): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const color = hex(s.color, COLORS.Grau);
  const { px, py } = layout;
  const pieces = px * py;
  const parts =
    pieces === 1
      ? `schale:Sortierschale ${color}`
      : Array.from({ length: pieces }, (_, k) => {
          const kx = (k % px) + 1, ky = Math.floor(k / px) + 1;
          return `t${kx}_${ky}:Teil ${k + 1} ${color} @t${kx}_${ky}`;
        }).join(", ");

  return `// Sortierschale – erstellt mit dem ModelForge-Werkzeug „Sortierschale“
// Maße sind die Innenmaße der Schublade; die Schale wird um „spiel“ je Seite kleiner.
${pieces > 1 ? `// Zu groß fürs Druckbett: geteilt in ${px} × ${py} Schalen, die nebeneinander in der Schublade liegen.\n` : ""}
/* [Schublade] */
// Innenbreite der Schublade in mm
breite = ${num(v.breite, 200)}; // [40:1:600]
// Innentiefe der Schublade in mm
tiefe = ${num(v.tiefe, 150)}; // [40:1:600]
// Höhe der Schale in mm
hoehe = ${num(v.hoehe, 40)}; // [8:1:150]
// Spiel zur Schubladenwand je Seite in mm
spiel = ${num(v.spiel, 0.5)}; // [0:0.1:3]

/* [Fächer] */
// Fächer nebeneinander (Breite)
faecher_x = ${num(v.faecher_x, 3)}; // [1:1:12]
// Fächer hintereinander (Tiefe)
faecher_y = ${num(v.faecher_y, 2)}; // [1:1:12]
// Eigene Aufteilung der Breite als Verhältnisse, z. B. „1 1 2“ – leer: alle gleich breit (ersetzt die Anzahl)
aufteilung_x = ${str(v.aufteilung_x ?? "")};
// Eigene Aufteilung der Tiefe als Verhältnisse, z. B. „2 1“ – leer: alle gleich tief (ersetzt die Anzahl)
aufteilung_y = ${str(v.aufteilung_y ?? "")};

/* [Wände] */
// Stärke der Außenwand in mm
wand = ${num(v.wand, 1.6)}; // [0.8:0.1:5]
// Stärke der Trennwände in mm
trennwand = ${num(v.trennwand, 1.2)}; // [0.8:0.1:5]
// Stärke des Bodens in mm
boden = ${num(v.boden, 1.2)}; // [0.6:0.1:5]
// Trennwände so viel niedriger als der Rand in mm (0 = gleich hoch)
absenkung = ${num(v.absenkung, 0)}; // [0:1:100]

/* [Rundungen] */
// Radius der äußeren Ecken in mm
eckenradius = ${num(v.eckenradius, 4)}; // [0:0.5:20]
// Rundung innen am Boden und in den Ecken in mm – Kleinteile lassen sich so leicht herausschieben
innen_radius = ${num(v.innen_radius, 6)}; // [0:0.5:30]

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, ${parts}]

/* [Hidden] */
$fn = 40;
// Teilung in Druckteile (vom Werkzeug passend zum Druckbett gewählt; passt zur Teileliste oben)
teile_x = ${px};
teile_y = ${py};

// --- Aufteilung lesen ---
function _trenner(c) = c == " " || c == ";" || c == "/" || c == "|";
function _woerter(s, i = 0, cur = "", acc = []) =
  i >= len(s) ? (cur == "" ? acc : concat(acc, [cur]))
  : _trenner(s[i]) ? _woerter(s, i + 1, "", cur == "" ? acc : concat(acc, [cur]))
  : _woerter(s, i + 1, str(cur, s[i]), acc);
function _zahl(s, i = 0, v = 0, d = 0) =
  i >= len(s) ? v
  : (s[i] == "." || s[i] == ",") ? _zahl(s, i + 1, v, d == 0 ? 1 : d)
  : let(z = ord(s[i]) - 48) (z < 0 || z > 9) ? _zahl(s, i + 1, v, d)
  : d == 0 ? _zahl(s, i + 1, v * 10 + z, 0) : _zahl(s, i + 1, v + z / pow(10, d), d + 1);
function gewichte(s, n) = let(w = [for (t = _woerter(s)) let(x = _zahl(t)) if (x > 0) x])
  len(w) > 0 ? w : [for (i = [1:max(1, round(n))]) 1];
function summe(v, n) = n <= 0 ? 0 : v[n - 1] + summe(v, n - 1);

// --- Achsen: Fächer gleichmäßig nach Anzahl auf die Druckteile verteilt, zwischen Teilen bleibt „spiel“ ---
function gruppe(i, n, p) = max([for (k = [0:p - 1]) if (floor(k * n / p) <= i) k]);
function zellen(gesamt, g, p) = let(n = len(g),
  nutz = gesamt - 2 * spiel - p * 2 * wand - (n - p) * trennwand - (p - 1) * spiel)
  [for (x = g) nutz * x / summe(g, n)];
// Anfang von Fach i (Innenkante), gemessen ab der Schubladenwand
function anfang(c, n, p, i) = let(k = gruppe(i, n, p))
  spiel + summe(c, i) + (2 * k + 1) * wand + (i - k) * trennwand + k * spiel;

gx = gewichte(aufteilung_x, faecher_x);
gy = gewichte(aufteilung_y, faecher_y);
nx = len(gx);
ny = len(gy);
px = max(1, min(teile_x, nx));
py = max(1, min(teile_y, ny));
cx = zellen(breite, gx, px);
cy = zellen(tiefe, gy, py);
tiefe_innen = hoehe - boden;
absenk = min(absenkung, tiefe_innen);
// Kleinste Innenrundung aller Fächer – die Außenecken folgen ihr, damit die Wand in den Ecken nicht dünn wird
r_innen = max(0, min([innen_radius, tiefe_innen - 0.01, for (c = concat(cx, cy)) c / 2 - 0.01]));
r_aussen = min(eckenradius, r_innen + wand);

module rundrechteck(w, d, r) {
  rr = max(0, min(r, w / 2 - 0.01, d / 2 - 0.01));
  if (rr > 0) translate([rr, rr]) offset(r = rr) square([w - 2 * rr, d - 2 * rr]);
  else square([w, d]);
}

// Hohlraum eines Fachs: Boden und senkrechte Ecken mit derselben Rundung (Hülle aus Kugeln)
module fach(x, y, w, d) {
  r = max(0, min(innen_radius, w / 2 - 0.01, d / 2 - 0.01, tiefe_innen - 0.01));
  if (r <= 0) translate([x, y, boden]) cube([w, d, tiefe_innen + 1]);
  else
    hull() {
      for (a = [x + r, x + w - r], b = [y + r, y + d - r]) translate([a, b, boden + r]) sphere(r);
      translate([x, y, boden + r]) linear_extrude(tiefe_innen - r + 1) rundrechteck(w, d, r);
    }
}

module schale(kx, ky) {
  ix0 = floor(kx * nx / px); ix1 = floor((kx + 1) * nx / px) - 1;
  iy0 = floor(ky * ny / py); iy1 = floor((ky + 1) * ny / py) - 1;
  x0 = anfang(cx, nx, px, ix0) - wand; x1 = anfang(cx, nx, px, ix1) + cx[ix1] + wand;
  y0 = anfang(cy, ny, py, iy0) - wand; y1 = anfang(cy, ny, py, iy1) + cy[iy1] + wand;
  difference() {
    translate([x0, y0, 0]) linear_extrude(hoehe) rundrechteck(x1 - x0, y1 - y0, r_aussen);
    for (i = [ix0:ix1], j = [iy0:iy1]) fach(anfang(cx, nx, px, i), anfang(cy, ny, py, j), cx[i], cy[j]);
    // Abgesenkte Trennwände: oberhalb davon ist die Schale ein durchgehender Raum
    if (absenk > 0)
      translate([x0 + wand, y0 + wand, hoehe - absenk])
        linear_extrude(absenk + 1) rundrechteck(x1 - x0 - 2 * wand, y1 - y0 - 2 * wand, r_aussen - wand);
  }
}

// Schubladenmitte im Ursprung – eine einzelne Schale liegt so mittig auf dem Druckbett
translate([-breite / 2, -tiefe / 2, 0])
  for (kx = [0:px - 1], ky = [0:py - 1])
    if (part == "all" || part == "schale" || part == str("t", kx + 1, "_", ky + 1)) schale(kx, ky);
`;
}
