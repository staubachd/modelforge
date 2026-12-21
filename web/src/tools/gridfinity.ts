// Gridfinity: Behälter und Grundplatten nach dem offenen Gridfinity-Standard (Zack Freedman).
// Maße wie in gridfinity-rebuilt-openscad: Raster 42 mm, Behälter 42·n − 0,5 mm, Höheneinheit 7 mm,
// Fußprofil 0,8/1,8/2,15 mm, Stapelrand 0,7/1,8/1,9 mm, Magnete 6,5 × 2,4 mm im Abstand 8 mm vom Zellrand.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";

export type GridMode = "behaelter" | "grundplatte";

export interface GridSettings {
  mode: GridMode;
  /** Werte der aktuellen Art. */
  values: Record<string, ParamValue>;
  /** Werte der jeweils anderen Art, damit ein Wechsel nichts verliert. */
  stash: Partial<Record<GridMode, Record<string, ParamValue>>>;
  color: string;
  /** Grundplatte größer als das Druckbett? Dann in mehrere Stücke teilen. */
  split: boolean;
}

export const GRID = 42;
export const HEIGHT_UNIT = 7;

export const DEFAULTS: Record<GridMode, Record<string, ParamValue>> = {
  behaelter: {
    einheiten_x: 2,
    einheiten_y: 1,
    hoehe_einheiten: 3,
    faecher_x: 2,
    faecher_y: 1,
    wand: 1.2,
    trennwand: 1.2,
    innen_radius: 2.8,
    griffmulde: 0,
    stapelrand: true,
    etikett: false,
    etikett_tiefe: 12,
    magnete: false,
    schrauben: false,
  },
  grundplatte: {
    einheiten_x: 4,
    einheiten_y: 3,
    schublade_breite: 0,
    schublade_tiefe: 0,
    spiel: 0.5,
    magnete: false,
  },
};

export const COLORS: Record<string, string> = {
  Grau: "#8E9196",
  Schwarz: "#1F1F1F",
  Weiß: "#F2F2F2",
  Blau: "#2563EB",
  Grün: "#16A34A",
  Orange: "#F97316",
};

export const DEFAULT_SETTINGS: GridSettings = {
  mode: "behaelter",
  values: { ...DEFAULTS.behaelter },
  stash: {},
  color: COLORS.Grau,
  split: true,
};

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);
const val = (s: GridSettings) => ({ ...DEFAULTS[s.mode], ...s.values });

// --- Grundplatte: Zellen, Rand und Teilung ---

export interface PlateAxis {
  units: number;
  /** Auffüllrand links/vorn und rechts/hinten. */
  pad: [number, number];
  /** Außenmaße der Stücke entlang der Achse. */
  pieces: number[];
}

function plateAxis(units: number, drawer: number, spiel: number, bed: number, split: boolean): PlateAxis {
  // Mit Schubladenmaß: so viele Zellen wie hineinpassen, der Rest wird gleichmäßig als Rand aufgefüllt.
  const n = drawer > 0 ? Math.max(1, Math.floor((drawer - 2 * spiel) / GRID)) : Math.max(1, Math.round(units));
  const rest = drawer > 0 ? Math.max(0, drawer - 2 * spiel - n * GRID) : 0;
  const pad: [number, number] = [rest / 2, rest / 2];
  const piecesFor = (p: number) =>
    Array.from({ length: p }, (_, k) => {
      const i0 = Math.floor((k * n) / p), i1 = Math.floor(((k + 1) * n) / p) - 1;
      return (i1 - i0 + 1) * GRID + (k === 0 ? pad[0] : 0) + (k === p - 1 ? pad[1] : 0);
    });
  let p = 1;
  if (split) while (p < n && Math.max(...piecesFor(p)) > bed - 2) p++;
  return { units: n, pad, pieces: piecesFor(p) };
}

export interface GridLayout {
  /** Grundplatte: Zellen und Teilung je Achse. Behälter: nur `units` belegt, `pieces` = Außenmaß. */
  x: PlateAxis;
  y: PlateAxis;
  /** Behälter: Gesamthöhe ohne Stapelrand; Grundplatte: Plattenstärke. */
  height: number;
  /** Behälter: Innenmaße eines Fachs (B × T) und nutzbare Tiefe. */
  cell?: { w: number; d: number; depth: number };
  /** Mindestens ein Teil ist größer als das Druckbett. */
  tooBig: boolean;
}

