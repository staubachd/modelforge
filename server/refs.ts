import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { db } from "./db.js";
import { addMessage, getProject, projectDir } from "./projects.js";
import { isJobRunning, notify } from "./agent.js";

export const REF_IMAGE_VIEWS = ["Schrägansicht vorne rechts", "Schrägansicht hinten links", "Draufsicht (von oben)", "Vorderansicht"];

export interface RefRow {
  id: number;
  project_id: number;
  name: string;
  original_name: string;
  origin: "eigen" | "fremd";
  stats_json: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: number;
}

export const refDir = (folder: string) => path.join(projectDir(folder), "referenzen");

/** Fotos liegen als JPEG vor (nur zum Ansehen); SVG-Grafiken im Original (2D, per import() einbindbar); alles andere ist ein STL-Netz. */
export const isPhoto = (name: string) => /\.jpg$/i.test(name);
export const isVector = (name: string) => /\.svg$/i.test(name);
const MAX_SVG_BYTES = 10 * 1024 * 1024;

export function refDto(r: RefRow) {
  return {
    id: r.id,
    name: r.name,
    originalName: r.original_name,
    origin: r.origin,
    kind: isPhoto(r.name) ? "foto" : isVector(r.name) ? "vektor" : "modell",
    stats: r.stats_json ? JSON.parse(r.stats_json) : null,
    createdBy: r.created_by_name ?? null,
    createdAt: Number(r.created_at),
  };
}

export async function projectRefs(projectId: number) {
  return db.all<RefRow>(
    `SELECT r.*, u.name AS created_by_name FROM refs r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.project_id = ? ORDER BY r.id`,
    [projectId],
  );
}

/** Dateiname für import(): klein, ohne Umlaute/Sonderzeichen, Endung .stl (Fotos: .jpg, Vektorgrafiken: .svg). */
export function safeRefName(raw: string, ext = ".stl") {
  const base = raw
    .replace(/\.(stl|3mf|svg|jpe?g|png|webp|gif|heic)$/i, "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return `${base || "referenz"}${ext}`;
}

export async function readRefImages(projectId: number, name: string) {
  const p = await getProject(projectId);
  const ref = await db.get<RefRow>("SELECT * FROM refs WHERE project_id = ? AND name = ?", [projectId, name]);
  if (!p || !ref) return null;
  if (isPhoto(ref.name)) {
    const f = path.join(refDir(p.folder), ref.name);
    return { ref, images: fs.existsSync(f) ? [fs.readFileSync(f).toString("base64")] : [] };
  }
  const images = REF_IMAGE_VIEWS.map((_, i) => path.join(refDir(p.folder), `${ref.name}.${i + 1}.png`))
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f).toString("base64"));
  return { ref, images };
}

