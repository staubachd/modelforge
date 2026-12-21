// Karten- und Spieleinsatz: Schale mit Fächern für liegende Kartenstapel (mit Griffmulden) und optional einer Reihe
// Marker-Fächer mit runder Sohle, dazu auf Wunsch ein Stülpdeckel. Die Fächer richten sich nach Kartengröße und Kartenzahl.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";
import { t } from "../i18n";

export interface InsertSettings {
  values: Record<string, ParamValue>;
  color: string;
}

/** Gängige Kartengrößen in mm (Breite × Höhe, ohne Hülle). */
export const CARD_SIZES: { key: string; label: string; b: number; h: number }[] = [
  { key: "standard", label: t("Standard"), b: 63.5, h: 88 },
  { key: "euro", label: t("Euro"), b: 59, h: 92 },
  { key: "us", label: t("US-Brettspiel"), b: 56, h: 87 },
  { key: "mini-euro", label: t("Mini Euro"), b: 44, h: 68 },
  { key: "mini-us", label: t("Mini US"), b: 41, h: 63 },
  { key: "quadrat", label: t("Quadrat"), b: 70, h: 70 },
  { key: "tarot", label: t("Tarot"), b: 70, h: 120 },
];

/** Zugabe für Kartenhüllen (Breite, Höhe) und Luft über dem Stapel – so auch im OpenSCAD-Code. */
export const SLEEVE = { b: 2.5, h: 3 };
const LUFT = 2;

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  karte_breite: 63.5,
  karte_hoehe: 88,
  huellen: false,
  spiel: 1,
  karten_anzahl: 60,
  karten_dicke: 0.3,
  stapel_x: 2,
  stapel_y: 1,
  griff: "vorne",
  griff_breite: 24,
  griff_tiefe: 12,
  token_faecher: 0,
  token_tiefe: 40,
  token_radius: 8,
  wand: 1.6,
  trennwand: 1.2,
  boden: 1.2,
  eckenradius: 3,
  deckel: false,
  deckel_hoehe: 12,
  deckel_spiel: 0.3,
};

export const COLORS: Record<string, string> = {
  Schwarz: "#1F1F1F",
  Grau: "#8E9196",
  Weiß: "#F2F2F2",
  Rot: "#C62828",
  Blau: "#2563EB",
  Grün: "#16A34A",
};

export const DEFAULT_SETTINGS: InsertSettings = { values: { ...DEFAULT_VALUES }, color: COLORS.Schwarz };

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

/** Maße wie im OpenSCAD-Code – für die Übersicht und die Warnungen der Seite. */
export function insertLayout(s: InsertSettings) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const n = (k: string) => num(v[k], Number(DEFAULT_VALUES[k]));
  const sleeves = v.huellen === true;
  const fach: [number, number] = [n("karte_breite") + (sleeves ? SLEEVE.b : 0) + 2 * n("spiel"), n("karte_hoehe") + (sleeves ? SLEEVE.h : 0) + 2 * n("spiel")];
  const stapel = n("karten_anzahl") * n("karten_dicke");
  const tiefe = stapel + LUFT;
  const nx = Math.max(1, Math.round(n("stapel_x"))), ny = Math.max(1, Math.round(n("stapel_y")));
  const nt = Math.max(0, Math.round(n("token_faecher")));
  const breite = 2 * n("wand") + nx * fach[0] + (nx - 1) * n("trennwand");
  const laenge = 2 * n("wand") + ny * fach[1] + (ny - 1) * n("trennwand") + (nt > 0 ? n("trennwand") + n("token_tiefe") : 0);
  const hoehe = n("boden") + tiefe;
  const deckel = v.deckel === true;
  const zugabe = deckel ? 2 * (n("deckel_spiel") + n("wand")) : 0;
  return {
    /** Innenmaß eines Kartenfachs (Breite × Länge). */
    fach,
    /** Höhe des Kartenstapels und lichte Tiefe des Fachs. */
    stapel,
    tiefe,
    nx,
    ny,
    nt,
    /** Innenbreite eines Marker-Fachs. */
    tokenBreite: nt > 0 ? (breite - 2 * n("wand") - (nt - 1) * n("trennwand")) / nt : 0,
    /** Außenmaß des Einsatzes. */
    aussen: [breite, laenge, hoehe] as [number, number, number],
    deckel,
    /** Außenmaß mit aufgesetztem Deckel. */
    mitDeckel: [breite + zugabe, laenge + zugabe, hoehe + (deckel ? n("deckel_spiel") + n("boden") : 0)] as [number, number, number],
  };
}

