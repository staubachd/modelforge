// Leuchtschild: Schriftzug als flacher Leuchtkasten für einen LED-Streifen. Lichtdichtes Gehäuse (Rückwand und Rand),
// vorn eine eingelegte Front aus weißer Streuscheibe und dunkler Blende – entweder leuchtet die Schrift oder die Fläche um sie.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";
import { TEXT_FONTS as BUNDLED_FONTS } from "../openscad/bundledFonts";
import { t } from "../i18n";

export interface SignColors {
  gehaeuse: string;
  blende: string;
  streuscheibe: string;
}

export interface SignSettings {
  values: Record<string, ParamValue>;
  colors: SignColors;
}

export type SignStyle = "leuchtschrift" | "schattenschrift";
export type SignForm = "umriss" | "rechteck";

export const STYLES: Record<SignStyle, { label: string; hint: string }> = {
  leuchtschrift: { label: t("Schrift leuchtet"), hint: t("Dunkle Front, die Buchstaben leuchten") },
  schattenschrift: { label: t("Fläche leuchtet"), hint: t("Leuchtende Front, die Buchstaben stehen dunkel davor") },
};

export const FORMS: Record<SignForm, { label: string; hint: string }> = {
  umriss: { label: t("Umriss"), hint: t("Das Gehäuse folgt dem Umriss der Schrift") },
  rechteck: { label: t("Rechteck"), hint: t("Rechteckiger Kasten mit runden Ecken") },
};

/** Schreibschriften zuerst – verbundene Buchstaben ergeben beim Umriss ein Gehäuse aus einem Stück. */
const PREFERRED_FONTS = ["Pacifico", "Lobster", "Leckerli One", "Kaushan Script", "Fredoka", "Archivo Black", "Montserrat"];

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  text_inhalt: "Emma",
  schriftart: "Pacifico",
  breite: 160,
  abstand: 1,
  form: "umriss",
  rand: 8,
  eckenradius: 6,
  stil: "leuchtschrift",
  streuscheibe: 0.8,
  blende: 0.8,
  spiel: 0.2,
  tiefe: 25,
  wand: 2.4,
  boden: 1.6,
  kabel_d: 5,
  kabel_x: 0,
};

export const COLOR_PRESETS: Record<string, { label: string; colors: SignColors }> = {
  schwarz: { label: t("Schwarz"), colors: { gehaeuse: "#1F1F1F", blende: "#1F1F1F", streuscheibe: "#FFFFFF" } },
  weiss: { label: t("Weißes Gehäuse"), colors: { gehaeuse: "#F2F2F2", blende: "#1F1F1F", streuscheibe: "#FFFFFF" } },
  blau: { label: t("Blau"), colors: { gehaeuse: "#1E3A8A", blende: "#1E3A8A", streuscheibe: "#FFFFFF" } },
  rosa: { label: t("Rosa"), colors: { gehaeuse: "#F4A6C6", blende: "#D9467F", streuscheibe: "#FFFFFF" } },
};

export const DEFAULT_SETTINGS: SignSettings = {
  values: { ...DEFAULT_VALUES },
  colors: { ...COLOR_PRESETS.schwarz.colors },
};

const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

function fontOptions(current: string, extra: string[]) {
  const bundled = BUNDLED_FONTS.map((f) => f.family).sort((a, b) => {
    const ia = PREFERRED_FONTS.indexOf(a), ib = PREFERRED_FONTS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const all = [...new Set([...bundled, ...extra, current])].filter((f) => f && !/[,:\]]/.test(f));
  return all.join(", ");
}

/** Gesamttiefe des Gehäuses (Rückwand + Lichtraum + Front) wie im OpenSCAD-Code. */
export function signDepth(s: SignSettings) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  return num(v.boden, 1.6) + num(v.tiefe, 25) + num(v.streuscheibe, 0.8) + num(v.blende, 0.8);
}

export function lightSignCode(s: SignSettings, extraFonts: string[] = []): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const c = s.colors, d = COLOR_PRESETS.schwarz.colors;
  const rechteck = v.form === "rechteck";
  const leuchtschrift = v.stil !== "schattenschrift";

  return `// Leuchtschild – erstellt mit dem ModelForge-Werkzeug „Leuchtschild“
// Gehäuse mit der Rückwand nach unten drucken, die Front flach mit der Schrift nach oben – beides ohne Stützen.
// Die Streuscheibe massiv drucken (100 % Füllung), sonst zeichnet sich das Füllmuster im Licht ab.
// LED-Streifen (5 V, USB) innen auf die Rückwand kleben, Kabel durch das Loch im unteren Rand führen, Front einlegen.

/* [Schrift] */
// Text
text_inhalt = ${str(v.text_inhalt)};
// Schriftart – bei „Umriss“ am besten eine Schreibschrift mit verbundenen Buchstaben
schriftart = ${str(v.schriftart)}; // [${fontOptions(String(v.schriftart), extraFonts)}]
// Breite des Schriftzugs in mm
breite = ${num(v.breite, 160)}; // [40:1:300]
// Buchstabenabstand
abstand = ${num(v.abstand, 1)}; // [0.7:0.01:1.5]

/* [Form] */
// Form des Gehäuses
form = ${str(rechteck ? "rechteck" : "umriss")}; // [umriss:Folgt dem Umriss der Schrift, rechteck:Rechteck mit runden Ecken]
// Abstand von der Schrift bis zur Außenkante in mm
rand = ${num(v.rand, 8)}; // [3:0.5:40]${
    rechteck
      ? `
