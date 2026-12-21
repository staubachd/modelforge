import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { db } from "./db.js";
import { KEEP_MODEL_FILES, projectDir, pruneVersionFiles } from "./projects.js";

/** Dateiarten, nach denen der Speicherbedarf aufgeschlüsselt wird. */
export const STORAGE_KINDS = ["stl", "3mf", "png", "scad", "refs", "other"] as const;
type Kind = (typeof STORAGE_KINDS)[number];
type Sizes = Record<Kind, number>;

const emptySizes = (): Sizes => ({ stl: 0, "3mf": 0, png: 0, scad: 0, refs: 0, other: 0 });

function kindOf(rel: string): Kind {
  if (rel.startsWith("referenzen/")) return "refs";
  const ext = path.extname(rel).toLowerCase();
  if (ext === ".stl") return "stl";
  if (ext === ".3mf") return "3mf";
  if (ext === ".png") return "png";
  if (ext === ".scad") return "scad";
  return "other";
}

/** Alle Dateien unterhalb von `dir` mit Pfad relativ zu `dir` (mit „/“) und Größe. */
async function walk(dir: string, prefix = ""): Promise<{ rel: string; size: number }[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: { rel: string; size: number }[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = prefix + e.name;
    if (e.isDirectory()) out.push(...(await walk(full, `${rel}/`)));
    else if (e.isFile()) out.push({ rel, size: (await fs.promises.stat(full).catch(() => null))?.size ?? 0 });
  }
  return out;
}

type VersionMeta = { createdAt: number | null; source: string | null };

async function folderUsage(dir: string, meta: Map<number, VersionMeta>) {
  const sizes = emptySizes();
  const versions = new Map<number, { bytes: number; sizes: Sizes }>();
  const version = (nr: number) => {
    let v = versions.get(nr);
    if (!v) versions.set(nr, (v = { bytes: 0, sizes: emptySizes() }));
    return v;
  };
  // Auch Versionen ohne (verbliebene) Dateien aufführen.
  for (const nr of meta.keys()) version(nr);
  let total = 0;
  const files = await walk(dir);
  for (const f of files) {
    const kind = kindOf(f.rel);
    total += f.size;
    sizes[kind] += f.size;
    // v001.scad, v001-deckel.stl, Titel-v001.3mf → Version 1
    const m = f.rel.includes("/") ? null : f.rel.match(/(?:^|-)v(\d{3,})[.-]/);
    if (m) {
      const v = version(Number(m[1]));
      v.bytes += f.size;
      v.sizes[kind] += f.size;
    }
  }
  return {
    total,
    files: files.length,
    sizes,
    versions: [...versions]
      .sort((a, b) => b[0] - a[0])
      .map(([nr, v]) => ({ nr, ...v, createdAt: meta.get(nr)?.createdAt ?? null, source: meta.get(nr)?.source ?? null })),
  };
}

export function registerStorageRoutes(app: FastifyInstance) {
  app.get("/api/storage", async () => {
    const rows = await db.all<{ id: number; title: string; folder: string }>("SELECT id, title, folder FROM projects");
    const byFolder = new Map(rows.filter((r) => r.folder).map((r) => [r.folder, r]));
    const root = path.join(config.dataDir, "projekte");
    const folders = (await fs.promises.readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name);
    const metaByProject = new Map<number, Map<number, VersionMeta>>();
    for (const v of await db.all<{ project_id: number; nr: number; created_at: number; source: string }>(
      "SELECT project_id, nr, created_at, source FROM versions",
    )) {
      const m = metaByProject.get(v.project_id) ?? new Map<number, VersionMeta>();
      metaByProject.set(v.project_id, m);
      m.set(Number(v.nr), { createdAt: Number(v.created_at) || null, source: v.source });
    }

    const projects = [];
    for (const folder of folders) {
      const p = byFolder.get(folder);
      // Ordner ohne Projekt in der Datenbank (Reste) werden mit angezeigt, damit man sie findet.
      const usage = await folderUsage(projectDir(folder), (p && metaByProject.get(p.id)) || new Map());
      projects.push({ id: p?.id ?? null, title: p?.title ?? null, folder, ...usage });
    }
    projects.sort((a, b) => b.total - a.total);

    const sizes = emptySizes();
    for (const p of projects) for (const k of STORAGE_KINDS) sizes[k] += p.sizes[k];
    const projectsTotal = projects.reduce((s, p) => s + p.total, 0);
    // Alles andere im Ablageordner (z. B. die SQLite-Datei am PC).
    const otherTotal = (await walk(config.dataDir)).filter((f) => !f.rel.startsWith("projekte/")).reduce((s, f) => s + f.size, 0);

    const disk = await fs.promises.statfs(config.dataDir).catch(() => null);
    return {
      dataDir: config.dataDir,
      keepModelFiles: KEEP_MODEL_FILES,
      total: projectsTotal + otherTotal,
      otherTotal,
      sizes,
      disk: disk ? { free: disk.bavail * disk.bsize, size: disk.blocks * disk.bsize } : null,
      projects,
    };
  });

  /** Bestehende Modelle aufräumen (neue Versionen räumen automatisch auf). */
  app.post("/api/storage/prune", async () => {
    const rows = await db.all<{ id: number; folder: string }>("SELECT id, folder FROM projects");
    let freed = 0;
    for (const p of rows) if (p.folder) freed += await pruneVersionFiles(p.id, p.folder);
    return { freed };
  });
}
