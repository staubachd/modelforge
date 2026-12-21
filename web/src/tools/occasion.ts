// Anlass-Motive: Anhänger, Aufsteller, Tortenstecker und Ausstechformen aus einfarbigen Emoji (Noto Emoji).
// Basis = gefüllte Silhouette des Motivs mit Rand, darauf die Motivlinien – erhaben in zweiter Farbe oder vertieft.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";
import { TEXT_FONTS } from "../openscad/bundledFonts";
import { cleanMotif, MOTIF_FONT, OCCASIONS } from "./motifs";
import { t } from "../i18n";

export type Product = "anhaenger" | "aufsteller" | "stecker" | "ausstecher";

export const PRODUCTS: Record<Product, { label: string; hint: string }> = {
  anhaenger: { label: t("Anhänger"), hint: t("Christbaum-, Geschenk- oder Schlüsselanhänger – mit Öse oder Magnet") },
  aufsteller: { label: t("Aufsteller"), hint: t("Steht von selbst auf der gerade abgeschnittenen Unterkante") },
  stecker: { label: t("Stecker"), hint: t("Torten- oder Blumenstecker mit spitzem Stab") },
  ausstecher: { label: t("Ausstecher"), hint: t("Plätzchen-Ausstechform, auf Wunsch mit Prägestempel") },
};

export interface OccasionSettings {
  product: Product;
  values: Record<string, ParamValue>;
  colors: { base: string; motif: string };
}

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  motiv: "🐰",
  groesse: 60,
  linien: "erhaben",
  text_inhalt: "",
  schrift: "Fredoka",
  text_hoehe: 12,
  text_abstand: 3,
  rand: 3,
  dicke: 3,
  relief: 1,
  befestigung: "oese",
  oese_d: 4,
  oese_x: 0,
  magnet_d: 10,
  magnet_h: 2,
  fuss_hoehe: 4,
  stab_laenge: 60,
  stab_breite: 5,
  staebe: 1,
  hoehe: 12,
  wand: 1,
  kragen: 3,
  stempel: true,
};

/** Was beim Wechsel des Produkts angepasst wird (Größe und Stärke passen je Produkt anders). */
export const PRODUCT_VALUES: Record<Product, Record<string, ParamValue>> = {
  anhaenger: { groesse: 60, dicke: 3 },
  aufsteller: { groesse: 80, dicke: 8 },
  stecker: { groesse: 50, dicke: 3 },
  ausstecher: { groesse: 70 },
};

export const DEFAULT_SETTINGS: OccasionSettings = {
  product: "anhaenger",
  values: { ...DEFAULT_VALUES },
  colors: { ...OCCASIONS.ostern.colors },
};

const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : String(fallback);
};
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

function fontOptions(current: string, extra: string[]) {
  const all = [...new Set([...TEXT_FONTS.map((f) => f.family), ...extra, current])].filter((f) => f && !/[,:\]]/.test(f));
  return all.join(", ");
}

/** Teile der Datei: Ausstecher (+ Stempel als eigenes Druckobjekt), sonst Basis (+ erhabene Motivlinien). */
function partList(s: OccasionSettings) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const cb = hex(s.colors.base, "#F4A6C6"), cm = hex(s.colors.motif, "#FFFFFF");
  if (s.product === "ausstecher") return [`ausstecher:Ausstecher ${cb}`, ...(v.stempel !== false ? [`stempel:Stempel ${cm} @stempel`] : [])];
  return [`basis:Basis ${cb}`, ...(v.linien === "erhaben" ? [`motiv:Motiv ${cm}`] : [])];
}

