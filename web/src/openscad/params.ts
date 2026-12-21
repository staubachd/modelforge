// Liest Parameter im OpenSCAD-Customizer-Format aus dem Code und schreibt geänderte Werte zurück.
//   /* [Gruppe] */
//   // Beschreibung
//   name = 10; // [0:1:100]   oder  // [a, b:Label, c]

export type ParamValue = number | string | boolean;

export interface Param {
  name: string;
  value: ParamValue;
  type: "number" | "string" | "boolean";
  group: string;
  description: string;
  range?: { min: number; max: number; step?: number };
  options?: { value: ParamValue; label: string }[];
  line: number;
}

export interface PartDef {
  name: string;
  label: string;
  color?: string;
  /** Druckobjekt, zu dem das Teil gehört ("" = alle Teile bilden ein gemeinsames Objekt). */
  object: string;
}

const ASSIGN = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*;\s*(?:\/\/\s*(.*))?$/;

function parseLiteral(src: string): ParamValue | undefined {
  const s = src.trim();
  if (s === "true" || s === "false") return s === "true";
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(s)) return Number(s);
  const m = s.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (m) return m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  return undefined; // Ausdrücke, Vektoren usw. sind keine Regler
}

function parseAnnotation(ann: string, p: Param) {
  const m = ann.match(/^\[(.*)\]\s*$/);
  if (!m) return;
  const body = m[1].trim();
  const nums = body.split(":").map((x) => x.trim());
  if (p.type === "number" && nums.length >= 2 && nums.length <= 3 && nums.every((n) => /^-?\d+(\.\d+)?$/.test(n))) {
    const [a, b, c] = nums.map(Number);
    p.range = nums.length === 2 ? { min: a, max: b } : { min: a, step: b, max: c };
    return;
  }
  if (p.type === "number" && /^-?\d+(\.\d+)?$/.test(body)) {
    p.range = { min: 0, max: Number(body) };
    return;
  }
  p.options = body.split(",").map((opt) => {
    const [v, ...label] = opt.split(":");
    const raw = v.trim().replace(/^"|"$/g, "");
    const value: ParamValue = p.type === "number" ? Number(raw) : raw;
    return { value, label: (label.join(":").trim() || raw).trim() };
  });
}

export function parseParams(code: string): Param[] {
  const lines = code.split(/\r?\n/);
  const params: Param[] = [];
  let group = "Parameter";
  let pendingDesc = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    // Customizer liest nur bis zum ersten Modul / zur ersten Funktion.
    if (/^(module|function)\s/.test(trimmed)) break;
    const g = trimmed.match(/^\/\*\s*\[(.+?)\]\s*\*\/$/);
    if (g) {
      group = g[1].trim();
      pendingDesc = "";
      continue;
    }
    if (trimmed.startsWith("//")) {
      pendingDesc = trimmed.replace(/^\/\/\s*/, "");
      continue;
    }
    const a = line.match(ASSIGN);
    if (a && !a[1].startsWith("$") && group.toLowerCase() !== "hidden") {
      const value = parseLiteral(a[2]);
      if (value !== undefined) {
        const p: Param = {
          name: a[1],
          value,
          type: typeof value as Param["type"],
          group,
          description: pendingDesc,
          line: i,
        };
        if (a[3]) parseAnnotation(a[3], p);
        params.push(p);
      }
    }
    if (trimmed) pendingDesc = "";
  }
  return params;
}

function literal(v: ParamValue): string {
  if (typeof v === "string") return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return String(v);
}

/** Ersetzt den Wert einer Parameterzeile im Code, Kommentar/Annotation bleiben erhalten. */
export function setParam(code: string, p: Param, value: ParamValue): string {
  const lines = code.split(/\r?\n/);
  const line = lines[p.line];
  const a = line?.match(ASSIGN);
  if (!a || a[1] !== p.name) return code;
  const eq = line.indexOf("=");
  const semi = line.indexOf(";", eq);
  lines[p.line] = line.slice(0, eq + 1) + " " + literal(value) + line.slice(semi);
  return lines.join("\n");
}

const COLOR_TAG = /#[0-9a-fA-F]{6}\b/;
const OBJECT_TAG = /(?:^|\s)@([A-Za-z0-9_-]+)/;

/**
 * Teile-Definition nach Konvention: part = "all"; // [all, koerper:Körper #2B2B2B, schrift:Schrift]
 * Mit „@objekt“ werden Teile getrennten Druckobjekten zugeordnet:
 *   // [all, dose:Dose @dose, deckel:Deckel @deckel, schrift:Schrift #F5F5F5 @deckel]
 * Ohne @ bilden alle Teile ein gemeinsames (mehrfarbiges) Objekt. Sobald ein Teil ein @ trägt,
 * ist jedes Teil ohne @ ein eigenes Objekt.
 */
export function parseParts(code: string): PartDef[] {
  const p = parseParams(code).find((x) => x.name === "part" && x.options && x.options.length > 1);
  if (!p || String(p.options![0].value) !== "all") return [];
  const opts = p.options!.slice(1);
  const grouped = opts.some((o) => OBJECT_TAG.test(o.label));
  return opts.map((o) => {
    const name = String(o.value);
    const label = o.label.replace(COLOR_TAG, "").replace(OBJECT_TAG, "").trim() || name;
    const object = grouped ? (o.label.match(OBJECT_TAG)?.[1] ?? name) : "";
    return { name, label, color: o.label.match(COLOR_TAG)?.[0], object };
  });
}
