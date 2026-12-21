// Text-Illusion: ein Schriftzug, der von vorne ein Wort zeigt und von der Seite ein anderes. Je Buchstabenplatz wird der
// Buchstabe des ersten Worts (von vorne gesehen) mit dem des zweiten (von der Seite gesehen) geschnitten; die Plätze liegen
// diagonal auf dem Sockel, so stehen aus beiden Blickrichtungen die Buchstaben nebeneinander.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";
import { TEXT_FONTS as BUNDLED_FONTS } from "../openscad/bundledFonts";
import { MOTIF_FONT } from "./motifs";
import { t } from "../i18n";

export interface IllusionColors {
  sockel: string;
  schrift: string;
}

export interface IllusionSettings {
  values: Record<string, ParamValue>;
  colors: IllusionColors;
}

/** Kräftige Schriften zuerst – dünne Striche ergeben nach dem Schneiden zu wenig Material. */
const PREFERRED_FONTS = ["Archivo Black", "Montserrat", "Fredoka", "Poppins SemiBold", "Crimson Pro", "Playfair Display"];

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  text_vorne: "ANNA",
  text_seite: "PAUL",
  schriftart: "Archivo Black",
  grossbuchstaben: true,
  fuellzeichen: "❤",
  hoehe: 30,
  breite: 24,
  abstand: 3,
  gleiche_breite: true,
  sockel_hoehe: 3,
  sockel_rand: 3,
};

/** Füllzeichen zur Auswahl (alle in Noto Emoji enthalten); „“ = voller Block. */
export const FILLERS = ["❤", "⭐", "❄", "🌼", "🍀", "🎵", "⚽", "🐾"];

export const COLOR_PRESETS: Record<string, { label: string; colors: IllusionColors }> = {
  kontrast: { label: t("Schwarz/Weiß"), colors: { sockel: "#1F1F1F", schrift: "#F2F2F2" } },
  rot: { label: t("Rot"), colors: { sockel: "#F2F2F2", schrift: "#C62828" } },
  gold: { label: t("Gold"), colors: { sockel: "#2B2B2B", schrift: "#D4A017" } },
  blau: { label: t("Blau"), colors: { sockel: "#F2F2F2", schrift: "#2563EB" } },
  einfarbig: { label: t("Einfarbig"), colors: { sockel: "#F2F2F2", schrift: "#F2F2F2" } },
};