// Radius der Ecken in mm (höchstens so groß wie der Rand)
eckenradius = ${num(v.eckenradius, 6)}; // [0:0.5:40]`
      : ""
  }

/* [Front] */
// Was leuchtet
stil = ${str(leuchtschrift ? "leuchtschrift" : "schattenschrift")}; // [leuchtschrift:Die Schrift leuchtet, schattenschrift:Die Fläche leuchtet – Schrift dunkel]
// Stärke der Streuscheibe in mm (dicker = gleichmäßiger, aber dunkler)
streuscheibe = ${num(v.streuscheibe, 0.8)}; // [0.4:0.2:3]
// Stärke der Blende in mm (dicker = lichtdichter)
blende = ${num(v.blende, 0.8)}; // [0.4:0.2:3]
// Spiel der Front im Gehäuse je Seite in mm
spiel = ${num(v.spiel, 0.2)}; // [0:0.05:0.6]

/* [Gehäuse] */
// Tiefe des Lichtraums in mm – mehr Abstand zu den LEDs leuchtet gleichmäßiger
tiefe = ${num(v.tiefe, 25)}; // [8:1:80]
// Wandstärke in mm (die Front liegt auf der halben Wandstärke auf)
wand = ${num(v.wand, 2.4)}; // [1.6:0.2:6]
// Stärke der Rückwand in mm
boden = ${num(v.boden, 1.6)}; // [0.8:0.2:5]
// Durchmesser des Kabellochs im unteren Rand in mm (0 = ohne)
kabel_d = ${num(v.kabel_d, 5)}; // [0:0.5:14]
// Lage des Kabellochs: Abstand von der Mitte nach rechts (+) oder links (−) in mm
kabel_x = ${num(v.kabel_x, 0)}; // [-150:1:150]

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, gehaeuse:Gehäuse ${hex(c.gehaeuse, d.gehaeuse)} @gehaeuse, streuscheibe:Streuscheibe ${hex(c.streuscheibe, d.streuscheibe)} @front, blende:Blende ${hex(c.blende, d.blende)} @front]

/* [Hidden] */
$fn = 48;
gross = 2000;
${rechteck ? "" : "eckenradius = 0;\n"}front_d = streuscheibe + blende;
h_gehaeuse = boden + tiefe + front_d;
falz = wand / 2;
// Zusammengebaut nur bei part = "all" (Desktop-OpenSCAD); einzeln liegt jedes Teil auf z = 0.
montage = part == "all";

// Schriftzug, mittig im Ursprung, auf die Zielbreite gebracht
module text_2d() {
  if (text_inhalt != "")
    resize([breite, 0], auto = true)
      text(text_inhalt, size = 10, font = schriftart, spacing = abstand, halign = "center", valign = "center");
}

// Kleinstes Rechteck um die Schrift: Schnitt aus einem senkrechten und einem waagrechten Streifen
module huellrechteck() intersection() {
  hull() { translate([0, -gross]) children(); translate([0, gross]) children(); }
  hull() { translate([-gross, 0]) children(); translate([gross, 0]) children(); }
}

module aussen_2d() {
  if (form == "rechteck") {
    r = min(eckenradius, rand);
    offset(r = r) offset(delta = rand - r) huellrechteck() text_2d();
  } else fill() offset(r = rand) text_2d();
}

// Die Front liegt im Falz: außen um die halbe Wandstärke (und das Spiel) kleiner als das Gehäuse
module front_2d() offset(delta = -falz - spiel) aussen_2d();
module schrift_in_front() intersection() { text_2d(); front_2d(); }

module gehaeuse() difference() {
  linear_extrude(h_gehaeuse) aussen_2d();
  // Lichtraum
  translate([0, 0, boden]) linear_extrude(h_gehaeuse) offset(delta = -wand) aussen_2d();
  // Falz für die Front
  translate([0, 0, h_gehaeuse - front_d]) linear_extrude(front_d + 1) offset(delta = -falz) aussen_2d();
  // Kabelloch: von der Mitte nach unten durch den Rand
  if (kabel_d > 0)
    translate([kabel_x, 0, boden + 1 + kabel_d / 2]) rotate([90, 0, 0]) cylinder(d = kabel_d, h = gross);
}

// Front, Schrift nach oben: unten die durchgehende Streuscheibe, darüber bündig Blende und leuchtende Flächen
module streuscheibe_teil() {
  linear_extrude(streuscheibe) front_2d();
  translate([0, 0, streuscheibe]) linear_extrude(blende)
    if (stil == "leuchtschrift") schrift_in_front();
    else difference() { front_2d(); text_2d(); }
}

module blende_teil() {
  translate([0, 0, streuscheibe]) linear_extrude(blende)
    if (stil == "leuchtschrift") difference() { front_2d(); text_2d(); }
    else schrift_in_front();
}

if (text_inhalt != "") {
  if (part == "all" || part == "gehaeuse") gehaeuse();
  translate([0, 0, montage ? h_gehaeuse - front_d : 0]) {
    if (part == "all" || part == "streuscheibe") streuscheibe_teil();
    if (part == "all" || part == "blende") blende_teil();
  }
}
`;
}