export function gridLayout(s: GridSettings, bed: [number, number, number]): GridLayout {
  const v = val(s);
  if (s.mode === "grundplatte") {
    const spiel = num(v.spiel, 0.5);
    const x = plateAxis(num(v.einheiten_x, 4), num(v.schublade_breite, 0), spiel, bed[0], s.split);
    const y = plateAxis(num(v.einheiten_y, 3), num(v.schublade_tiefe, 0), spiel, bed[1], s.split);
    return {
      x,
      y,
      height: v.magnete ? 8 : 5,
      tooBig: Math.max(...x.pieces) > bed[0] || Math.max(...y.pieces) > bed[1],
    };
  }
  const gx = Math.max(1, Math.round(num(v.einheiten_x, 2))), gy = Math.max(1, Math.round(num(v.einheiten_y, 1)));
  const W = gx * GRID - 0.5, D = gy * GRID - 0.5;
  const wand = num(v.wand, 1.2), trenn = num(v.trennwand, 1.2);
  const fx = Math.max(1, Math.round(num(v.faecher_x, 1))), fy = Math.max(1, Math.round(num(v.faecher_y, 1)));
  const H = Math.max(1, Math.round(num(v.hoehe_einheiten, 3))) * HEIGHT_UNIT;
  const axis = (units: number, size: number): PlateAxis => ({ units, pad: [0, 0], pieces: [size] });
  return {
    x: axis(gx, W),
    y: axis(gy, D),
    height: H,
    cell: { w: (W - 2 * wand - (fx - 1) * trenn) / fx, d: (D - 2 * wand - (fy - 1) * trenn) / fy, depth: H - HEIGHT_UNIT },
    tooBig: W > bed[0] || D > bed[1],
  };
}

// --- OpenSCAD ---

/** Gemeinsame Helfer: abgerundetes Rechteck um den Ursprung und Schichten-Hülle aus solchen Rechtecken. */
const HELPERS = `module rundrechteck(w, d, r) {
  rr = max(0.01, min(r, w / 2 - 0.01, d / 2 - 0.01));
  offset(r = rr) square([w - 2 * rr, d - 2 * rr], center = true);
}

// Umriss eines abgerundeten Rechtecks als Punktliste (gegen den Uhrzeigersinn, n Abschnitte je Ecke)
function rundrechteck_punkte(w, d, r, n) =
  let(rr = max(0.01, min(r, w / 2 - 0.01, d / 2 - 0.01)), cx = w / 2 - rr, cy = d / 2 - rr)
  [for (q = [0:3]) let(sx = (q == 0 || q == 3) ? 1 : -1, sy = q < 2 ? 1 : -1)
     for (k = [0:n]) let(a = 90 * (q + k / n)) [sx * cx + rr * cos(a), sy * cy + rr * sin(a)]];

// Körper aus Profil-Schichten: jedes [z, Einzug] wird ein abgerundetes Rechteck (Größe w/d und Radius r minus Einzug),
// die Ringe werden direkt zu einem Polyeder verbunden (robuster als hull() bei deckungsgleichen Schichten).
module profil(w, d, r, schichten) {
  n = max(4, ceil($fn / 4));
  m = 4 * (n + 1);
  L = len(schichten);
  punkte = [for (s = schichten) each [for (p = rundrechteck_punkte(w - 2 * s[1], d - 2 * s[1], r - s[1], n)) [p[0], p[1], s[0]]]];
  flaechen = concat(
    [[for (k = [0:m - 1]) k]],
    [[for (k = [m - 1:-1:0]) (L - 1) * m + k]],
    [for (i = [0:L - 2], k = [0:m - 1]) let(a = i * m + k, b = i * m + (k + 1) % m) [a, a + m, b + m, b]]);
  polyhedron(punkte, flaechen);
}`;

export function gridCode(s: GridSettings, layout: GridLayout): string {
  const v = val(s);
  const color = hex(s.color, COLORS.Grau);
  return s.mode === "grundplatte" ? plateCode(v, layout, color) : binCode(v, color);
}

