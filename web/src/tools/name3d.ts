// 3D-Name: Schriftzug, der erhaben auf einer Basis steht, die dem Umriss der Buchstaben folgt.
// Erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) – nach „Als Modell speichern“ ein ganz normales Modell.
import type { ParamValue } from "../openscad/params";
import { TEXT_FONTS as BUNDLED_FONTS } from "../openscad/bundledFonts";
import { t } from "../i18n";

export interface Name3dColors {
  base: string;
  name: string;
}

export interface Name3dSettings {
  values: Record<string, ParamValue>;
  colors: Name3dColors;
}

/** Rundliche, kräftige Schriften zuerst – sie ergeben den typischen „Bubble“-Schriftzug. */
const PREFERRED_FONTS = ["Fredoka", "Leckerli One", "Archivo Black", "Lobster", "Pacifico", "Montserrat"];

/** Wird ein hochgeladener Font dieses Namens gefunden, ist er die Vorgabe. */
export const PREFERRED_CUSTOM_FONT = "Super Waffles";

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  text_inhalt: "Lilly",
  schriftart: "Fredoka",
  grossbuchstaben: true,
  breite: 120,
  rand: 2,
  schraeg: 0,
  abstand: 1,
  hoehe_gesamt: 14.6,
  hoehe_name: 4.6,
  abrundung_name: 0,
  abrundung_basis: 0,
  ebene_unterkante: true,
  leiste_hoehe: 7,
};

export interface ColorPreset {
  label: string;
  colors: Name3dColors;
}

export const COLOR_PRESETS: Record<string, ColorPreset> = {
  kontrast: { label: t("Schwarz/Weiß"), colors: { base: "#1F1F1F", name: "#F2F2F2" } },
  rosa: { label: t("Rosa"), colors: { base: "#F4A6C6", name: "#FFFFFF" } },
  himmel: { label: t("Himmelblau"), colors: { base: "#1E3A8A", name: "#7DD3FC" } },
  gold: { label: t("Gold"), colors: { base: "#2B2B2B", name: "#D4A017" } },
  mint: { label: t("Mint"), colors: { base: "#FFFFFF", name: "#34D399" } },
};

export const DEFAULT_SETTINGS: Name3dSettings = {
  values: { ...DEFAULT_VALUES },
  colors: { ...COLOR_PRESETS.kontrast.colors },
};

const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : String(fallback);
};
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

