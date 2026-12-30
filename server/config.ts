import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Projektwurzel (Ordner mit package.json) – funktioniert für tsx (server/) und Build (dist/server/). */
function findRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!fs.existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("package.json nicht gefunden");
    dir = parent;
  }
  return dir;
}

export const ROOT = findRoot();

// .env einlesen (bereits gesetzte Umgebungsvariablen haben Vorrang). Braucht Node >= 20.12.
try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  /* keine .env – Standardwerte */
}

const env = process.env;

function parseVolume(s: string | undefined): [number, number, number] {
  const m = (s || "").match(/^(\d+)\s*x\s*(\d+)\s*x\s*(\d+)$/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [256, 256, 256];
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

function parseEffort(s: string | undefined): Effort {
  const v = (s || "").trim().toLowerCase();
  return EFFORTS.find((e) => e === v) ?? "high";
}

export const config = {
  port: Number(env.PORT || 8780),
  host: env.HOST || "0.0.0.0",
  db: {
    type: (env.DB_TYPE || "sqlite").toLowerCase() === "sqlite" ? ("sqlite" as const) : ("mariadb" as const),
    host: env.DB_HOST || "127.0.0.1",
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || "ai3d",
    password: env.DB_PASSWORD || "",
    database: env.DB_NAME || "ai_to_3dprint",
  },
  dataDir: path.resolve(ROOT, env.DATA_DIR || "./data"),
  /** Räumliches Denken und Bildprüfung sind ab Opus 5.6 deutlich besser – darum fest statt „Standard des Abos“. */
  claudeModel: env.CLAUDE_MODEL || "claude-opus-5-6",
  /** Wie gründlich Claude beim Konstruieren nachdenkt (mehr = besser, aber langsamer und mehr Abo-Verbrauch). */
  claudeEffort: parseEffort(env.CLAUDE_EFFORT),
  buildVolume: parseVolume(env.BUILD_VOLUME),
  webDist: path.join(ROOT, "dist", "web"),
  /** Arbeitsordner der Claude-CLI (bewusst außerhalb der Modell-Ablage). */
  agentDir: path.join(ROOT, "agent-workspace"),
};

/** Eigene Knöpfe oben rechts, die nur zu dieser Installation gehören (z. B. Link zur eigenen Startseite).
 *  instance/ steht in .gitignore und wird nie veröffentlicht. Bei jeder Abfrage frisch gelesen. */
export function localToolbar(): string {
  const file = path.join(ROOT, "instance", "toolbar.html");
  try {
    return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`${file} ist nicht lesbar und wird ausgelassen:`, e);
    return "";
  }
}