export function cardInsertCode(s: InsertSettings): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const n = (k: string) => num(v[k], Number(DEFAULT_VALUES[k]));
  const color = hex(s.color, COLORS.Schwarz);
  const deckel = v.deckel === true;
  const tokens = Math.round(n("token_faecher")) > 0;
  const griff = ["keine", "vorne", "beide"].includes(String(v.griff)) ? String(v.griff) : "vorne";
  const parts = deckel ? `einsatz:Einsatz ${color} @einsatz, deckel:Deckel ${color} @deckel` : `einsatz:Einsatz ${color}`;

  return `// Karten- und Spieleinsatz – erstellt mit dem ModelForge-Werkzeug „Spieleinsatz“
// Die Karten liegen flach in den Fächern. Druck: wie gezeigt, ohne Stützen${deckel ? " (der Deckel liegt mit der Oberseite auf dem Bett)" : ""}.

/* [Karten] */
// Breite der Karte in mm (ohne Hülle)
karte_breite = ${n("karte_breite")}; // [30:0.5:130]
// Höhe der Karte in mm (ohne Hülle)
karte_hoehe = ${n("karte_hoehe")}; // [30:0.5:180]
// Karten stecken in Hüllen (+${SLEEVE.b} mm Breite, +${SLEEVE.h} mm Höhe – bei dicken Hüllen nachmessen)
huellen = ${v.huellen === true};
// Luft um die Karten je Seite in mm
spiel = ${n("spiel")}; // [0.3:0.1:4]
// Karten je Stapel
karten_anzahl = ${n("karten_anzahl")}; // [5:1:400]
// Dicke einer Karte in mm (ohne Hülle etwa 0,3 – mit Hülle etwa 0,5 bis 0,65; am besten einen Stapel messen)
karten_dicke = ${n("karten_dicke")}; // [0.2:0.01:1]

/* [Stapel] */
// Stapel nebeneinander
stapel_x = ${n("stapel_x")}; // [1:1:6]
// Stapel hintereinander
stapel_y = ${n("stapel_y")}; // [1:1:4]
// Griffmulden zum Herausnehmen der Karten
griff = ${str(griff)}; // [keine:Keine, vorne:Vorne, beide:Vorne und hinten]
// Breite der Griffmulde in mm
griff_breite = ${n("griff_breite")}; // [10:1:60]
// So weit reicht die Griffmulde in den Boden in mm (0 = nur der Ausschnitt in der Wand)
griff_tiefe = ${n("griff_tiefe")}; // [0:1:40]

/* [Marker-Fächer] */
// Fächer für Marker, Würfel oder Münzen hinter den Karten (0 = ohne)
token_faecher = ${n("token_faecher")}; // [0:1:8]${
    tokens
      ? `
// Tiefe der Marker-Fächer (vorne nach hinten) in mm
token_tiefe = ${n("token_tiefe")}; // [15:1:150]
// Rundung am Boden der Marker-Fächer in mm – Kleinteile lassen sich so leicht herausschieben
token_radius = ${n("token_radius")}; // [0:0.5:30]`
      : ""
  }

/* [Wände] */
// Stärke der Außenwand in mm
wand = ${n("wand")}; // [0.8:0.1:4]
// Stärke der Trennwände in mm
trennwand = ${n("trennwand")}; // [0.8:0.1:4]
// Stärke des Bodens in mm
boden = ${n("boden")}; // [0.6:0.1:4]
// Radius der äußeren Ecken in mm (höchstens die doppelte Wandstärke)
eckenradius = ${n("eckenradius")}; // [0:0.5:8]

/* [Deckel] */
// Stülpdeckel mitdrucken
deckel = ${deckel};${
    deckel
      ? `
// Höhe des Deckelrands in mm
deckel_hoehe = ${n("deckel_hoehe")}; // [4:1:60]
// Spiel zwischen Deckel und Einsatz je Seite in mm
deckel_spiel = ${n("deckel_spiel")}; // [0.1:0.05:1]`
      : ""
  }

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, ${parts}]

/* [Hidden] */
$fn = 40;
${tokens ? "" : `token_tiefe = ${DEFAULT_VALUES.token_tiefe};\ntoken_radius = ${DEFAULT_VALUES.token_radius};\n`}${deckel ? "" : `deckel_hoehe = ${DEFAULT_VALUES.deckel_hoehe};\ndeckel_spiel = ${DEFAULT_VALUES.deckel_spiel};\n`}// Luft über dem Stapel in mm
luft = ${LUFT};
nx = max(1, round(stapel_x));
ny = max(1, round(stapel_y));
nt = max(0, round(token_faecher));
// Innenmaß eines Kartenfachs
fb = karte_breite + (huellen ? ${SLEEVE.b} : 0) + 2 * spiel;
fl = karte_hoehe + (huellen ? ${SLEEVE.h} : 0) + 2 * spiel;
ft = karten_anzahl * karten_dicke + luft;
breite = 2 * wand + nx * fb + (nx - 1) * trennwand;
karten_l = ny * fl + (ny - 1) * trennwand;
laenge = 2 * wand + karten_l + (nt > 0 ? trennwand + token_tiefe : 0);
hoehe = boden + ft;
r_aussen = min(eckenradius, 2 * wand);
gb = max(4, min(griff_breite, fb - 6));
gr = min(gb / 2, 6);
// Marker-Fächer
tb = nt > 0 ? (breite - 2 * wand - (nt - 1) * trennwand) / nt : 0;
ty = wand + karten_l + trennwand;
// Zusammengebaut nur bei part = "all" (Desktop-OpenSCAD: Deckel liegt daneben); einzeln liegt jedes Teil mittig.
montage = part == "all";

