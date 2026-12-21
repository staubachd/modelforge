import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { db } from "./db.js";

// Eigene Schriften für text(): einmal hochladen, in allen Modellen nutzbar. Der Browser legt die
// benötigten Dateien beim Rendern in den Schriftordner von OpenSCAD (fontconfig), Claude bekommt
// die Liste mit dem genauen Namen für font="…".

export interface FontRow {
  id: number;
  family: string;
  style: string;
  file_name: string;
  original_name: string;
  size_bytes: number;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: number;
}

const fontDir = () => path.join(config.dataDir, "schriften");
const MAX_BYTES = 30 * 1024 * 1024;

/** Angabe für OpenSCAD: `Familie` oder `Familie:style=Bold`. */
export const fontSpec = (f: { family: string; style: string }) =>
  /^(regular|normal|book|roman)$/i.test(f.style) ? f.family : `${f.family}:style=${f.style}`;

export function fontDto(f: FontRow) {
  return {
    id: f.id,
    family: f.family,
    style: f.style,
    spec: fontSpec(f),
    fileName: f.file_name,
    originalName: f.original_name,
    size: Number(f.size_bytes),
    createdBy: f.created_by_name ?? null,
    createdAt: Number(f.created_at),
  };
}

export async function listFonts() {
  return db.all<FontRow>(
    "SELECT f.*, u.name AS created_by_name FROM fonts f LEFT JOIN users u ON u.id = f.created_by ORDER BY f.family, f.style",
  );
}

/**
 * Familie und Stil aus der name-Tabelle einer TrueType-/OpenType-Datei lesen (bei Sammlungen
 * .ttc die erste Schrift). Bevorzugt die „typografischen“ Namen (ID 16/17), wie fontconfig.
 */
export function parseFontNames(buf: Buffer): { family: string; style: string } | null {
  try {
    let base = 0;
    const tag = buf.toString("latin1", 0, 4);
    if (tag === "ttcf") base = buf.readUInt32BE(12);
    else if (tag === "wOFF" || tag === "wOF2") return null; // Web-Schriften sind komprimiert
    const numTables = buf.readUInt16BE(base + 4);
    let nameOff = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = base + 12 + i * 16;
      if (buf.toString("latin1", rec, rec + 4) === "name") nameOff = buf.readUInt32BE(rec + 8);
    }
    if (nameOff < 0) return null;
    const count = buf.readUInt16BE(nameOff + 2);
    const strings = nameOff + buf.readUInt16BE(nameOff + 4);
    const found = new Map<number, { score: number; text: string }>();
    for (let i = 0; i < count; i++) {
      const r = nameOff + 6 + i * 12;
      const platform = buf.readUInt16BE(r);
      const encoding = buf.readUInt16BE(r + 2);
      const language = buf.readUInt16BE(r + 4);
      const nameId = buf.readUInt16BE(r + 6);
      if (![1, 2, 16, 17].includes(nameId)) continue;
      const len = buf.readUInt16BE(r + 8);
      const start = strings + buf.readUInt16BE(r + 10);
      let text: string;
      let score: number;
      if (platform === 3 && (encoding === 1 || encoding === 10)) {
        // UTF-16BE
        const chars: number[] = [];
        for (let k = 0; k + 1 < len; k += 2) chars.push(buf.readUInt16BE(start + k));
        text = String.fromCharCode(...chars);
        score = language === 0x409 ? 3 : 2; // Englisch bevorzugt (so meldet fontconfig die Namen)
      } else if (platform === 1 && encoding === 0) {
        text = buf.toString("latin1", start, start + len);
        score = 1;
      } else continue;
      text = text.replace(/\0/g, "").trim();
      if (text && (found.get(nameId)?.score ?? -1) < score) found.set(nameId, { score, text });
    }
    const family = found.get(16)?.text ?? found.get(1)?.text;
    const style = found.get(16) ? (found.get(17)?.text ?? "Regular") : (found.get(2)?.text ?? "Regular");
    return family ? { family, style } : null;
  } catch {
    return null; // beschädigt oder kein Font
  }
}

export function registerFontRoutes(app: FastifyInstance) {
  app.get("/api/fonts", async () => (await listFonts()).map(fontDto));

  app.post<{ Body: { originalName?: string; data?: string } }>("/api/fonts", async (req, reply) => {
    const originalName = String(req.body?.originalName ?? "").slice(0, 255);
    if (!req.body?.data || !/\.(ttf|otf|ttc)$/i.test(originalName))
      return reply.code(400).send({ error: "Bitte eine TTF- oder OTF-Schriftdatei hochladen." });
    const data = Buffer.from(req.body.data, "base64");
    if (data.length > MAX_BYTES) return reply.code(400).send({ error: "Schriftdatei ist zu groß (max. 30 MB)." });
    const names = parseFontNames(data);
    if (!names) return reply.code(400).send({ error: "Die Datei ist keine lesbare TTF/OTF-Schrift (WOFF-Webschriften gehen nicht)." });
    const dup = await db.get<FontRow>("SELECT * FROM fonts WHERE family = ? AND style = ?", [names.family, names.style]);
    if (dup) return reply.code(409).send({ error: `„${fontSpec(names)}“ ist bereits vorhanden.` });

    // Eindeutiger, unverfänglicher Dateiname (der Name für OpenSCAD kommt aus der Datei selbst).
    const ext = path.extname(originalName).toLowerCase();
    const stem = `${names.family}-${names.style}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "schrift";
    fs.mkdirSync(fontDir(), { recursive: true });
    let fileName = `${stem}${ext}`;
    for (let n = 2; fs.existsSync(path.join(fontDir(), fileName)); n++) fileName = `${stem}-${n}${ext}`;
    fs.writeFileSync(path.join(fontDir(), fileName), data);
    const r = await db.run(
      "INSERT INTO fonts (family, style, file_name, original_name, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [names.family, names.style, fileName, originalName, data.length, req.user!.id, Date.now()],
    );
    const row = await db.get<FontRow>("SELECT * FROM fonts WHERE id = ?", [r.insertId]);
    return fontDto(row!);
  });

  app.get<{ Params: { id: string } }>("/api/fonts/:id/file", async (req, reply) => {
    const f = await db.get<FontRow>("SELECT * FROM fonts WHERE id = ?", [Number(req.params.id)]);
    const file = f && path.join(fontDir(), f.file_name);
    if (!file || !fs.existsSync(file)) return reply.code(404).send({ error: "Schrift nicht gefunden" });
    reply.header("Cache-Control", "private, max-age=31536000, immutable").type("application/octet-stream");
    return fs.readFileSync(file);
  });

  app.delete<{ Params: { id: string } }>("/api/fonts/:id", async (req, reply) => {
    const f = await db.get<FontRow>("SELECT * FROM fonts WHERE id = ?", [Number(req.params.id)]);
    if (!f) return reply.code(404).send({ error: "Schrift nicht gefunden" });
    await db.run("DELETE FROM fonts WHERE id = ?", [f.id]);
    fs.rmSync(path.join(fontDir(), f.file_name), { force: true });
    return { ok: true };
  });
}
