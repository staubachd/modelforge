// Import einer vorhandenen STL/3MF als neues Modell: Netze zu Teilen zusammenfassen und den OpenSCAD-Code
// erzeugen, der die Dateien per import() einbindet – mit Reglern für Größe, Lage, Spiegeln und Abschneiden.
import { bounds, type MeshPiece } from "../openscad/meshImport";
import { PART_COLORS } from "../openscad/render";
import { parseParams, parseParts } from "../openscad/params";
import { t } from "../i18n";

/** Mehr Teile machen Vorschau und 3MF unübersichtlich – darüber wird pro Objekt bzw. ganz zusammengefasst. */
export const MAX_PARTS = 16;

export interface ImportPart {
  /** Teilname im Code (part = "…"), nur a–z, 0–9 und _. */
  key: string;
  label: string;
  color: string;
  /** Druckobjekt-Schlüssel (nur gesetzt, wenn es mehrere Druckobjekte gibt). */
  object: string;
  positions: Float32Array;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // ș → s, ă → a, é → e
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);

/** Bezeichnungen landen in der Teile-Liste des Customizers – dort trennen , : # @ und eckige Klammern. */
const cleanLabel = (s: string) => s.replace(/[,:#@[\]"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

function concat(list: Float32Array[]) {
  if (list.length === 1) return list[0];
  const out = new Float32Array(list.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of list) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

const unique = (wanted: string, taken: Set<string>) => {
  let k = wanted;
  for (let i = 2; taken.has(k); i++) k = `${wanted}_${i}`;
  taken.add(k);
  return k;
};

/**
 * Netze zu Teilen zusammenfassen: pro Druckobjekt ein Teil je Farbe/Filament (so wie es auch gedruckt wird).
 * Wird es zu viel, erst ein Teil pro Objekt, dann alles in einem Teil.
 */
export function groupPieces(pieces: MeshPiece[], colorOffset = 0): ImportPart[] {
  type G = { object: string; objectName: string; color?: string; extruder?: number; pieces: MeshPiece[] };
  const group = (by: (p: MeshPiece) => string) => {
    const m = new Map<string, G>();
    for (const p of pieces) {
      const k = by(p);
      const g = m.get(k);
      if (g) g.pieces.push(p);
      else m.set(k, { object: p.object, objectName: p.objectName, color: p.color, extruder: p.extruder, pieces: [p] });
    }
    return [...m.values()];
  };
  let groups = group((p) => `${p.object}|${p.extruder ?? p.color ?? ""}`);
  if (groups.length > MAX_PARTS) groups = group((p) => p.object);
  if (groups.length > MAX_PARTS) groups = group(() => "");
  const merged = new Set(groups.map((g) => g.object)).size < new Set(pieces.map((p) => p.object)).size;

  const objects = [...new Set(groups.map((g) => g.object))];
  const multiObject = objects.length > 1 && !merged;
  const keys = new Set<string>(["all"]); // „all“ ist im Customizer für „alle Teile“ reserviert
  const parts = groups.map((g, i) => {
    const siblings = groups.filter((x) => x.object === g.object);
    const raw =
      merged && groups.length === 1
        ? "Modell"
        : siblings.length === 1
          ? g.objectName
          : g.pieces.length === 1
            ? g.pieces[0].name
            : `${g.objectName} ${g.extruder ? `Filament ${g.extruder}` : siblings.indexOf(g) + 1}`;
    const label = cleanLabel(raw) || `Teil ${i + 1}`;
    return {
      key: unique(slug(label) || `teil_${i + 1}`, keys),
      label,
      color: g.color ?? PART_COLORS[(i + colorOffset) % PART_COLORS.length],
      object: g.object,
      positions: concat(g.pieces.map((p) => p.positions)),
    };
  });
  // Labels eindeutig machen (z. B. zwei Objekte „Würfel“)
  const seen = new Map<string, number>();
  for (const p of parts) {
    const n = (seen.get(p.label) ?? 0) + 1;
    seen.set(p.label, n);
    if (n > 1) p.label = `${p.label} ${n}`;
  }
  // Druckobjekt-Schlüssel: bei einem Teil pro Objekt der Teilname (dann heißt das Objekt in der 3MF wie das Teil)
  const objectKey = new Map<string, string>();
  for (const o of objects) {
    const own = parts.filter((p) => p.object === o);
    const name = groups.find((g) => g.object === o)!.objectName;
    objectKey.set(o, own.length === 1 ? own[0].key : unique(slug(name) || `objekt_${o}`, keys));
  }
  return parts.map((p) => ({ ...p, object: multiObject ? objectKey.get(p.object)! : "" }));
}

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
};
const vec = (v: number[]) => `[${v.map(num).join(", ")}]`;

/** Begrenzungsrahmen je Druckobjekt: Farbteile eines Objekts bewegen sich gemeinsam. */
function framesOf(parts: ImportPart[]) {
  const frameOf = new Map<string, { min: number[]; max: number[] }>();
  for (const p of parts) {
    const b = bounds(p.positions);
    const f = frameOf.get(p.object);
    if (!f) frameOf.set(p.object, b);
    else
      for (let k = 0; k < 3; k++) {
        f.min[k] = Math.min(f.min[k], b.min[k]);
        f.max[k] = Math.max(f.max[k], b.max[k]);
      }
  }
  return frameOf;
}
const frameLiteral = (f: { min: number[]; max: number[] }) => `[${vec(f.min)}, ${vec(f.max)}]`;

/** Regler für Größe und Lage einer importierten Datei; `prefix` trennt die Regler mehrerer Dateien. */
function placementParams(prefix: string) {
  const n = (s: string) => (prefix ? `${prefix}_${s}` : s);
  return {
    names: ["skalierung", "kippen_x", "kippen_y", "drehen_z", "spiegeln", "unten_abschneiden"].map(n),
    lines: [
      "// Skalierung in Prozent",
      `${n("skalierung")} = 100; // [10:1:400]`,
      "// Kippen um die X-Achse (eine andere Seite nach unten)",
      `${n("kippen_x")} = 0; // [0:0°, 90:90°, 180:180°, 270:270°]`,
      "// Kippen um die Y-Achse",
      `${n("kippen_y")} = 0; // [0:0°, 90:90°, 180:180°, 270:270°]`,
      "// Drehen um die Hochachse in Grad",
      `${n("drehen_z")} = 0; // [0:5:355]`,
      "// Spiegeln",
      `${n("spiegeln")} = "nein"; // [nein:Nicht spiegeln, x:Links-rechts, y:Vorne-hinten]`,
      "// Unten flach abschneiden in mm (für eine ebene Auflage)",
      `${n("unten_abschneiden")} = 0; // [0:0.2:30]`,
    ],
  };
}

const HELPERS_MARK = "module _import_lage(";
/** Gemeinsame Hilfen; stehen einmal im Code, auch wenn mehrere Dateien eingebunden sind. */
const HELPERS = [
  "// Hilfen für importierte Dateien (von der App eingefügt): skalieren (s in %), kippen, drehen, spiegeln und mittig",
  "// auf das Druckbett stellen (Unterseite z = 0). r = Begrenzungsrahmen [min, max] des Netzes in mm, cut = unten abschneiden.",
  'function _imp_spiegel(p, sp) = sp == "x" ? [-p.x, p.y, p.z] : sp == "y" ? [p.x, -p.y, p.z] : p;',
  "function _imp_rx(p, a) = [p.x, p.y * cos(a) - p.z * sin(a), p.y * sin(a) + p.z * cos(a)];",
  "function _imp_ry(p, a) = [p.x * cos(a) + p.z * sin(a), p.y, -p.x * sin(a) + p.z * cos(a)];",
  "function _imp_rz(p, a) = [p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a), p.z];",
  "function _imp_lage(p, s, kx, ky, dz, sp) = s / 100 * _imp_rz(_imp_ry(_imp_rx(_imp_spiegel(p, sp), kx), ky), dz);",
  "",
  "module _imp_gespiegelt(sp) {",
  '  if (sp == "x") mirror([1, 0, 0]) children();',
  '  else if (sp == "y") mirror([0, 1, 0]) children();',
  "  else children();",
  "}",
  "",
  "module _import_lage(r, s, kx, ky, dz, sp, cut) {",
  "  e = [for (x = [r[0].x, r[1].x], y = [r[0].y, r[1].y], z = [r[0].z, r[1].z]) _imp_lage([x, y, z], s, kx, ky, dz, sp)];",
  "  lo = [min([for (p = e) p.x]), min([for (p = e) p.y]), min([for (p = e) p.z])];",
  "  hi = [max([for (p = e) p.x]), max([for (p = e) p.y]), max([for (p = e) p.z])];",
  "  translate([0, 0, -cut]) difference() {",
  "    translate([-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z])",
  "      rotate([kx, ky, dz]) scale(s / 100) _imp_gespiegelt(sp) children();",
  "    if (cut > 0) translate([-1e4, -1e4, -1]) cube([2e4, 2e4, cut + 1]);",
  "  }",
  "}",
];

const partOption = (p: { key: string; label: string; color: string; object: string }) =>
  `${p.key}:${p.label} ${p.color}${p.object ? ` @${p.object}` : ""}`;

/**
 * OpenSCAD-Code für den Import als neues Modell. `parts[i].ref` ist der Dateiname der hochgeladenen Referenz.
 * Bei mehreren Teilen erzeugt er die Teile-Konvention (Farben, ggf. @objekt für getrennte Druckobjekte).
 */
export function importCode(fileName: string, parts: (ImportPart & { ref: string })[]): string {
  const multi = parts.length > 1;
  const frames = [...framesOf(parts).entries()];
  const frameName = (object: string) => (frames.length === 1 ? "rahmen" : `rahmen_${frames.findIndex(([o]) => o === object) + 1}`);
  const all = frames.map(([, f]) => f);
  const size = [0, 1, 2].map((k) => Math.max(...all.map((f) => f.max[k])) - Math.min(...all.map((f) => f.min[k])));
  const safeName = fileName.replace(/["\\\n]/g, "");

  const L: string[] = [
    `// Importiert aus „${safeName}“ (${size.map((n) => n.toFixed(1).replace(".", ",")).join(" × ")} mm).`,
    "// Das Netz selbst ist nicht parametrisch: Größe und Lage stellen die Regler ein. Änderungen wie Löcher,",
    "// Aussparungen, Beschriftung oder Anbauten kommen in die Module unten (oder per Auftrag an Claude).",
    "",
    "/* [Größe und Lage] */",
    ...placementParams("").lines,
    "",
  ];
  if (multi) L.push("/* [Teile] */", "// Welches Teil rendern", `part = "all"; // [all, ${parts.map(partOption).join(", ")}]`, "");
  L.push(
    "/* [Hidden] */",
    "$fa = 2; $fs = 0.4;",
    "// Begrenzungsrahmen der importierten Netze [min, max] in mm – damit das Modell nach Kippen/Drehen auf dem Bett steht",
    ...frames.map(([o, f]) => `${frameName(o)} = ${frameLiteral(f)};`),
    "",
    ...HELPERS,
    "",
    "// Stellt ein importiertes Netz mit den Reglern oben auf das Druckbett.",
    "module auf_druckbett(r) _import_lage(r, skalierung, kippen_x, kippen_y, drehen_z, spiegeln, unten_abschneiden) children();",
    "",
  );
  if (!multi) {
    const p = parts[0];
    L.push(
      "// Das Modell in Druckausrichtung – hier lassen sich Änderungen ergänzen, z. B. difference() { … cylinder(…); }",
      "module modell() {",
      `  auf_druckbett(${frameName(p.object)}) import("${p.ref}", convexity = 6);`,
      "}",
      "",
      "modell();",
    );
  } else {
    L.push("// Die Teile in Druckausrichtung – hier lassen sich Änderungen ergänzen");
    for (const p of parts) L.push(`module teil_${p.key}() auf_druckbett(${frameName(p.object)}) import("${p.ref}", convexity = 6);`);
    L.push("", ...parts.map((p) => `if (part == "all" || part == "${p.key}") teil_${p.key}();`));
  }
  return L.join("\n") + "\n";
}

// --- Datei zu einem bestehenden Modell hinzufügen -------------------------------------------------------------

interface Stmt {
  start: number;
  end: number;
  kind: "use" | "module" | "function" | "assign" | "geometry";
}

/** Anweisungen auf oberster Ebene des OpenSCAD-Codes (Kommentare und Zeichenketten werden übersprungen). */
export function topLevelStatements(src: string): Stmt[] {
  const n = src.length;
  const skip = (j: number) => {
    for (;;) {
      if (j < n && /\s/.test(src[j])) j++;
      else if (src.startsWith("//", j)) {
        const e = src.indexOf("\n", j);
        j = e < 0 ? n : e + 1;
      } else if (src.startsWith("/*", j)) {
        const e = src.indexOf("*/", j + 2);
        j = e < 0 ? n : e + 2;
      } else return j;
    }
  };
  /** Ende der Anweisung ab j: `;` oder schließende `}` auf Ebene 0 – außer es folgt ein `else`. */
  const statementEnd = (j: number) => {
    let depth = 0;
    const endOrElse = (k: number) => {
      const m = skip(k);
      return src.startsWith("else", m) && !/\w/.test(src[m + 4] ?? "") ? -(m + 4) : k;
    };
    while (j < n) {
      const c = src[j];
      if (c === '"') {
        j++;
        while (j < n && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
        j++;
        continue;
      }
      if (src.startsWith("//", j) || src.startsWith("/*", j)) {
        j = skip(j);
        continue;
      }
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]") depth--;
      else if ((c === "}" && --depth === 0) || (c === ";" && depth === 0)) {
        const r = endOrElse(j + 1);
        if (r >= 0) return r;
        j = -r; // nach dem else weiterlesen
        continue;
      }
      if (depth < 0) throw new Error(t("Klammern im Code sind nicht ausgeglichen."));
      j++;
    }
    if (depth !== 0) throw new Error(t("Klammern im Code sind nicht ausgeglichen."));
    return n;
  };
  const out: Stmt[] = [];
  let i = 0;
  for (;;) {
    i = skip(i);
    if (i >= n) break;
    const start = i;
    const head = src.slice(i, i + 200);
    if (/^(include|use)\s*</.test(head)) {
      const e = src.indexOf(">", i);
      i = e < 0 ? n : e + 1;
      out.push({ start, end: i, kind: "use" });
      continue;
    }
    if (src[i] === ";") {
      i++;
      continue;
    }
    const kind: Stmt["kind"] = /^module\b/.test(head)
      ? "module"
      : /^function\b/.test(head)
        ? "function"
        : /^\$?[A-Za-z_]\w*\s*=(?!=)/.test(head)
          ? "assign"
          : "geometry";
    i = statementEnd(i);
    out.push({ start, end: i, kind });
  }
  return out;
}

/** Zeile, vor der neue Regler-Gruppen eingefügt werden: vor „Hidden“ bzw. dem ersten Modul, sonst nach dem letzten Regler. */
function paramInsertLine(lines: string[]) {
  const hidden = lines.findIndex((l) => /^\s*\/\*\s*\[\s*hidden\s*\]\s*\*\/\s*$/i.test(l));
  const firstDef = lines.findIndex((l) => /^\s*(module|function)\s/.test(l));
  const cands = [hidden, firstDef].filter((x) => x >= 0);
  if (cands.length) return { at: Math.min(...cands), reopen: false };
  const params = parseParams(lines.join("\n"));
  return params.length ? { at: params[params.length - 1].line + 1, reopen: false } : { at: 0, reopen: true };
}

/**
 * Baut eine weitere Datei als eigenes Druckobjekt in vorhandenen Code ein. Hat der Code noch keine Teile, wird das
 * bisherige Modell zum Teil „modell“ (Geometrie-Anweisungen werden mit `if (part …)` umschlossen). Die App verteilt
 * die Druckobjekte danach selbst auf eine oder mehrere Platten.
 */
export function addImportToCode(code: string, opts: { fileName: string; modelTitle: string; parts: (ImportPart & { ref: string })[] }): string {
  const params = parseParams(code);
  const defs = parseParts(code);
  const taken = new Set<string>(["all", ...params.map((p) => p.name), ...defs.map((d) => d.name), ...defs.map((d) => d.object).filter(Boolean)]);
  // Neue Teile bekommen Module „teil_<name>“ – vorhandene Module dieses Namens nicht überschreiben
  for (const m of code.matchAll(/\bmodule\s+teil_(\w+)/g)) taken.add(m[1]);

  const title = titleFromFile(opts.fileName);
  const base = slug(title).slice(0, 20) || "datei";
  let prefix = /^[a-z_]/.test(base) ? base : `imp_${base}`;
  for (let i = 2; placementParams(prefix).names.some((x) => taken.has(x)); i++) prefix = `${base}_${i}`;
  const placement = placementParams(prefix);
  // Gruppenname der Regler, bei mehrfach hinzugefügter Datei mit Nummer („Halter 2“)
  const groupLabel = `${cleanLabel(title) || prefix}${prefix.startsWith(`${base}_`) ? ` ${prefix.slice(base.length + 1)}` : ""}`;
  placement.names.forEach((x) => taken.add(x));

  // Neue Teile: eindeutige Namen; jedes gehört zu einem eigenen Druckobjekt (Farbteile eines Objekts gemeinsam)
  const single = opts.parts.length === 1;
  const objKey = new Map<string, string>();
  const newParts = opts.parts.map((p) => {
    const label = single ? cleanLabel(title) || p.label : p.label;
    const key = unique(slug(label) || "datei", taken);
    return { ...p, label, key, origKey: p.key };
  });
  for (const p of newParts) {
    const siblings = opts.parts.filter((x) => x.object === p.object).length;
    if (!objKey.has(p.object)) objKey.set(p.object, siblings === 1 ? p.key : unique(p.object || prefix, taken));
  }
  for (const p of newParts) p.object = objKey.get(p.object)!;

  let src = code;
  let partsLine: string | null = null;
  if (defs.length) {
    // Teile-Liste erweitern; bisher ungruppierte Teile bilden zusammen ein Objekt (sonst würde jedes eins für sich)
    const partParam = params.find((p) => p.name === "part")!;
    const lines = src.split(/\r?\n/);
    const line = lines[partParam.line];
    const ann = line.lastIndexOf("[");
    const close = line.lastIndexOf("]");
    if (ann < 0 || close < ann) throw new Error(t("Die Teile-Liste (part) hat ein unbekanntes Format."));
    const tagged = /@[A-Za-z0-9_-]/.test(line.slice(ann));
    const own = tagged ? "" : unique("modell", taken);
    const items = line
      .slice(ann + 1, close)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s === "all" || !own || /@/.test(s) ? s : `${s}${s.includes(":") ? "" : `:${s}`} @${own}`));
    lines[partParam.line] = `${line.slice(0, ann)}[${[...items, ...newParts.map(partOption)].join(", ")}]${line.slice(close + 1)}`;
    src = lines.join("\n");
  } else {
    // Bisheriges Modell zum Teil machen
    const own = unique("modell", taken);
    const stmts = topLevelStatements(src).filter((s) => s.kind === "geometry");
    if (!stmts.length) throw new Error(t("Im Code wurde kein Modell-Aufruf gefunden."));
    for (const s of [...stmts].reverse())
      src = `${src.slice(0, s.start)}if (part == "all" || part == "${own}") { ${src.slice(s.start, s.end)} }${src.slice(s.end)}`;
    const label = cleanLabel(opts.modelTitle) || "Modell";
    partsLine = `part = "all"; // [all, ${own}:${label} @${own}, ${newParts.map(partOption).join(", ")}]`;
  }

  // Regler einfügen
  const lines = src.split(/\r?\n/);
  const { at, reopen } = paramInsertLine(lines);
  const block = [
    ...(partsLine ? ["/* [Teile] */", "// Welches Teil rendern", partsLine, ""] : []),
    `/* [Datei: ${groupLabel}] */`,
    ...placement.lines,
    "",
    ...(reopen ? ["/* [Parameter] */"] : []),
  ];
  lines.splice(at, 0, ...block);
  src = lines.join("\n").replace(/\s*$/, "\n");

  // Hilfen, Module und Aufrufe anhängen
  const [s, kx, ky, dz, sp, cut] = placement.names;
  const frames = framesOf(newParts);
  const add = ["", `// Hinzugefügt aus „${opts.fileName.replace(/["\\\n]/g, "")}“ – Größe und Lage über die Regler „${groupLabel}“`];
  for (const p of newParts)
    add.push(
      `module teil_${p.key}() _import_lage(${frameLiteral(frames.get(p.object)!)}, ${s}, ${kx}, ${ky}, ${dz}, ${sp}, ${cut}) import("${p.ref}", convexity = 6);`,
    );
  add.push("", ...newParts.map((p) => `if (part == "all" || part == "${p.key}") teil_${p.key}();`));
  if (!src.includes(HELPERS_MARK)) add.push("", ...HELPERS);
  return src + add.join("\n") + "\n";
}

/** Titelvorschlag aus dem Dateinamen: „wand_halter-v2.3mf“ → „Wand halter v2“. */
export const titleFromFile = (name: string) => {
  const title = name.replace(/\.(stl|3mf)$/i, "").replace(/[_]+/g, " ").replace(/\s*-\s*/g, " ").replace(/\s+/g, " ").trim();
  return (title.charAt(0).toUpperCase() + title.slice(1)).slice(0, 120) || t("Importiertes Modell");
};
