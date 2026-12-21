// Prüft die Übersetzung der Oberfläche: `npm run i18n:check` (mit --json=datei zusätzlich als Liste).
// - Jeder Text aus t()/tn()/rich() und jede Vorlage aus i18n/stored.ts braucht einen rumänischen Eintrag mit denselben Platzhaltern.
// - Die OpenSCAD-Vorlagen der Werkzeuge werden in allen Spielarten erzeugt; jede Gruppe, Beschreibung und Option muss übersetzt sein.
// - Meldungen des Servers (error: "…") und deutsche Texte im Quellcode ohne t() fallen ebenfalls auf.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "web/src");
const problems = [];
const report = (kind, text, where = "") => problems.push({ kind, text, where });

const list = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const rel = (f) => path.relative(root, f).replaceAll("\\", "/");

// --- Schlüssel aus dem Quellcode ---
const used = new Map(); // Text → Fundstelle
const plural = new Set(); // Texte, deren Mehrzahlform gebraucht wird
const labels = new Map(); // label: "…" ohne t() – läuft beim Anzeigen durch tx()
const need = (text, where) => used.has(text) || used.set(text, where);

/** Alle Texte, die ein Ausdruck annehmen kann ("a", bedingung ? "a" : "b"); null = nicht statisch. */
const texts = (n) => {
  if (n?.type === "Literal" && typeof n.value === "string") return [n.value];
  if (n?.type === "TemplateLiteral" && !n.expressions.length) return [n.quasis[0].value.cooked];
  if (n?.type === "ConditionalExpression") {
    const both = [texts(n.consequent), texts(n.alternate)];
    return both.every(Boolean) ? both.flat() : null;
  }
  return null;
};

// Diese Texte bleiben absichtlich deutsch im Code: Sie werden gespeichert oder verglichen und erst beim Anzeigen übersetzt (tx).
const KEEP = [/_NOTE$/, /^(note|label)$/];
const SKIP_FILES = /openscad\/(snapshot|render|worker|fonts|paramProbe|export|params)\.ts$|components\/Logo\.tsx$/;
const german = (s) => (/[äöüßÄÖÜ]/.test(s) && /^\s*[^a-zäöü]|\S\s+\S/.test(s)) || /\b(und|oder|der|die|das|nicht|kein|mit|für|wird|ist|bitte)\b/i.test(s) || /\b(Farben|Modelle|Dateien|Exporte|Bilder|Teile)\b/.test(s);

for (const file of list(web).filter((f) => /\.tsx?$/.test(f) && !rel(f).includes("/i18n/"))) {
  const src = fs.readFileSync(file, "utf8");
  const at = (n) => `${rel(file)}:${src.slice(0, n.start).split("\n").length}`;
  const leftover = (n, s) => !keysOnly && !SKIP_FILES.test(rel(file)) && german(s) && !/[;{}<>]|\/\/|\/\*/.test(s) && report("ohne t()", s.trim().replace(/\s+/g, " "), at(n));
  let keysOnly = false;
  const KEYS_ONLY = [];
  const walk = (n, name) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, name));
    if (!n.type || n.type === "ImportDeclaration" || /^TS(Type|Interface|Literal|Union)/.test(n.type)) return;
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && ["t", "tn", "rich"].includes(n.callee.name)) {
      const keys = n.callee.name === "tn" ? n.arguments.slice(1, 3) : n.arguments.slice(0, 1);
      keys.forEach((k, i) => {
        const found = texts(k);
        if (!found) return report("nicht prüfbar", src.slice(n.start, n.end).slice(0, 100), at(n));
        found.forEach((s) => (need(s, at(n)), n.callee.name === "tn" && i === 1 && plural.add(s)));
      });
      return n.arguments.filter((a) => !keys.includes(a)).forEach((a) => walk(a));
    }
    // Vorlagen für OpenSCAD-Code prüft der Abschnitt mit den Werkzeugen, Vergleiche und Konsolenausgaben sieht niemand.
    if (n.type === "FunctionDeclaration" && /(Code|Spec|Params)$/.test(n.id?.name ?? "")) return KEYS_ONLY.push(n.body);
    if (n.type === "BinaryExpression" && /^[!=]==?$/.test(n.operator)) return;
    if (n.type === "CallExpression" && /^console\./.test(src.slice(n.callee.start, n.callee.end))) return;
    if (n.type === "VariableDeclarator") return walk(n.init, n.id.name);
    if (n.type === "Property" && n.key.name === "label" && !SKIP_FILES.test(rel(file))) (texts(n.value) ?? []).forEach((s) => labels.set(s, at(n)));
    if (n.type === "Property") return walk(n.value, n.key.name ?? n.key.value);
    if (n.type === "JSXAttribute") return walk(n.value, n.name.name === "label" ? "" : n.name.name);
    if (name === undefined || !KEEP.some((k) => k.test(name))) {
      if (n.type === "JSXText" || (n.type === "Literal" && typeof n.value === "string")) leftover(n, n.value);
      if (n.type === "TemplateLiteral") n.quasis.forEach((q) => leftover(q, q.value.cooked));
    }
    for (const [k, v] of Object.entries(n)) if (!["type", "start", "end", "typeAnnotation", "typeArguments", "returnType"].includes(k)) walk(v, name);
  };
  const ast = parseAst(src, { lang: file.endsWith("x") ? "tsx" : "ts" });
  walk(ast.body);
  keysOnly = true;
  while (KEYS_ONLY.length) walk(KEYS_ONLY.pop());
}