export function registerRefRoutes(app: FastifyInstance) {
  app.post<{
    Params: { id: string };
    Body: {
      name: string;
      originalName: string;
      origin: string;
      stl?: string;
      gz?: boolean;
      photo?: string; // base64 JPEG, im Browser verkleinert
      svg?: string; // SVG-Quelltext (Original)
      stats: unknown;
      images?: string[];
    };
  }>("/api/projects/:id/refs", async (req, reply) => {
    const projectId = Number(req.params.id);
    const p = await getProject(projectId);
    if (!p) return reply.code(404).send({ error: "Projekt nicht gefunden" });
    const b = req.body;
    if (!b?.stl && !b?.photo && !b?.svg) return reply.code(400).send({ error: "Datei fehlt" });
    if (b.svg && (Buffer.byteLength(b.svg) > MAX_SVG_BYTES || !/<svg[\s>]/i.test(b.svg)))
      return reply.code(400).send({ error: "Keine gültige SVG-Datei (höchstens 10 MB)." });
    const origin = b.origin === "fremd" ? "fremd" : "eigen";
    const ext = b.photo ? ".jpg" : b.svg ? ".svg" : ".stl";

    // Eindeutigen Namen im Projekt finden (halter.stl, halter_2.stl, …)
    const wanted = safeRefName(b.name || b.originalName || "referenz", ext);
    const taken = new Set((await projectRefs(projectId)).map((r) => r.name));
    let name = wanted;
    for (let i = 2; taken.has(name); i++) name = `${wanted.slice(0, -ext.length)}_${i}${ext}`;

    const dir = refDir(p.folder);
    fs.mkdirSync(dir, { recursive: true });
    if (b.photo) fs.writeFileSync(path.join(dir, name), Buffer.from(b.photo, "base64"));
    else {
      if (b.svg) fs.writeFileSync(path.join(dir, name), b.svg, "utf8");
      else {
        const raw = Buffer.from(b.stl!, "base64");
        fs.writeFileSync(path.join(dir, name), b.gz ? gunzipSync(raw) : raw);
      }
      (b.images ?? []).slice(0, REF_IMAGE_VIEWS.length).forEach((img, i) =>
        fs.writeFileSync(path.join(dir, `${name}.${i + 1}.png`), Buffer.from(img, "base64")),
      );
    }
    const r = await db.run(
      "INSERT INTO refs (project_id, name, original_name, origin, stats_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [projectId, name, String(b.originalName ?? name).slice(0, 255), origin, JSON.stringify(b.stats ?? null), req.user!.id, Date.now()],
    );
    await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [Date.now(), projectId]);
    const row = (await projectRefs(projectId)).find((x) => x.id === r.insertId)!;
    const text = `${b.photo ? "Foto" : b.svg ? "SVG-Grafik" : "Datei"} hochgeladen: ${b.originalName} → ${name}${origin === "fremd" ? " (fremd – nur privat)" : ""}`;
    await addMessage(projectId, "event", text);
    notify(projectId, { type: "event", text });
    notify(projectId, { type: "refs" });
    return refDto(row);
  });

  app.get<{ Params: { id: string; kind: string } }>("/api/refs/:id/:kind", async (req, reply) => {
    const ref = await db.get<RefRow>("SELECT * FROM refs WHERE id = ?", [Number(req.params.id)]);
    const p = ref && (await getProject(ref.project_id));
    if (!ref || !p) return reply.code(404).send({ error: "Datei nicht gefunden" });
    const kind = req.params.kind;
    const photo = isPhoto(ref.name);
    // Bei Fotos liefern "stl" (Download) und "1" (Vorschau) beide das JPEG selbst.
    const original = kind === "stl" || (photo && kind === "1");
    const file = path.join(refDir(p.folder), original ? ref.name : `${ref.name}.${Number(kind) || 1}.png`);
    if (!fs.existsSync(file)) return reply.code(404).send();
    if (kind === "stl") reply.header("Content-Disposition", `attachment; filename="${ref.name}"`);
    // Hochgeladene SVGs nie als Dokument mit Skripten ausführen lassen
    if (isVector(ref.name) && kind === "stl") reply.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.type(
      photo && original ? "image/jpeg" : kind === "stl" ? (isVector(ref.name) ? "image/svg+xml" : "model/stl") : "image/png",
    );
    return fs.readFileSync(file);
  });

  app.delete<{ Params: { id: string } }>("/api/refs/:id", async (req, reply) => {
    const ref = await db.get<RefRow>("SELECT * FROM refs WHERE id = ?", [Number(req.params.id)]);
    const p = ref && (await getProject(ref.project_id));
    if (!ref || !p) return reply.code(404).send({ error: "Datei nicht gefunden" });
    if (isJobRunning(ref.project_id)) return reply.code(409).send({ error: "Claude arbeitet gerade an diesem Modell – erst abbrechen." });
    await db.run("DELETE FROM refs WHERE id = ?", [ref.id]);
    for (const f of fs.readdirSync(refDir(p.folder)).filter((f) => f === ref.name || f.startsWith(`${ref.name}.`)))
      fs.rmSync(path.join(refDir(p.folder), f), { force: true });
    notify(ref.project_id, { type: "refs" });
    return { ok: true };
  });
}
