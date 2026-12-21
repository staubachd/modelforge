// Namensschild-Assistent: erzeugt eine parametrische OpenSCAD-Datei (Customizer-Format) aus den Einstellungen.
// Die Datei ist ein ganz normales Modell – nach „Als Modell speichern“ funktionieren Regler, Export und Chat wie gewohnt.
import type { ParamValue } from "../openscad/params";
import { TEXT_FONTS as BUNDLED_FONTS } from "../openscad/bundledFonts";
import { t } from "../i18n";

/** Mehrfarbig: Name als farbige Oberschicht im selben Objekt (AMS). Einleger: Name separat drucken und einsetzen. */
export type SignMode = "mehrfarbig" | "einleger";

export interface SignColors {
  letter: string;
  name: string;
}

export interface SignSettings {
  values: Record<string, ParamValue>;
  mode: SignMode;
  colors: SignColors;
}

export const DEFAULT_VALUES: Record<string, ParamValue> = {
  buchstabe: "E",
  name: "Emma",
  schrift_buchstabe: "Crimson Pro",
  schrift_name: "Pacifico",
  buchstabe_hoehe: 100,
  name_hoehe: 22,
  tiefe: 8,
  einlage_tiefe: 1.5,
  erhoehung: 0.3,
  name_x: 0,
  name_y: 0,
  name_winkel: 0,
  verbinden: true,
  kontur: 1.5,
  steg: 1.2,
  toleranz: 0.15,
};

export interface Preset {
  label: string;
  values: Record<string, ParamValue>;
  colors: SignColors;
}

export const PRESETS: Record<string, Preset> = {
  klassisch: {
    label: t("Klassisch"),
    values: { schrift_buchstabe: "Crimson Pro", schrift_name: "Pacifico", name_hoehe: 22 },
    colors: { letter: "#9AA5B4", name: "#3B82F6" },
  },
  modern: {
    label: t("Modern"),
    values: { schrift_buchstabe: "Montserrat", schrift_name: "Poppins SemiBold", name_hoehe: 16 },
    colors: { letter: "#2B2B2B", name: "#F5F5F5" },
  },
  elegant: {
    label: t("Elegant"),
    values: { schrift_buchstabe: "Playfair Display", schrift_name: "Great Vibes", name_hoehe: 28 },
    colors: { letter: "#EFE8DA", name: "#B8860B" },
  },
  verspielt: {
    label: t("Verspielt"),
    values: { schrift_buchstabe: "Fredoka", schrift_name: "Leckerli One", name_hoehe: 22 },
    colors: { letter: "#F4A6C6", name: "#FFFFFF" },
  },
  fett: {
    label: t("Fett"),
    values: { schrift_buchstabe: "Archivo Black", schrift_name: "Lobster", name_hoehe: 22 },
    colors: { letter: "#1F2937", name: "#F59E0B" },
  },
};

export const DEFAULT_SETTINGS: SignSettings = {
  values: { ...DEFAULT_VALUES },
  mode: "mehrfarbig",
  colors: { ...PRESETS.klassisch.colors },
};

const str = (s: unknown) => `"${String(s).replace(/[\\"]/g, "\\$&")}"`;
const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : String(fallback);
};
const hex = (c: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);

/** Auswahlliste für eine Schrift: bevorzugte Art zuerst, dann die übrigen mitgelieferten und die hochgeladenen. */
function fontOptions(kind: "letter" | "name", current: string, extra: string[]) {
  const bundled = [...BUNDLED_FONTS].sort((a, b) => Number(b.kind === kind) - Number(a.kind === kind)).map((f) => f.family);
  // Komma und Doppelpunkt trennen in der Customizer-Liste – solche Namen lassen sich dort nicht anbieten.
  const all = [...new Set([...bundled, ...extra, current])].filter((f) => f && !/[,:\]]/.test(f));
  return all.join(", ");
}