function binCode(v: Record<string, ParamValue>, color: string): string {
  return `// Gridfinity-Behälter – erstellt mit dem ModelForge-Werkzeug „Gridfinity“
// Maße nach dem Gridfinity-Standard: Raster 42 mm, Höheneinheit 7 mm (Höhe ohne Stapelrand).

/* [Größe] */
// Breite in Rastereinheiten (je 42 mm)
einheiten_x = ${num(v.einheiten_x, 2)}; // [1:1:8]
// Tiefe in Rastereinheiten (je 42 mm)
einheiten_y = ${num(v.einheiten_y, 1)}; // [1:1:8]
// Höhe in Einheiten zu 7 mm (ohne Stapelrand)
hoehe_einheiten = ${num(v.hoehe_einheiten, 3)}; // [2:1:20]

/* [Fächer] */
// Fächer nebeneinander
faecher_x = ${num(v.faecher_x, 1)}; // [1:1:10]
// Fächer hintereinander
faecher_y = ${num(v.faecher_y, 1)}; // [1:1:10]
// Stärke der Außenwand in mm
wand = ${num(v.wand, 1.2)}; // [0.95:0.05:3]
// Stärke der Trennwände in mm
trennwand = ${num(v.trennwand, 1.2)}; // [0.8:0.1:3]
// Rundung innen am Boden und in den Ecken in mm
innen_radius = ${num(v.innen_radius, 2.8)}; // [0:0.2:10]
// Griffmulde an der Vorderkante jedes Fachs – Radius in mm (0 = keine)
griffmulde = ${num(v.griffmulde, 0)}; // [0:1:30]

/* [Ausstattung] */
// Stapelrand oben – Behälter lassen sich aufeinanderstellen
stapelrand = ${v.stapelrand !== false};
// Schräge Beschriftungsleiste hinten in jedem Fach
etikett = ${v.etikett === true};
// Tiefe der Beschriftungsleiste in mm
etikett_tiefe = ${num(v.etikett_tiefe, 12)}; // [6:1:20]
// Aussparungen für Magnete 6 × 2 mm unten in jeder Zelle
magnete = ${v.magnete === true};
// Löcher für M3-Schrauben unten in jeder Zelle
schrauben = ${v.schrauben === true};

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, behaelter:Behälter ${color}]

/* [Hidden] */
$fn = 40;
raster = 42;
B = einheiten_x * raster - 0.5;
T = einheiten_y * raster - 0.5;
H = max(2, round(hoehe_einheiten)) * 7;
r_aussen = 3.75;
boden_z = 7; // Oberkante Sockel = Boden der Fächer
tiefe_innen = H - boden_z;
// Stapelrand: Profil 0,7/1,8/1,9 mm, oben auf 0,6 mm abgeflacht; darunter eine 45°-Stütze bis zur Wand
lippe = 2.6;
stuetze_z = H - 1.2 - (lippe - wand);
// Ein aufgesetzter Behälter sinkt 0,35 mm in den Stapelrand – Trennwände und Leisten enden darum etwas tiefer
frei_oben = stapelrand ? 0.6 : 0;

${HELPERS}

// Fuß einer Rasterzelle: 0,8 mm 45°, 1,8 mm senkrecht, 2,15 mm 45° – oben 41,5 mm mit Radius 3,75
module fuss() {
  profil(41.5, 41.5, r_aussen, [[0, 2.95], [0.8, 2.15], [2.6, 2.15], [4.76, 0]]);
}

module zellen() {
  for (i = [0:einheiten_x - 1], j = [0:einheiten_y - 1])
    translate([(i - (einheiten_x - 1) / 2) * raster, (j - (einheiten_y - 1) / 2) * raster, 0]) children();
}

// Hohlraum eines Fachs: Boden und senkrechte Ecken gerundet, vorn optional eine große Griffmulde
module fach(x, y, w, d) {
  r = max(0.01, min(innen_radius, w / 2 - 0.01, d / 2 - 0.01, tiefe_innen - 0.01));
  // Griffmulde: Viertelkreis quer über die Fachbreite an der Vorderwand
  rg = griffmulde > 0 ? max(r, min(griffmulde, d - r - 0.01, tiefe_innen - 0.01)) : r;
  oben = H + 10;
  hull() {
    for (a = [x + r, x + w - r]) {
      translate([a, y + d - r, boden_z + r]) sphere(r);
      if (griffmulde <= 0) translate([a, y + r, boden_z + r]) sphere(r);
    }
    if (griffmulde > 0) translate([x + r, y + rg, boden_z + rg]) rotate([0, 90, 0]) cylinder(r = rg, h = w - 2 * r);
    translate([x + w / 2, y + d / 2, boden_z + rg]) linear_extrude(oben - boden_z - rg) rundrechteck(w, d, r);
  }
}

// Beschriftungsleiste an der Rückwand: oben waagerecht, unten 45° – druckt ohne Stützen
module etikett_leiste(x, y_wand, w) {
  t = min(etikett_tiefe, tiefe_innen - 1.4 - frei_oben);
  z = H - frei_oben;
  if (t > 1)
    translate([x, y_wand, 0]) rotate([90, 0, 90]) linear_extrude(w)
      polygon([[0, z], [-t, z], [-t, z - 1.2], [0, z - 1.2 - t]]);
}

module koerper() {
  zellen() fuss();
  translate([0, 0, 4.75]) linear_extrude(H - 4.75) rundrechteck(B, T, r_aussen);
}

module behaelter() {
  fw = (B - 2 * wand - (faecher_x - 1) * trennwand) / faecher_x;
  fd = (T - 2 * wand - (faecher_y - 1) * trennwand) / faecher_y;
  x0 = -B / 2 + wand;
  y0 = -T / 2 + wand;
  difference() {
    union() {
      difference() {
        koerper();
        if (tiefe_innen > 0)
          for (i = [0:faecher_x - 1], j = [0:faecher_y - 1])
            fach(x0 + i * (fw + trennwand), y0 + j * (fd + trennwand), fw, fd);
        if (tiefe_innen > 0 && frei_oben > 0)
          translate([0, 0, H - frei_oben]) linear_extrude(frei_oben + 1) rundrechteck(B - 2 * wand, T - 2 * wand, r_aussen - wand);
      }
      if (etikett && tiefe_innen > 0)
        for (i = [0:faecher_x - 1], j = [0:faecher_y - 1])
          etikett_leiste(x0 + i * (fw + trennwand), y0 + j * (fd + trennwand) + fd, fw);
      if (stapelrand)
        difference() {
          translate([0, 0, stuetze_z]) linear_extrude(H + 3.8 - stuetze_z) rundrechteck(B, T, r_aussen);
          profil(B, T, r_aussen, [[stuetze_z - 0.01, wand], [H - 1.2, lippe], [H, lippe], [H + 0.7, 1.9],
                                  [H + 2.5, 1.9], [H + 3.8, 0.6], [H + 5, 0.6]]);
        }
    }
    // Magnete (6,5 × 2,4 mm) und M3-Schrauben, Mitte 8 mm vom Zellrand
    zellen() for (a = [-13, 13], b = [-13, 13]) translate([a, b, -0.01]) {
      if (magnete) cylinder(d = 6.5, h = 2.4 + 0.01);
      if (schrauben) cylinder(d = 3, h = 6);
    }
  }
}

if (part == "all" || part == "behaelter") behaelter();
`;
}