export function occasionCode(s: OccasionSettings, extraFonts: string[] = []): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const p = s.product;
  const cutter = p === "ausstecher";
  const motif = cleanMotif(String(v.motiv)) || "⭐";

  const sections: string[] = [
    `/* [Motiv] */
// Motiv – ein einfarbiges Emoji der Schrift Noto Emoji (z. B. 🐰 🎄 ❤ 🎃 👶)
motiv = ${str(motif)};
// Höhe des Motivs in mm
groesse = ${num(v.groesse, 60)}; // [15:1:200]`,
  ];
  if (!cutter)
    sections.push(`// Motivlinien: erhaben (zweifarbig), vertieft (einfarbig) oder keine (nur die Silhouette)
linien = ${str(v.linien)}; // [erhaben, vertieft, keine]

/* [Text] */
// Text unter dem Motiv (leer = ohne)
text_inhalt = ${str(v.text_inhalt ?? "")};
// Schrift des Textes
schrift = ${str(v.schrift)}; // [${fontOptions(String(v.schrift), extraFonts)}]
// Höhe des Textes in mm
text_hoehe = ${num(v.text_hoehe, 12)}; // [4:0.5:40]
// Abstand zwischen Motiv und Text in mm
text_abstand = ${num(v.text_abstand, 3)}; // [0:0.5:20]

/* [Form] */
// Rand der Silhouette um Motiv und Text in mm
rand = ${num(v.rand, 3)}; // [1:0.5:10]
// Stärke der Basis in mm
dicke = ${num(v.dicke, 3)}; // [1:0.5:15]
// Höhe bzw. Tiefe der Motivlinien in mm
relief = ${num(v.relief, 1)}; // [0.4:0.2:4]`);
  if (p === "anhaenger")
    sections.push(`/* [Aufhängung] */
// Befestigung
befestigung = ${str(v.befestigung)}; // [oese:Öse oben, magnet:Magnet hinten, keine:Keine]
// Lochdurchmesser der Öse in mm
oese_d = ${num(v.oese_d, 4)}; // [2:0.5:8]
// Öse seitlich verschieben in mm (z. B. auf ein Ohr)
oese_x = ${num(v.oese_x, 0)}; // [-60:0.5:60]
// Magnetdurchmesser in mm
magnet_d = ${num(v.magnet_d, 10)}; // [4:0.5:25]
// Magnethöhe in mm
magnet_h = ${num(v.magnet_h, 2)}; // [1:0.5:5]`);
  if (p === "aufsteller")
    sections.push(`/* [Standfläche] */
// Höhe der geraden Standleiste unten in mm
fuss_hoehe = ${num(v.fuss_hoehe, 4)}; // [1:0.5:20]`);
  if (p === "stecker")
    sections.push(`/* [Stab] */
// Länge des Stabs in mm
stab_laenge = ${num(v.stab_laenge, 60)}; // [20:1:150]
// Breite des Stabs in mm
stab_breite = ${num(v.stab_breite, 5)}; // [3:0.5:10]
// Anzahl der Stäbe
staebe = ${num(v.staebe, 1)}; // [1:1:2]`);
  if (cutter)
    sections.push(`/* [Ausstecher] */
// Höhe der Schneide in mm
hoehe = ${num(v.hoehe, 12)}; // [6:1:25]
// Wandstärke der Schneide in mm (oben halb so stark)
wand = ${num(v.wand, 1)}; // [0.6:0.1:2]
// Breite des Kragens unten in mm (0 = ohne)
kragen = ${num(v.kragen, 3)}; // [0:0.5:8]
// Prägestempel mit den Motivlinien dazu (separates Teil)
stempel = ${v.stempel !== false};`);

  return `// Anlass-Motiv – erstellt mit dem ModelForge-Werkzeug „Anlass-Motive“ (Produkt: ${PRODUCTS[p].label})
// Motiv aus der Schrift Noto Emoji (SIL Open Font License).${cutter ? "\n// Ausstecher mit dem Kragen nach unten drucken; der Stempel ist gespiegelt, damit der Abdruck seitenrichtig ist." : ""}

${sections.join("\n\n")}

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, ${partList(s).join(", ")}]

/* [Hidden] */
$fn = 48;
gross = 10000;
produkt = ${str(p)};
${
  cutter
    ? ""
    : `${p !== "anhaenger" ? 'befestigung = "keine";\noese_d = 4;\noese_x = 0;\nmagnet_d = 10;\nmagnet_h = 2;\n' : ""}${p !== "aufsteller" ? "fuss_hoehe = 0;\n" : ""}${
        p !== "stecker" ? "stab_laenge = 0;\nstab_breite = 0;\nstaebe = 1;\n" : ""
      }mit_text = text_inhalt != "";
text_y = -(groesse / 2 + text_abstand + text_hoehe / 2);
// Ober- und Unterkante der Silhouette
oben = groesse / 2 + rand;
unten = (mit_text ? text_y - text_hoehe / 2 : -groesse / 2) - rand;
`
}
// Motiv als Linien (Umriss und Details), auf Höhe „groesse“ skaliert und mittig
module motiv_linien() {
  resize([0, groesse], auto = true) text(motiv, size = 10, font = ${str(MOTIF_FONT)}, halign = "center", valign = "center");
}
${cutter ? cutterModules() : bodyModules()}`;
}