function fach_x(i) = wand + i * (fb + trennwand);
function fach_y(j) = wand + j * (fl + trennwand);

module rundrechteck(w, d, r) {
  rr = max(0, min(r, w / 2 - 0.01, d / 2 - 0.01));
  if (rr > 0) translate([rr, rr]) offset(r = rr) square([w - 2 * rr, d - 2 * rr]);
  else square([w, d]);
}

// Ausschnitt in einer Wand quer zur Y-Richtung: U-Form vom Boden bis über die Oberkante, von y0 bis y1
module wand_ausschnitt(xm, y0, y1) {
  translate([xm, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0)
    hull() {
      for (sx = [-1, 1]) translate([sx * (gb / 2 - gr), boden + gr]) circle(gr);
      translate([-gb / 2, hoehe]) square([gb, 1]);
    }
}

// Griffmulde im Boden: von der Außenkante y_aussen um „griff_tiefe“ nach innen (richtung = 1: nach +Y, −1: nach −Y)
module boden_mulde(xm, y_aussen, richtung) {
  translate([xm, y_aussen, -1]) scale([1, richtung, 1]) linear_extrude(boden + 1.01)
    hull() {
      translate([-gb / 2, -1]) square([gb, 0.01]);
      for (sx = [-1, 1]) translate([sx * (gb / 2 - gr), wand + griff_tiefe - gr]) circle(gr);
    }
}

// Marker-Fach: Boden und senkrechte Ecken mit derselben Rundung (Hülle aus Kugeln)
module token_fach(x, y, w, d) {
  r = max(0, min(token_radius, w / 2 - 0.01, d / 2 - 0.01, ft - 0.01));
  if (r <= 0) translate([x, y, boden]) cube([w, d, ft + 1]);
  else
    hull() {
      for (a = [x + r, x + w - r], b = [y + r, y + d - r]) translate([a, b, boden + r]) sphere(r);
      translate([x, y, boden + r]) linear_extrude(ft - r + 1) rundrechteck(w, d, r);
    }
}

module einsatz() difference() {
  linear_extrude(hoehe) rundrechteck(breite, laenge, r_aussen);
  // Kartenfächer
  for (i = [0:nx - 1], j = [0:ny - 1]) translate([fach_x(i), fach_y(j), boden]) cube([fb, fl, ft + 1]);
  for (k = [0:1:nt - 1]) token_fach(wand + k * (tb + trennwand), ty, tb, token_tiefe);
  if (griff != "keine") for (i = [0:nx - 1]) {
    xm = fach_x(i) + fb / 2;
    // vorne: Außenwand
    wand_ausschnitt(xm, -1, wand + 0.01);
    if (griff_tiefe > 0) boden_mulde(xm, 0, 1);
    // zwischen den Reihen: Ausschnitt in der Trennwand, so sind auch die hinteren Stapel greifbar
    for (j = [1:1:ny - 1]) wand_ausschnitt(xm, fach_y(j) - trennwand - 0.01, fach_y(j) + 0.01);
    // hinten: Außenwand (nur ohne Marker-Fächer, sonst liegt dort deren Trennwand)
    if (griff == "beide" && nt == 0) {
      wand_ausschnitt(xm, laenge - wand - 0.01, laenge + 1);
      if (griff_tiefe > 0) boden_mulde(xm, laenge, -1);
    }
  }
}

// Stülpdeckel, mit der Oberseite nach unten (so wird er gedruckt)
module deckel_teil() {
  z = deckel_spiel + wand;
  difference() {
    linear_extrude(boden + deckel_hoehe) translate([-z, -z]) rundrechteck(breite + 2 * z, laenge + 2 * z, r_aussen + z);
    translate([0, 0, boden]) linear_extrude(deckel_hoehe + 1)
      translate([-deckel_spiel, -deckel_spiel]) rundrechteck(breite + 2 * deckel_spiel, laenge + 2 * deckel_spiel, r_aussen + deckel_spiel);
  }
}

translate([-breite / 2, -laenge / 2, 0]) {
  if (part == "all" || part == "einsatz") einsatz();
  if (deckel && (part == "all" || part == "deckel")) translate([montage ? breite + 2 * wand + 12 : 0, 0, 0]) deckel_teil();
}
`;
}