function plateCode(v: Record<string, ParamValue>, layout: GridLayout, color: string): string {
  const px = layout.x.pieces.length, py = layout.y.pieces.length;
  const pieces = px * py;
  const parts =
    pieces === 1
      ? `platte:Grundplatte ${color}`
      : Array.from({ length: pieces }, (_, k) => {
          const kx = (k % px) + 1, ky = Math.floor(k / px) + 1;
          return `t${kx}_${ky}:Stück ${k + 1} ${color} @t${kx}_${ky}`;
        }).join(", ");

  return `// Gridfinity-Grundplatte – erstellt mit dem ModelForge-Werkzeug „Gridfinity“
// Raster 42 mm. Mit Schubladenmaß werden so viele Zellen gesetzt wie hineinpassen, der Rest wird als Rand aufgefüllt.
${pieces > 1 ? `// Zu groß fürs Druckbett: geteilt in ${px} × ${py} Stücke, die in der Schublade aneinandergelegt werden.\n` : ""}
/* [Größe] */
// Zellen in der Breite (wird ignoriert, wenn eine Schubladenbreite angegeben ist)
einheiten_x = ${num(v.einheiten_x, 4)}; // [1:1:30]
// Zellen in der Tiefe (wird ignoriert, wenn eine Schubladentiefe angegeben ist)
einheiten_y = ${num(v.einheiten_y, 3)}; // [1:1:30]

/* [Schublade] */
// Innenbreite der Schublade in mm – füllt mit Rand auf (0 = genau die Zellen)
schublade_breite = ${num(v.schublade_breite, 0)}; // [0:1:1000]
// Innentiefe der Schublade in mm – füllt mit Rand auf (0 = genau die Zellen)
schublade_tiefe = ${num(v.schublade_tiefe, 0)}; // [0:1:1000]
// Spiel zur Schubladenwand je Seite in mm
spiel = ${num(v.spiel, 0.5)}; // [0:0.1:3]

/* [Ausstattung] */
// Mit Boden und Aussparungen für Magnete 6 × 2 mm (Platte wird 8 statt 5 mm hoch)
magnete = ${v.magnete === true};

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, ${parts}]