// --- Wörterbuch und Werkzeuge über Vite laden (löst Schriften und JSX auf) ---
const vite = await createServer({ root: path.join(root, "web"), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
const load = (f) => vite.ssrLoadModule(path.join(web, f));
const { ro } = await load("i18n/ro.ts");
const { STORED } = await load("i18n/stored.ts");
const i18n = await load("i18n/index.ts");
const { parseParams, parseParts } = await load("openscad/params.ts");
for (const s of STORED) need(s, "web/src/i18n/stored.ts");

/** Text, der im Betrieb durch tx() läuft. */
i18n.setLangForCheck("ro");
const shown = new Set();
const NEUTRAL = /^([\d\s.,°×/–+%-]*(mm)?|SCAD|ZIP|Iso)$/;
const viaTx = (text, where) => {
  if (!text || shown.has(text)) return;
  shown.add(text);
  if (NEUTRAL.test(text) || STORED.includes(text) || used.has(text)) return;
  if (i18n.tx(text) === text && !(text in ro)) report("tx fehlt", text, where);
};
for (const [s, where] of labels) viaTx(s, where);
const fonts = new Set((await load("openscad/bundledFonts.ts")).BUNDLED_FONTS.map((f) => f.family));
const scad = (code, where) => {
  const params = parseParams(code);
  if (!params.length) report("keine Regler", where);
  for (const p of params) {
    viaTx(p.group, where);
    if (p.name !== "part") viaTx(p.description, `${where} ${p.name}`);
    for (const o of p.options ?? []) {
      const label = o.label.replace(/#[0-9a-fA-F]{6}\b/, "").trim();
      if (p.name !== "part" && !fonts.has(label) && !/^DejaVu/.test(label)) viaTx(label, `${where} ${p.name}`);
    }
  }
  for (const p of parseParts(code)) viaTx(p.label, `${where} Teil`);
};

const BED = [256, 256, 256];
const v = (s, patch) => ({ ...s, values: { ...s.values, ...patch } });
{
  const m = await load("tools/cardInsert.ts");
  for (const patch of [{}, { token_anzahl: 3, deckel: true }, { deckel: true }, { griff: "keine" }]) scad(m.cardInsertCode(v(m.DEFAULT_SETTINGS, patch)), "cardInsert");
  const g = await load("tools/gridfinity.ts");
  for (const mode of ["behaelter", "grundplatte"])
    for (const patch of [{}, { schublade_breite: 600, schublade_tiefe: 500 }]) {
      const s = { ...g.DEFAULT_SETTINGS, mode, values: { ...g.DEFAULTS[mode], ...patch } };
      scad(g.gridCode(s, g.gridLayout(s, BED)), `gridfinity ${mode}`);
    }
  const l = await load("tools/lightSign.ts");
  for (const form of ["umriss", "rechteck"]) for (const stil of ["leuchtschrift", "schattenschrift"]) scad(l.lightSignCode(v(l.DEFAULT_SETTINGS, { form, stil })), "lightSign");
  const li = await load("tools/lithophane.ts");
  for (const form of ["flach", "gebogen", "zylinder"]) {
    const s = { ...li.DEFAULT_SETTINGS, form };
    scad(li.lithoParamSpec(s), `lithophane ${form}`);
    scad(li.lithoProjectCode(s, li.lithoLayout(s, { width: 800, height: 600 }), "a.stl", "a.jpg", "#F2F2F2"), `lithophane ${form} Projekt`);
  }
  const n3 = await load("tools/name3d.ts");
  scad(n3.name3dCode(n3.DEFAULT_SETTINGS), "name3d");
  const ns = await load("tools/nameSign.ts");
  for (const mode of ["mehrfarbig", "einleger"]) scad(ns.nameSignCode({ ...ns.DEFAULT_SETTINGS, mode }), `nameSign ${mode}`);
  const oc = await load("tools/occasion.ts");
  for (const product of Object.keys(oc.PRODUCTS))
    for (const linien of ["erhaben", "vertieft", "keine"]) scad(oc.occasionCode({ ...v(oc.DEFAULT_SETTINGS, { ...oc.PRODUCT_VALUES[product], linien, text_inhalt: "Ana" }), product }), `occasion ${product}`);
  const st = await load("tools/sortTray.ts");
  for (const breite of [200, 700]) {
    const s = v(st.DEFAULT_SETTINGS, { breite, tiefe: breite });
    scad(st.sortTrayCode(s, st.trayLayout(s, BED)), "sortTray");
  }
  const ti = await load("tools/textIllusion.ts");
  scad(ti.illusionCode(ti.DEFAULT_SETTINGS), "textIllusion");
  const w = await load("tools/windlicht.ts");
  scad(w.windlichtCode(w.DEFAULT_SETTINGS), "windlicht");
  const im = await load("tools/importModel.ts");
  const part = (key, object) => ({ key, label: key, color: "#9AA4AF", object, ref: `${key}.stl`, positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 5]) });
  const plain = im.importCode("Datei.stl", [part("a", "")]);
  const labels = (code) => code.replace(/\b(a|b|c):(a|b|c)\b/g, "$1:Modell");
  scad(labels(plain), "importModel");
  scad(labels(im.importCode("Datei.3mf", [part("a", "a"), part("b", "b")])), "importModel mehrteilig");
  scad(labels(im.addImportToCode(plain, { fileName: "Datei.stl", modelTitle: "Modell", parts: [part("c", "c")] })), "importModel hinzugefügt");
  for (const mod of [m, g, st]) for (const c of Object.keys(mod.COLORS)) viaTx(c, "COLORS");
}
await vite.close();

// --- Meldungen des Servers ---
for (const file of list(path.join(root, "server")).filter((f) => f.endsWith(".ts") && !f.includes("scripts"))) {
  const src = fs.readFileSync(file, "utf8");
  for (const m of src.matchAll(/(?:error:|status:|setStatus\(projectId,|new Error\()\s*(?:"([^"]+)"|`([^`]+)`)/g)) {
    const text = m[1] ?? m[2].replace(/\$\{[^}]*\}/g, "XX");
    if (/ |[ÄÖÜäöüß]/.test(text) && !/^XX$/.test(text)) viaTx(text, rel(file));
  }
}

// --- Abgleich ---
const names = (s) => [...new Set([...s.matchAll(/\{(\w+)\}|<(b|em|code)>/g)].map((m) => m[1] ?? `<${m[2]}>`))].sort().join(" ");
for (const [text, where] of used) {
  if (!Object.hasOwn(ro, text)) {
    report("fehlt", text, where);
    continue;
  }
  for (const s of [ro[text]].flat()) if (names(s) !== names(text)) report("Platzhalter", `${text} → ${s}`, where);
  if (plural.has(text) && typeof ro[text] === "string") report("Mehrzahl fehlt", text, where);
}
for (const text of Object.keys(ro)) if (!used.has(text) && !shown.has(text)) report("überflüssig", text);

const json = process.argv.find((a) => a.startsWith("--json="));
if (json) fs.writeFileSync(json.slice(7), JSON.stringify({ problems, keys: [...used].map(([text, where]) => ({ text, where, plural: plural.has(text) })) }, null, 1));
else for (const p of problems) console.log(`${p.kind}: ${JSON.stringify(p.text)}${p.where ? `  (${p.where})` : ""}`);
console.log(problems.length ? `${problems.length} Auffälligkeiten` : `Übersetzung vollständig: ${used.size + shown.size} Texte geprüft.`);
process.exit(problems.length ? 1 : 0);