function bodyModules() {
  return `
module text_2d() {
  if (mit_text) translate([0, text_y]) resize([0, text_hoehe], auto = true)
    text(text_inhalt, size = 10, font = schrift, halign = "center", valign = "center");
}

module details_2d() {
  motiv_linien();
  text_2d();
}

// Geschlossene Fläche aus Motiv und Text, mit Steg dazwischen
module flaeche_2d() {
  fill() motiv_linien();
  if (mit_text) {
    fill() text_2d();
    translate([0, -(groesse / 2 + text_abstand / 2)]) square([max(4, text_hoehe * 0.6), text_abstand + 2], center = true);
  }
}

module silhouette_2d() {
  fill() offset(r = rand) flaeche_2d();
}

// Gerade Standleiste über die Breite der Silhouette (Aufsteller)
module standleiste_2d() {
  intersection() {
    hull() silhouette_2d();
    translate([-gross / 2, unten]) square([gross, fuss_hoehe + rand]);
  }
}

// Spitze Stäbe nach unten (Stecker)
module staebe_2d() {
  for (x = staebe >= 2 ? [-groesse / 4, groesse / 4] : [0])
    translate([x, 0]) polygon([
      [-stab_breite / 2, unten + rand + 3], [stab_breite / 2, unten + rand + 3],
      [stab_breite / 2, unten - stab_laenge + stab_breite], [0, unten - stab_laenge], [-stab_breite / 2, unten - stab_laenge + stab_breite]]);
}

oese_y = oben + oese_d / 2 + 1;
// Ring über dem Motiv mit Steg in die Silhouette (Anhänger)
module oese_2d() {
  translate([oese_x, oese_y]) circle(d = oese_d + 5);
  translate([oese_x - 1.5, 0]) square([3, oese_y]);
}

module koerper_2d() {
  difference() {
    union() {
      silhouette_2d();
      if (produkt == "aufsteller") standleiste_2d();
      if (produkt == "stecker") staebe_2d();
      if (produkt == "anhaenger" && befestigung == "oese") oese_2d();
    }
    if (produkt == "anhaenger" && befestigung == "oese") translate([oese_x, oese_y]) circle(d = oese_d);
  }
}

module basis() {
  difference() {
    linear_extrude(dicke) koerper_2d();
    if (linien == "vertieft") translate([0, 0, dicke - relief]) linear_extrude(relief + 1) details_2d();
    // Magnet von hinten, mittig im Motiv
    if (produkt == "anhaenger" && befestigung == "magnet")
      translate([0, 0, -0.01]) cylinder(d = magnet_d + 0.3, h = min(magnet_h + 0.2, dicke - 0.6));
  }
}

module motiv_teil() {
  if (linien == "erhaben") translate([0, 0, dicke]) linear_extrude(relief) intersection() {
    details_2d();
    koerper_2d();
  }
}

if (part == "all" || part == "basis") basis();
if (part == "all" || part == "motiv") motiv_teil();
`;
}

function cutterModules() {
  return `
// Kontur des Ausstechers: Silhouette, leicht geglättet
module schnitt_2d() {
  fill() offset(r = 0.6) fill() motiv_linien();
}

// Kragen unten (liegt auf dem Druckbett), darüber die Schneide; die oberen 3 mm halb so stark
module ausstecher() {
  if (kragen > 0) linear_extrude(2) difference() { offset(r = wand + kragen) schnitt_2d(); schnitt_2d(); }
  linear_extrude(hoehe - 3) difference() { offset(r = wand) schnitt_2d(); schnitt_2d(); }
  translate([0, 0, hoehe - 3]) linear_extrude(3) difference() { offset(r = wand / 2) schnitt_2d(); schnitt_2d(); }
}

// Prägestempel: passt in den Ausstecher, Motivlinien 1,5 mm erhaben – gespiegelt, damit der Abdruck seitenrichtig ist
module stempel() {
  mirror([1, 0, 0]) {
    linear_extrude(2) offset(r = -0.8) schnitt_2d();
    translate([0, 0, 2]) linear_extrude(1.5) intersection() {
      motiv_linien();
      offset(r = -1.6) schnitt_2d();
    }
  }
}

if (part == "all" || part == "ausstecher") ausstecher();
if (stempel && (part == "all" || part == "stempel")) stempel();
`;
}