/* [Hidden] */
$fn = 40;
raster = 42;
// Teilung in Druckstücke (vom Werkzeug passend zum Druckbett gewählt; passt zur Teileliste oben)
teile_x = ${px};
teile_y = ${py};

nx = schublade_breite > 0 ? max(1, floor((schublade_breite - 2 * spiel) / raster)) : max(1, round(einheiten_x));
ny = schublade_tiefe > 0 ? max(1, floor((schublade_tiefe - 2 * spiel) / raster)) : max(1, round(einheiten_y));
rand_x = schublade_breite > 0 ? max(0, schublade_breite - 2 * spiel - nx * raster) / 2 : 0;
rand_y = schublade_tiefe > 0 ? max(0, schublade_tiefe - 2 * spiel - ny * raster) / 2 : 0;
boden = magnete ? 3 : 0;
hoehe = boden + 5;

${HELPERS}

// Aufnahme einer Zelle (Gegenstück zum Fuß): von oben 2,15 mm 45°, 1,8 mm senkrecht, 0,7 mm 45°, 0,35 mm senkrecht
module aufnahme() {
  unten = boden > 0 ? boden : -1;
  profil(raster, raster, 4, [[unten, 2.85], [boden + 0.35, 2.85], [boden + 1.05, 2.15], [boden + 2.85, 2.15],
                             [hoehe, 0], [hoehe + 1, 0]]);
  if (magnete) for (a = [-13, 13], b = [-13, 13]) translate([a, b, boden - 2.4]) cylinder(d = 6.5, h = 2.5);
}

// Stück (kx, ky): Zellen gleichmäßig nach Anzahl verteilt, Randstücke tragen den Auffüllrand
module stueck(kx, ky) {
  ix0 = floor(kx * nx / teile_x); ix1 = floor((kx + 1) * nx / teile_x) - 1;
  iy0 = floor(ky * ny / teile_y); iy1 = floor((ky + 1) * ny / teile_y) - 1;
  x0 = ix0 * raster - (kx == 0 ? rand_x : 0); x1 = (ix1 + 1) * raster + (kx == teile_x - 1 ? rand_x : 0);
  y0 = iy0 * raster - (ky == 0 ? rand_y : 0); y1 = (iy1 + 1) * raster + (ky == teile_y - 1 ? rand_y : 0);
  difference() {
    translate([(x0 + x1) / 2, (y0 + y1) / 2, 0]) linear_extrude(hoehe) rundrechteck(x1 - x0, y1 - y0, 4);
    for (i = [ix0:ix1], j = [iy0:iy1]) translate([(i + 0.5) * raster, (j + 0.5) * raster, 0]) aufnahme();
  }
}

// Mitte der Platte im Ursprung – eine einzelne Platte liegt so mittig auf dem Druckbett
translate([-nx * raster / 2, -ny * raster / 2, 0])
  for (kx = [0:teile_x - 1], ky = [0:teile_y - 1])
    if (part == "all" || part == "platte" || part == str("t", kx + 1, "_", ky + 1)) stueck(kx, ky);
`;
}