/** Erzeugt den OpenSCAD-Code. `extraFonts`: hochgeladene Schriftfamilien für die Auswahllisten. */
export function nameSignCode(s: SignSettings, extraFonts: string[] = []): string {
  const v = { ...DEFAULT_VALUES, ...s.values };
  const insert = s.mode === "einleger";
  const cl = hex(s.colors.letter, PRESETS.klassisch.colors.letter);
  const cn = hex(s.colors.name, PRESETS.klassisch.colors.name);
  const parts = insert
    ? `[all, buchstabe:Buchstabe ${cl} @schild, name:Name-Einleger ${cn} @einleger]`
    : `[all, buchstabe:Buchstabe ${cl}, name:Name ${cn}]`;

  return `// Namensschild – erstellt mit dem ModelForge-Namensschild-Assistenten
// ${insert ? "Druckart: Name als separater Einleger (zwei Druckobjekte, Passung über „toleranz“)" : "Druckart: mehrfarbig in einem Stück – der Name ist die farbige Oberschicht"}

/* [Text] */
// Großer Buchstabe
buchstabe = ${str(v.buchstabe)};
// Name
name = ${str(v.name)};

/* [Schriften] */
// Schrift des Buchstabens
schrift_buchstabe = ${str(v.schrift_buchstabe)}; // [${fontOptions("letter", String(v.schrift_buchstabe), extraFonts)}]
// Schrift des Namens
schrift_name = ${str(v.schrift_name)}; // [${fontOptions("name", String(v.schrift_name), extraFonts)}]

/* [Maße (mm)] */
// Höhe des Buchstabens
buchstabe_hoehe = ${num(v.buchstabe_hoehe, 100)}; // [30:1:240]
// Höhe des Namens
name_hoehe = ${num(v.name_hoehe, 22)}; // [6:0.5:80]
// Gesamttiefe des Schilds
tiefe = ${num(v.tiefe, 8)}; // [2:0.5:30]
// Tiefe der Namens-Einlage
einlage_tiefe = ${num(v.einlage_tiefe, 1.5)}; // [0.4:0.1:5]
// Name steht so weit über der Oberfläche (Slicer erkennt ihn so sicher als eigenen Bereich)
erhoehung = ${num(v.erhoehung, 0.3)}; // [0:0.1:2]

/* [Position des Namens] */
// Verschiebung nach rechts
name_x = ${num(v.name_x, 0)}; // [-150:0.5:150]
// Verschiebung nach oben
name_y = ${num(v.name_y, 0)}; // [-150:0.5:150]
// Drehung
name_winkel = ${num(v.name_winkel, 0)}; // [-45:1:45]

/* [Druck] */
// Name zu einem Stück verbinden, wo er über den Buchstaben ragt (Kontur + Steg)
verbinden = ${v.verbinden !== false};
// Kontur um den Namen – fasst i-Punkte und eng stehende Buchstaben
kontur = ${num(v.kontur, 1.5)}; // [0:0.1:5]
// Stärke des Stegs, der einzelne Buchstaben und Wörter verbindet
steg = ${num(v.steg, 1.2)}; // [0:0.1:4]
${
  insert
    ? `// Spiel zwischen Einleger und Aussparung (je Seite)
toleranz = ${num(v.toleranz, 0.15)}; // [0:0.05:0.5]
`
    : ""
}
/* [Teile] */
// Welches Teil rendern
part = "all"; // ${parts}

/* [Hidden] */
$fn = 48;
einleger = ${insert};${insert ? "" : "\n// Mehrfarbig: Teile schließen ohne Spiel aneinander\ntoleranz = 0;"}

module buchstabe_2d() {
  if (buchstabe != "")
    resize([0, buchstabe_hoehe], auto = true)
      text(buchstabe, size = 10, font = schrift_buchstabe, halign = "center", valign = "center");
}

// Name, auf name_hoehe skaliert und um den Ursprung zentriert (noch nicht verschoben)
module name_roh_2d() {
  if (name != "")
    resize([0, name_hoehe], auto = true)
      text(name, size = 10, font = schrift_name, halign = "center", valign = "center");
}

module name_platz() {
  translate([name_x, name_y]) rotate(name_winkel) children();
}

module name_2d() {
  name_platz() name_roh_2d();
}

// Grundkörper: Buchstabe plus Name. Mit „verbinden“ bekommt der Name eine Kontur (fasst i-Punkte an)
// und einen Steg auf halber Höhe über seine ganze Breite (verbindet einzelne Buchstaben und Wörter).
module koerper_2d() {
  union() {
    buchstabe_2d();
    name_platz() {
      if (verbinden && kontur > 0) offset(r = kontur) name_roh_2d();
      else name_roh_2d();
      if (verbinden && steg > 0 && name != "")
        intersection() {
          hull() name_roh_2d();
          translate([0, -0.1 * name_hoehe]) square([10000, steg], center = true);
        }
    }
  }
}

module buchstabe_teil() {
  difference() {
    linear_extrude(tiefe) koerper_2d();
    translate([0, 0, tiefe - einlage_tiefe])
      linear_extrude(einlage_tiefe + 1)
        if (toleranz > 0) offset(delta = toleranz) name_2d();
        else name_2d();
  }
}

module name_teil() {
  // Einleger liegt flach auf dem Druckbett, mehrfarbig sitzt der Name in der Aussparung.
  translate([0, 0, einleger ? 0 : tiefe - einlage_tiefe])
    linear_extrude(einlage_tiefe + erhoehung) name_2d();
}

if (part == "all" || part == "buchstabe") buchstabe_teil();
if (part == "all" || part == "name") name_teil();
`;
}
