// Windlicht: viereckiger Schirm zum Aufstecken auf ein Gestell – dünne, durchscheinende Wand, unten ein Steckzapfen,
// der in den Hohlraum des Gestells greift. Die Maße stammen vom Modell „Windlicht Baum“; ein Motiv gibt es hier nicht.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";

export interface WindlichtSettings {
  values: Record<string, ParamValue>;
}

/** Maße des Modells „Windlicht Baum“. */
export const DEFAULT_VALUES: Record<string, ParamValue> = {
  aussen_x: 77,
  aussen_y: 77,
  hoehe: 100,
  wand: 1.2,
  boden: 2.4,
  hohl_x: 59,
  hohl_y: 59,
  spiel: 0.2,
  zapfen_h: 12,
  zapfen_wand: 2,
  zapfen_radius: 1,
  mit_boden: false,
};

export const DEFAULT_SETTINGS: WindlichtSettings = { values: { ...DEFAULT_VALUES } };

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Abgeleitete Maße (wie im OpenSCAD-Code) für die Übersicht und die Warnungen der Seite. */
export function windlichtInfo(s: WindlichtSettings) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const n = (k: string) => num(v[k], Number(DEFAULT_VALUES[k]));
  const zapfen: [number, number] = [n("hohl_x") - 2 * n("spiel"), n("hohl_y") - 2 * n("spiel")];
  const oeffnung: [number, number] = [zapfen[0] - 2 * n("zapfen_wand"), zapfen[1] - 2 * n("zapfen_wand")];
  const innen: [number, number] = [n("aussen_x") - 2 * n("wand"), n("aussen_y") - 2 * n("wand")];
  return {
    /** Außenmaß des Steckzapfens. */
    zapfen,
    /** Lichte Öffnung im Zapfen und in der Bodenplatte (bei offenem Boden). */
    oeffnung,
    /** Innenmaß des Schirms. */
    innen,
    gesamtHoehe: n("hoehe") + n("zapfen_h"),
    offen: v.mit_boden !== true,
    /** Der Zapfen ist breiter als der Schirm – er stünde seitlich über. */
    zapfenZuGross: zapfen[0] > n("aussen_x") || zapfen[1] > n("aussen_y"),
    /** Zapfenwand so dick, dass keine Öffnung bleibt. */
    keineOeffnung: v.mit_boden !== true && (oeffnung[0] <= 0 || oeffnung[1] <= 0),
  };
}

export function windlichtCode(s: WindlichtSettings): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const n = (k: string) => num(v[k], Number(DEFAULT_VALUES[k]));
  return `// Windlicht – erstellt mit dem ModelForge-Werkzeug „Windlicht“ (viereckiger Schirm mit Steckzapfen)
// Nur für LED-Teelichter – echte Kerzen verformen den Kunststoff.
// Druck: stehend auf dem Zapfen, ohne Stützen – Weiß oder Natur lässt das Licht am besten durch.

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, schirm:Schirm #FFFFFF]

/* [Außenmaße Schirm] */
// Außenbreite (X) in mm
aussen_x = ${n("aussen_x")}; // [40:0.5:200]
// Außentiefe (Y) in mm
aussen_y = ${n("aussen_y")}; // [40:0.5:200]
// Höhe des Schirms (ohne Steckzapfen) in mm
hoehe = ${n("hoehe")}; // [30:1:240]

/* [Schirm] */
// Wandstärke (Lichtdurchlass) in mm
wand = ${n("wand")}; // [0.8:0.1:3]
// Stärke der Bodenplatte im Schirm in mm
boden = ${n("boden")}; // [1.2:0.2:5]

/* [Steckzapfen für das Gestell] */
// Hohlraum im Gestell, Länge (X) in mm
hohl_x = ${n("hohl_x")}; // [20:0.5:200]
// Hohlraum im Gestell, Breite (Y) in mm
hohl_y = ${n("hohl_y")}; // [20:0.5:200]
// Spiel pro Seite (Klebespalt) in mm
spiel = ${n("spiel")}; // [0:0.05:0.8]
// Eingreiftiefe des Zapfens in mm
zapfen_h = ${n("zapfen_h")}; // [3:1:40]
// Wandstärke des Zapfens in mm
zapfen_wand = ${n("zapfen_wand")}; // [1.2:0.2:6]
// Eckenradius des Zapfens in mm
zapfen_radius = ${n("zapfen_radius")}; // [0:0.5:10]
// Geschlossenen Boden einsetzen (sonst offen zum Gestell)
mit_boden = ${v.mit_boden === true};

/* [Hidden] */
$fa = 2; $fs = 0.4;
// Außenmaß des Zapfens und lichte Öffnung
zx = hohl_x - 2 * spiel;
zy = hohl_y - 2 * spiel;
ox = zx - 2 * zapfen_wand;
oy = zy - 2 * zapfen_wand;
offen = !mit_boden && ox > 0 && oy > 0;

module rrect(x, y, h, r) {
  rr = max(0, min(r, x / 2 - 0.01, y / 2 - 0.01));
  linear_extrude(h) offset(r = rr) square([x - 2 * rr, y - 2 * rr], center = true);
}

// Schirm: Wand mit Bodenplatte, oben offen
module kern() difference() {
  translate([-aussen_x / 2, -aussen_y / 2, 0]) cube([aussen_x, aussen_y, hoehe]);
  translate([-aussen_x / 2 + wand, -aussen_y / 2 + wand, boden]) cube([aussen_x - 2 * wand, aussen_y - 2 * wand, hoehe]);
  if (offen) translate([-ox / 2, -oy / 2, -0.01]) cube([ox, oy, boden + 0.02]);
}

// Steckzapfen unter dem Schirm
module zapfen() difference() {
  translate([0, 0, -zapfen_h]) rrect(zx, zy, zapfen_h + 0.01, zapfen_radius);
  if (offen) translate([0, 0, -zapfen_h - 0.01]) rrect(ox, oy, zapfen_h + 0.03, zapfen_radius / 2);
}

module schirm() translate([0, 0, zapfen_h]) {
  kern();
  zapfen();
}

if (part == "all" || part == "schirm") color("white") schirm();
`;
}