function fontOptions(current: string, extra: string[]) {
  const bundled = BUNDLED_FONTS.map((f) => f.family).sort((a, b) => {
    const ia = PREFERRED_FONTS.indexOf(a), ib = PREFERRED_FONTS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  // Komma und Doppelpunkt trennen in der Customizer-Liste – solche Namen lassen sich dort nicht anbieten.
  const all = [...new Set([...extra, ...bundled, current])].filter((f) => f && !/[,:\]]/.test(f));
  return all.join(", ");
}

/** Erzeugt den OpenSCAD-Code. `extraFonts`: hochgeladene Schriftfamilien für die Auswahlliste. */
export function name3dCode(s: Name3dSettings, extraFonts: string[] = []): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const cb = hex(s.colors.base, COLOR_PRESETS.kontrast.colors.base);
  const cn = hex(s.colors.name, COLOR_PRESETS.kontrast.colors.name);

  return `// 3D-Name – erstellt mit dem ModelForge-Werkzeug „3D-Name“
// Basis und Name bilden ein Druckobjekt: mit AMS zweifarbig, ohne AMS per Farbwechsel auf Höhe der Basis.

/* [Schriftzug] */
// Text
text_inhalt = ${str(v.text_inhalt)};
// Schriftart
schriftart = ${str(v.schriftart)}; // [${fontOptions(String(v.schriftart), extraFonts)}]
// Alles in Großbuchstaben schreiben
grossbuchstaben = ${v.grossbuchstaben !== false};
// Zielbreite in mm
breite = ${num(v.breite, 120)}; // [30:1:250]
// Rand der Basis um den Namen in mm
rand = ${num(v.rand, 2)}; // [0:0.5:8]
// Schrägstellung in Grad
schraeg = ${num(v.schraeg, 0)}; // [0:1:30]
// Buchstabenabstand
abstand = ${num(v.abstand, 1)}; // [0.6:0.01:1.5]
// Gesamthöhe in mm
hoehe_gesamt = ${num(v.hoehe_gesamt, 14.6)}; // [2:0.1:40]
// Höhe der Erhöhung (Name) über der Basis in mm
hoehe_name = ${num(v.hoehe_name, 4.6)}; // [0.4:0.1:15]

/* [Kanten] */
// Abrundung der Oberkante des Namens in mm (0 = scharfkantig)
abrundung_name = ${num(v.abrundung_name, 0)}; // [0:0.1:4]
// Abrundung der Oberkante der Basis in mm (0 = scharfkantig, höchstens so groß wie der Rand)
abrundung_basis = ${num(v.abrundung_basis, 0)}; // [0:0.1:4]

/* [Standfläche] */
// Gerade, ebene Unterkante mit durchgehender Leiste (nur sinnvoll bei Großbuchstaben bzw. Text ohne Unterlängen)
ebene_unterkante = ${v.ebene_unterkante !== false};
// Höhe der Verbindungsleiste oberhalb der Grundlinie in mm
leiste_hoehe = ${num(v.leiste_hoehe, 7)}; // [0:0.5:30]

/* [Teile] */
// Welches Teil rendern
part = "all"; // [all, basis:Basis ${cb}, name:Name ${cn}]

/* [Hidden] */
$fn = 48;
gross = 10000;
hoehe_basis = max(0.4, hoehe_gesamt - hoehe_name);
erhoehung = hoehe_gesamt - hoehe_basis;
// Zielbreite gilt für den ganzen Schriftzug inklusive Rand
breite_text = max(5, breite - 2 * rand);

function gross_text(s) = chr([for (c = s) let(o = ord(c))
  (o >= 97 && o <= 122) || (o >= 224 && o <= 254 && o != 247) ? o - 32 : o == 255 ? 376
  : o == 259 || o == 351 || o == 355 || o == 537 || o == 539 ? o - 1 : o]); // ă ş ţ ș ț
anzeige = grossbuchstaben && text_inhalt != "" ? gross_text(text_inhalt) : text_inhalt;

// Schriftzug mit Grundlinie bei y = 0, auf Zielbreite skaliert (resize skaliert um den Ursprung).
module text_2d() {
  if (anzeige != "")
    resize([breite_text, 0], auto = true)
      multmatrix([[1, tan(schraeg), 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]])
        text(anzeige, size = 10, font = schriftart, spacing = abstand, halign = "center", valign = "baseline");
}

// Alles unterhalb der Unterkante abschneiden (Unterkante = Grundlinie minus Rand)
module unterkante() {
  if (ebene_unterkante)
    intersection() {
      children();
      translate([-gross / 2, -rand]) square(gross);
    }
  else children();
}

module name_2d() {
  unterkante() text_2d();
}

module basis_2d() {
  unterkante() union() {
    offset(r = rand) text_2d();
    // Durchgehende Leiste von der Unterkante bis leiste_hoehe – verbindet alle Buchstaben und ergibt die Standfläche
    if (ebene_unterkante && anzeige != "")
      intersection() {
        hull() offset(r = rand) text_2d();
        translate([-gross / 2, -rand]) square([gross, rand + leiste_hoehe]);
      }
  }
}

// Extrusion mit abgerundeter Oberkante: oben in Stufen eingezogen (Viertelkreis).
module gerundet(h, r) {
  rr = min(max(r, 0), h);
  n = rr > 0 ? max(2, min(8, ceil(rr / 0.3))) : 0;
  if (h - rr > 0) linear_extrude(h - rr) children();
  for (i = [1:1:n])
    translate([0, 0, h - rr + rr * sin(90 * (i - 1) / n)])
      linear_extrude(rr * (sin(90 * i / n) - sin(90 * (i - 1) / n)))
        offset(r = -rr * (1 - cos(90 * i / n))) children();
}

module basis_teil() {
  // Nicht mehr als der Rand – sonst stünde der Name über der Rundung
  gerundet(hoehe_basis, min(abrundung_basis, rand)) basis_2d();
}

module name_teil() {
  translate([0, 0, hoehe_basis]) gerundet(erhoehung, abrundung_name) name_2d();
}

if (part == "all" || part == "basis") basis_teil();
if (part == "all" || part == "name") name_teil();
`;
}
