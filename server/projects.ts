import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { db } from "./db.js";
import { projectUsage } from "./usage.js";
import { projectRefs, refDto } from "./refs.js";
import { isJobRunning } from "./agent.js";
import { deleteSession } from "@anthropic-ai/claude-agent-sdk";

export const STATUSES = ["entwurf", "testdruck", "freigegeben", "verkauf", "archiv"] as const;

export interface PartInput {
  name: string;
  label?: string;
  color?: string;
  stl: string; // base64, binäres STL
  gz?: boolean; // stl ist gzip-komprimiert
}

export interface VersionInput {
  code: string;
  stats: unknown;
  parts: PartInput[];
  thumbnail?: string; // base64 PNG/JPEG ohne data:-Präfix
  source: "claude" | "manuell";
  note?: string;
  userId?: number | null;
}

export interface VersionRow {
  id: number;
  project_id: number;
  nr: number;
  scad_code: string;
  stats_json: string | null;
  parts_json: string | null;
  source: string;
  note: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: number;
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
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "modell";

const pad = (n: number) => String(n).padStart(3, "0");

export function projectDir(folder: string) {
  return path.join(config.dataDir, "projekte", folder);
}

function versionFile(folder: string, nr: number, suffix: string) {
  return path.join(projectDir(folder), `v${pad(nr)}${suffix}`);
}

/** So viele neueste Versionen behalten ihre STL-/3MF-Dateien; ältere nur Code und Vorschaubild. */
export const KEEP_MODEL_FILES = 3;

/**
 * Entfernt STL- und 3MF-Dateien älterer Versionen. Die App liest sie nie (gerendert und exportiert
 * wird im Browser aus dem Code) – sie dienen nur dem direkten Öffnen über die NAS-Freigabe.
 * Gibt die freigegebenen Bytes zurück.
 */
export async function pruneVersionFiles(projectId: number, folder: string): Promise<number> {
  const rows = await db.all<{ nr: number }>(
    `SELECT nr FROM versions WHERE project_id = ? ORDER BY nr DESC LIMIT ${KEEP_MODEL_FILES}`,
    [projectId],
  );
  if (rows.length < KEEP_MODEL_FILES) return 0;
  const oldestKept = Math.min(...rows.map((r) => Number(r.nr)));
  const dir = projectDir(folder);
  let freed = 0;
  for (const name of await fs.promises.readdir(dir).catch(() => [] as string[])) {
    // v001.stl, v001-deckel.stl, Titel-v001.3mf
    const m = name.match(/^v(\d{3,})(?:-.*)?\.stl$/i) ?? name.match(/-v(\d{3,})\.3mf$/i);
    if (!m || Number(m[1]) >= oldestKept) continue;
    const file = path.join(dir, name);
    freed += (await fs.promises.stat(file).catch(() => null))?.size ?? 0;
    await fs.promises.rm(file, { force: true });
  }
  return freed;
}

export async function getProject(id: number) {
  return db.get<any>("SELECT * FROM projects WHERE id = ?", [id]);
}

export function versionDto(v: VersionRow) {
  return {
    id: v.id,
    nr: v.nr,
    code: v.scad_code,
    stats: v.stats_json ? JSON.parse(v.stats_json) : null,
    parts: v.parts_json ? JSON.parse(v.parts_json) : [],
    source: v.source,
    note: v.note,
    createdBy: v.created_by_name ?? null,
    createdAt: Number(v.created_at),
  };
}

// Versionsanlage pro Projekt nacheinander, damit Claude und ein manuelles Speichern nicht dieselbe Nummer bekommen.
const versionLocks = new Map<number, Promise<unknown>>();

export function createVersion(projectId: number, input: VersionInput) {
  const prev = versionLocks.get(projectId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => insertVersion(projectId, input));
  versionLocks.set(projectId, next);
  void next.finally(() => versionLocks.get(projectId) === next && versionLocks.delete(projectId)).catch(() => undefined);
  return next;
}

async function insertVersion(projectId: number, input: VersionInput) {
  const project = await getProject(projectId);
  if (!project) throw new Error("Projekt nicht gefunden");
  const last = await db.get<{ nr: number }>("SELECT MAX(nr) AS nr FROM versions WHERE project_id = ?", [projectId]);
  const nr = Number(last?.nr ?? 0) + 1;
  const dir = projectDir(project.folder);
  fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(versionFile(project.folder, nr, ".scad"), input.code, "utf8");
  const stls = input.parts.map((p) => {
    const raw = Buffer.from(p.stl, "base64");
    return p.gz ? gunzipSync(raw) : raw;
  });
  if (input.parts.length > 1)
    input.parts.forEach((p, i) => fs.writeFileSync(versionFile(project.folder, nr, `-${slug(p.name)}.stl`), stls[i]));
  fs.writeFileSync(versionFile(project.folder, nr, ".stl"), mergeStl(stls));
  if (input.thumbnail) fs.writeFileSync(versionFile(project.folder, nr, ".png"), Buffer.from(input.thumbnail, "base64"));

  const parts = input.parts.map((p) => ({ name: p.name, label: p.label ?? p.name, color: p.color ?? null }));
  const now = Date.now();
  const r = await db.run(
    `INSERT INTO versions (project_id, nr, scad_code, stats_json, parts_json, source, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [projectId, nr, input.code, JSON.stringify(input.stats ?? null), JSON.stringify(parts), input.source, input.note ?? null, input.userId ?? null, now],
  );
  await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [now, projectId]);
  await pruneVersionFiles(projectId, project.folder).catch((e) => console.warn("Alte Versionsdateien nicht entfernt:", e));
  const row = await getVersion(r.insertId);
  return versionDto(row!);
}

export async function getVersion(id: number) {
  return db.get<VersionRow>(
    `SELECT v.*, u.name AS created_by_name FROM versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.id = ?`,
    [id],
  );
}

export async function addMessage(projectId: number, role: string, content: string, userId?: number | null, versionId?: number | null) {
  const r = await db.run(
    "INSERT INTO messages (project_id, role, content, user_id, version_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [projectId, role, content, userId ?? null, versionId ?? null, Date.now()],
  );
  return r.insertId;
}

/** Mehrere binäre STLs zu einem zusammenfügen (für die Gesamt-STL). */
function mergeStl(stls: Buffer[]): Buffer {
  if (stls.length === 1) return stls[0];
  const total = stls.reduce((n, s) => n + s.readUInt32LE(80), 0);
  const header = Buffer.alloc(84);
  header.write("ModelForge", 0);
  header.writeUInt32LE(total, 80);
  return Buffer.concat([header, ...stls.map((s) => s.subarray(84, 84 + s.readUInt32LE(80) * 50))]);
}

export function registerProjectRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { q?: string; status?: string } }>("/api/projects", async (req) => {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (req.query.q) {
      where.push("(p.title LIKE ? OR p.tags LIKE ? OR p.briefing LIKE ?)");
      const q = `%${req.query.q}%`;
      params.push(q, q, q);
    }
    if (req.query.status) {
      where.push("p.status = ?");
      params.push(req.query.status);
    }
    const rows = await db.all(
      `SELECT p.id, p.title, p.status, p.tags, p.created_at, p.updated_at, u.name AS created_by,
              (SELECT MAX(nr) FROM versions v WHERE v.project_id = p.id) AS versions,
              (SELECT COALESCE(SUM(cost_usd), 0) FROM jobs j WHERE j.project_id = p.id) AS cost_usd,
              (SELECT COALESCE(SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0)
                 FROM jobs j WHERE j.project_id = p.id) AS tokens,
              (SELECT COUNT(*) FROM refs r WHERE r.project_id = p.id AND r.origin = 'fremd') AS foreign_refs
       FROM projects p LEFT JOIN users u ON u.id = p.created_by
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY p.updated_at DESC`,
      params,
    );
    return rows.map((r: any) => ({
      ...r,
      versions: Number(r.versions ?? 0),
      cost_usd: Number(r.cost_usd ?? 0),
      tokens: Number(r.tokens ?? 0),
      foreign_refs: Number(r.foreign_refs ?? 0),
      created_at: Number(r.created_at),
      updated_at: Number(r.updated_at),
    }));
  });

  app.post<{ Body: { title: string; briefing?: string } }>("/api/projects", async (req, reply) => {
    const title = String(req.body?.title ?? "").trim();
    if (!title) return reply.code(400).send({ error: "Titel fehlt" });
    const now = Date.now();
    const r = await db.run(
      "INSERT INTO projects (title, briefing, status, tags, folder, created_by, created_at, updated_at) VALUES (?, ?, 'entwurf', '', '', ?, ?, ?)",
      [title, req.body.briefing ?? "", req.user!.id, now, now],
    );
    const folder = `${pad(r.insertId)}-${slug(title)}`;
    await db.run("UPDATE projects SET folder = ? WHERE id = ?", [folder, r.insertId]);
    fs.mkdirSync(projectDir(folder), { recursive: true });
    return { id: r.insertId };
  });

  app.get<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const p = await db.get<any>(
      "SELECT p.*, u.name AS created_by_name FROM projects p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?",
      [id],
    );
    if (!p) return reply.code(404).send({ error: "Projekt nicht gefunden" });
    const versions = await db.all<VersionRow>(
      `SELECT v.*, u.name AS created_by_name FROM versions v LEFT JOIN users u ON u.id = v.created_by
       WHERE v.project_id = ? ORDER BY v.nr`,
      [id],
    );
    const messages = await db.all(
      `SELECT m.id, m.role, m.content, m.version_id, m.created_at, u.name AS user_name
       FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.id`,
      [id],
    );
    return {
      id: p.id,
      title: p.title,
      briefing: p.briefing ?? "",
      status: p.status,
      tags: p.tags,
      folder: p.folder,
      createdBy: p.created_by_name,
      createdAt: Number(p.created_at),
      updatedAt: Number(p.updated_at),
      versions: versions.map(versionDto),
      usage: await projectUsage(id),
      refs: (await projectRefs(id)).map(refDto),
      messages: messages.map((m: any) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        versionId: m.version_id,
        userName: m.user_name,
        createdAt: Number(m.created_at),
      })),
    };
  });

  app.patch<{ Params: { id: string }; Body: { title?: string; briefing?: string; status?: string; tags?: string } }>(
    "/api/projects/:id",
    async (req, reply) => {
      const id = Number(req.params.id);
      const b = req.body ?? {};
      const sets: string[] = [];
      const params: (string | number)[] = [];
      if (b.title !== undefined && b.title.trim()) sets.push("title = ?"), params.push(b.title.trim());
      if (b.briefing !== undefined) sets.push("briefing = ?"), params.push(b.briefing);
      if (b.tags !== undefined) sets.push("tags = ?"), params.push(b.tags);
      if (b.status !== undefined) {
        if (!STATUSES.includes(b.status as any)) return reply.code(400).send({ error: "Unbekannter Status" });
        sets.push("status = ?"), params.push(b.status);
      }
      if (!sets.length) return { ok: true };
      sets.push("updated_at = ?"), params.push(Date.now());
      await db.run(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`, [...params, id]);
      return { ok: true };
    },
  );

  // Endgültig löschen: Datenbankeinträge, Ordner mit allen Dateien und Claudes Gesprächsverlauf.
  app.delete<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const p = await getProject(id);
    if (!p) return reply.code(404).send({ error: "Projekt nicht gefunden" });
    if (isJobRunning(id)) return reply.code(409).send({ error: `Claude arbeitet gerade an „${p.title}“ – erst abbrechen.` });
    // Einträge in "jobs" bleiben bewusst erhalten: der Verbrauch ist angefallen, die Monatssummen bleiben korrekt.
    await db.run("DELETE FROM messages WHERE project_id = ?", [id]);
    await db.run("DELETE FROM versions WHERE project_id = ?", [id]);
    await db.run("DELETE FROM refs WHERE project_id = ?", [id]);
    await db.run("DELETE FROM projects WHERE id = ?", [id]);
    if (p.folder) fs.rmSync(projectDir(p.folder), { recursive: true, force: true });
    if (p.sdk_session_id) await deleteSession(p.sdk_session_id, { dir: config.agentDir }).catch(() => undefined);
    return { ok: true };
  });

  // Neues Modell ab einer Version: Code (als v001), Briefing, Tags und alle Dateien – ohne Chat und Claude-Sitzung.
  app.post<{ Params: { id: string }; Body: { versionId?: number } }>("/api/projects/:id/duplicate", async (req, reply) => {
    const src = await getProject(Number(req.params.id));
    if (!src) return reply.code(404).send({ error: "Projekt nicht gefunden" });
    const versionId = req.body?.versionId;
    const v = versionId
      ? await db.get<VersionRow>("SELECT * FROM versions WHERE id = ? AND project_id = ?", [versionId, src.id])
      : await db.get<VersionRow>("SELECT * FROM versions WHERE project_id = ? ORDER BY nr DESC LIMIT 1", [src.id]);
    if (versionId && !v) return reply.code(404).send({ error: "Version nicht gefunden" });

    const now = Date.now();
    const title = `${src.title} ${req.user!.lang === "ro" ? "(copie)" : "(Kopie)"}`;
    const r = await db.run(
      "INSERT INTO projects (title, briefing, status, tags, folder, created_by, created_at, updated_at) VALUES (?, ?, 'entwurf', ?, '', ?, ?, ?)",
      [title, src.briefing ?? "", src.tags ?? "", req.user!.id, now, now],
    );
    const id = r.insertId;
    const folder = `${pad(id)}-${slug(title)}`;
    await db.run("UPDATE projects SET folder = ? WHERE id = ?", [folder, id]);
    const dir = projectDir(folder);
    fs.mkdirSync(dir, { recursive: true });

    // Dateien: gleiche Namen, weil der Code sie per import("name.stl") einbindet. Die Herkunft
    // („fremd“ = nur privat) wandert mit.
    const srcRefs = path.join(projectDir(src.folder), "referenzen");
    if (fs.existsSync(srcRefs)) fs.cpSync(srcRefs, path.join(dir, "referenzen"), { recursive: true });
    for (const ref of await projectRefs(src.id))
      await db.run(
        "INSERT INTO refs (project_id, name, original_name, origin, stats_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, ref.name, ref.original_name, ref.origin, ref.stats_json, ref.created_by, now],
      );

    if (v) {
      const nv = await db.run(
        `INSERT INTO versions (project_id, nr, scad_code, stats_json, parts_json, source, note, created_by, created_at)
         VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`,
        [id, v.scad_code, v.stats_json, v.parts_json, v.source, v.note, req.user!.id, now],
      );
      // Vorschaubild und Teil-STLs kopieren (v007.png → v001.png, v007-deckel.stl → v001-deckel.stl);
      // STL-Dateien gibt es nur, solange sie nicht aufgeräumt sind.
      const prefix = `v${pad(v.nr)}`;
      const own = new RegExp(`^${prefix}(\\.png|(-.*)?\\.stl)$`, "i");
      for (const name of await fs.promises.readdir(projectDir(src.folder)).catch(() => [] as string[]))
        if (own.test(name)) fs.copyFileSync(path.join(projectDir(src.folder), name), path.join(dir, "v001" + name.slice(prefix.length)));
      fs.writeFileSync(versionFile(folder, 1, ".scad"), v.scad_code, "utf8");
      await addMessage(id, "event", `Kopie von „${src.title}“, Version ${v.nr}`, null, nv.insertId);
    } else {
      await addMessage(id, "event", `Kopie von „${src.title}“ (noch ohne Version)`);
    }
    return { id };
  });

  app.post<{ Params: { id: string }; Body: Omit<VersionInput, "source" | "userId"> }>(
    "/api/projects/:id/versions",
    async (req, reply) => {
      const b = req.body;
      if (!b?.code || !b.parts?.length) return reply.code(400).send({ error: "Code und Modell fehlen" });
      return createVersion(Number(req.params.id), { ...b, source: "manuell", userId: req.user!.id });
    },
  );

  app.get<{ Params: { id: string } }>("/api/projects/:id/thumb", async (req, reply) => {
    const p = await getProject(Number(req.params.id));
    const v = p && (await db.get<{ nr: number }>("SELECT MAX(nr) AS nr FROM versions WHERE project_id = ?", [p.id]));
    const file = v?.nr ? versionFile(p.folder, v.nr, ".png") : null;
    if (!file || !fs.existsSync(file)) return reply.code(404).send();
    reply.header("Cache-Control", "no-cache").type("image/png");
    return fs.readFileSync(file);
  });

  app.get<{ Params: { id: string; kind: string } }>("/api/versions/:id/:kind", async (req, reply) => {
    const v = await getVersion(Number(req.params.id));
    if (!v) return reply.code(404).send({ error: "Version nicht gefunden" });
    const p = await getProject(v.project_id);
    const base = `${slug(p.title)}-v${pad(v.nr)}`;
    const send = (data: Buffer | Uint8Array | string, type: string, filename: string, inline = false) => {
      reply
        .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${filename}"`)
        .type(type);
      return reply.send(Buffer.isBuffer(data) || typeof data === "string" ? data : Buffer.from(data));
    };
    switch (req.params.kind) {
      case "scad":
        return send(v.scad_code, "text/plain; charset=utf-8", `${base}.scad`);
      case "stl": {
        const f = versionFile(p.folder, v.nr, ".stl");
        if (!fs.existsSync(f))
          return reply.code(404).send({ error: "Die STL dieser älteren Version wurde aufgeräumt – Version öffnen und neu exportieren." });
        return send(fs.readFileSync(f), "model/stl", `${base}.stl`);
      }
      case "png": {
        const f = versionFile(p.folder, v.nr, ".png");
        if (!fs.existsSync(f)) return reply.code(404).send();
        return send(fs.readFileSync(f), "image/png", `${base}.png`, true);
      }
      // 3MF und ZIP baut der Browser (web/src/openscad/export.ts) – auf der NAS-CPU dauert das
      // bei großen Modellen über eine Minute und blockiert den Server für alle.
      default:
        return reply.code(400).send({ error: "Unbekanntes Format" });
    }
  });

  /** Im Browser erzeugte 3MF im Projektordner ablegen, damit sie über die NAS-Freigabe erreichbar ist. */
  app.post<{ Params: { id: string }; Body: { data?: string } }>("/api/versions/:id/3mf", async (req, reply) => {
    const v = await getVersion(Number(req.params.id));
    if (!v) return reply.code(404).send({ error: "Version nicht gefunden" });
    if (!req.body?.data) return reply.code(400).send({ error: "Datei fehlt" });
    const p = await getProject(v.project_id);
    await fs.promises.writeFile(path.join(projectDir(p.folder), `${slug(p.title)}-v${pad(v.nr)}.3mf`), Buffer.from(req.body.data, "base64"));
    return { ok: true };
  });
}