export const DEFAULT_SETTINGS: IllusionSettings = {
  values: { ...DEFAULT_VALUES },
  colors: { ...COLOR_PRESETS.kontrast.colors },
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

/** Zeichen eines Worts (Unicode-Zeichen, nicht UTF-16-Einheiten – wie len() in OpenSCAD). */
const chars = (s: unknown) => [...String(s ?? "").trim()];

/** Maße wie im OpenSCAD-Code: Zahl der Buchstabenplätze und Kantenlänge der quadratischen Grundfläche. */
export function illusionInfo(s: IllusionSettings) {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const a = chars(v.text_vorne), b = chars(v.text_seite);
  const n = Math.max(a.length, b.length);
  const breite = num(v.breite, 24);
  const seite = Math.max(0, n - 1) * (breite + num(v.abstand, 3)) + breite + 2 * num(v.sockel_rand, 3);
  return {
    n,
    /** So viele Plätze des kürzeren Worts werden mit dem Füllzeichen belegt. */
    gefuellt: Math.abs(a.length - b.length),
    leerzeichen: [...a, ...b].some((c) => c === " "),
    seite,
    hoehe: num(v.sockel_hoehe, 3) + num(v.hoehe, 30),
  };
}

export function illusionCode(s: IllusionSettings, extraFonts: string[] = []): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const cs = hex(s.colors.sockel, COLOR_PRESETS.kontrast.colors.sockel);
  const cb = hex(s.colors.schrift, COLOR_PRESETS.kontrast.colors.schrift);
  const fuell = chars(v.fuellzeichen)[0] ?? "";

  return `// Text-Illusion – erstellt mit dem ModelForge-Werkzeug „Text-Illusion“
// Von vorne (Blick entlang +Y) liest man das erste Wort, von der rechten Seite (Blick entlang −X) das zweite.
// Druck: stehend auf dem Sockel, mit Stützen (die Buchstaben haben Überhänge). Motive aus Noto Emoji (SIL Open Font License).

/* [Texte] */
// Wort, das man von vorne liest
text_vorne = ${str(String(v.text_vorne ?? "").trim())};
// Wort, das man von der Seite liest
text_seite = ${str(String(v.text_seite ?? "").trim())};
// Schriftart – kräftige Schriften wirken am besten
schriftart = ${str(v.schriftart)}; // [${fontOptions(String(v.schriftart), extraFonts)}]
// Alles in Großbuchstaben schreiben (empfohlen: Großbuchstaben füllen die ganze Höhe)
grossbuchstaben = ${v.grossbuchstaben !== false};
// Füllzeichen für Leerzeichen und das kürzere Wort (ein Zeichen oder Emoji; leer = voller Block)
fuellzeichen = ${str(fuell)};

/* [Größe] */
// Höhe der Buchstaben in mm
hoehe = ${num(v.hoehe, 30)}; // [10:1:100]
// Breite eines Buchstabenplatzes in mm
breite = ${num(v.breite, 24)}; // [6:1:100]
// Lücke zwischen den Buchstaben in mm
abstand = ${num(v.abstand, 3)}; // [0:0.5:30]
// Alle Buchstaben auf die Platzbreite strecken (aus: natürliche Breite – breite Buchstaben wie W brauchen dann mehr Platzbreite)
gleiche_breite = ${v.gleiche_breite !== false};

/* [Sockel] */
// Höhe des Sockels in mm
sockel_hoehe = ${num(v.sockel_hoehe, 3)}; // [1:0.2:15]
// Rand des Sockels um die Buchstaben in mm
sockel_rand = ${num(v.sockel_rand, 3)}; // [0:0.5:20]

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, sockel:Sockel ${cs}, schrift:Buchstaben ${cb}]

/* [Hidden] */
$fn = 40;
motiv_schrift = ${str(MOTIF_FONT)};

function gross_text(s) = chr([for (c = s) let(o = ord(c))
  (o >= 97 && o <= 122) || (o >= 224 && o <= 254 && o != 247) ? o - 32 : o == 255 ? 376
  : o == 259 || o == 351 || o == 355 || o == 537 || o == 539 ? o - 1 : o]); // ă ş ţ ș ț
wa = grossbuchstaben && text_vorne != "" ? gross_text(text_vorne) : text_vorne;
wb = grossbuchstaben && text_seite != "" ? gross_text(text_seite) : text_seite;
n = max(len(wa), len(wb));
// Das kürzere Wort steht mittig; freie Plätze und Leerzeichen bekommen das Füllzeichen ("" im Feld).
function plaetze(w) = let(l = len(w), links = floor((n - l) / 2))
  [for (i = [0:1:n - 1]) (i < links || i >= links + l || w[i - links] == " ") ? "" : w[i - links]];
za = plaetze(wa);
zb = plaetze(wb);
schritt = breite + abstand;
// So weit wird ein Buchstabe quer extrudiert: gestreckt genau die Platzbreite, sonst genug für die breitesten Buchstaben
spanne = gleiche_breite ? breite : 2.5 * hoehe;

// Von Natur aus schmale Zeichen werden nicht in die Breite gestreckt – ein „I“ wäre sonst ein Block.
function ist_schmal(c) = len([for (s = "Iil1!|.,:;'") if (s == c) 1]) > 0;

// Ein Zeichen, unten bündig bei y = 0 und mittig bei x = 0, auf die Buchstabenhöhe gebracht.
// Jedes Zeichen muss die ganze Höhe füllen – wo es keine Fläche hat, fehlt auch der Buchstabe der anderen Ansicht.
module zeichen_2d(c) {
  if (c == "" && fuellzeichen == "") translate([-breite / 2, 0]) square([breite, hoehe]);
  else if (c == "")
    resize([breite, hoehe])
      if (ord(fuellzeichen[0]) > 8000) fill() text(fuellzeichen[0], size = 10, font = motiv_schrift, halign = "center", valign = "bottom");
      else text(fuellzeichen[0], size = 10, font = schriftart, halign = "center", valign = "bottom");
  else
    resize([gleiche_breite && !ist_schmal(c) ? breite : 0, hoehe], auto = true)
      text(c, size = 10, font = schriftart, halign = "center", valign = "bottom");
}

// Platz i: Buchstabe von vorne (in der XZ-Ebene, entlang Y extrudiert) geschnitten mit dem von der Seite (YZ-Ebene, entlang X)
module platz(i) {
  m = i * schritt;
  intersection() {
    translate([m, m + spanne / 2, 0]) rotate([90, 0, 0]) linear_extrude(spanne) zeichen_2d(za[i]);
    translate([m - spanne / 2, m, 0]) rotate([90, 0, 90]) linear_extrude(spanne) zeichen_2d(zb[i]);
  }
}

module buchstaben() {
  for (i = [0:1:n - 1]) platz(i);
}

// Sockel: Hülle um die Standflächen der Plätze (diagonaler Streifen mit runden Ecken)
module sockel_2d() {
  offset(r = sockel_rand + 0.01)
    hull() for (i = [0:1:n - 1]) translate([i * schritt, i * schritt]) square(breite, center = true);
}

// Mitte des Schriftzugs im Ursprung
translate([-(n - 1) * schritt / 2, -(n - 1) * schritt / 2, 0]) {
  if (n > 0 && (part == "all" || part == "sockel")) linear_extrude(sockel_hoehe) sockel_2d();
  if (n > 0 && (part == "all" || part == "schrift")) translate([0, 0, sockel_hoehe]) buchstaben();
}
`;
}
