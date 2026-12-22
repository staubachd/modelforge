import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { db } from "./db.js";

/** Während eines Auftrags gesammelte Zähler. */
export interface JobUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  renders: number;
  model?: string;
  sessionId?: string;
  /** Laufende Gesamtkosten der Sitzung laut SDK (bei fortgesetzten Sitzungen kumulativ). */
  cumCostUsd?: number;
  turns?: number;
}

export const emptyUsage = (): JobUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, renders: 0 });

/**
 * Modell, das den Auftrag bearbeitet hat. Die CLI nutzt nebenbei ein kleines Hilfsmodell, und fortgesetzte Gespräche
 * zählen auch frühere Modelle mit – der erste Eintrag wäre also oft der falsche.
 */
export function mainModel(modelUsage: Record<string, { costUSD?: number }> | undefined): string {
  const used = Object.entries(modelUsage ?? {});
  const wanted = used.find(([name]) => name.startsWith(config.claudeModel));
  return wanted?.[0] ?? used.sort((a, b) => (b[1].costUSD ?? 0) - (a[1].costUSD ?? 0))[0]?.[0] ?? config.claudeModel;
}

/**
 * Verarbeitet ein Stream-Ereignis der Messages-API und zählt Token exakt pro API-Aufruf:
 * message_start liefert Eingabe/Cache, message_delta die (kumulative) Ausgabe der Nachricht.
 */
export function trackStreamEvent(u: JobUsage, ev: any, state: { out: number }) {
  if (ev.type === "message_start") {
    const usage = ev.message?.usage ?? {};
    u.input += usage.input_tokens ?? 0;
    u.cacheRead += usage.cache_read_input_tokens ?? 0;
    u.cacheWrite += usage.cache_creation_input_tokens ?? 0;
    state.out = usage.output_tokens ?? 0;
    u.output += state.out;
  } else if (ev.type === "message_delta" && ev.usage?.output_tokens != null) {
    u.output += ev.usage.output_tokens - state.out;
    state.out = ev.usage.output_tokens;
  }
}

/** Speichert den Auftrag; die Kosten werden als Differenz zum vorigen Auftrag derselben Sitzung berechnet. */
export async function recordJob(projectId: number, userId: number, status: string, u: JobUsage, startedAt: number) {
  let cost: number | null = null;
  if (u.cumCostUsd != null) {
    const prev =
      u.sessionId &&
      (await db.get<{ c: number }>(
        "SELECT cum_cost_usd AS c FROM jobs WHERE project_id = ? AND session_id = ? AND cum_cost_usd IS NOT NULL ORDER BY id DESC LIMIT 1",
        [projectId, u.sessionId],
      ));
    const base = prev ? Number(prev.c) : 0;
    cost = u.cumCostUsd >= base ? u.cumCostUsd - base : u.cumCostUsd;
  }
  await db.run(
    `INSERT INTO jobs (project_id, user_id, session_id, model, status, input_tokens, output_tokens, cache_read_tokens,
       cache_write_tokens, cost_usd, cum_cost_usd, turns, renders, started_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [projectId, userId, u.sessionId ?? null, u.model ?? null, status, u.input, u.output, u.cacheRead, u.cacheWrite,
      cost, u.cumCostUsd ?? null, u.turns ?? null, u.renders, startedAt, Date.now()],
  );
  return cost;
}

const TOTALS_SQL = `COUNT(*) AS jobs, COALESCE(SUM(input_tokens),0) AS input, COALESCE(SUM(output_tokens),0) AS output,
  COALESCE(SUM(cache_read_tokens),0) AS cacheRead, COALESCE(SUM(cache_write_tokens),0) AS cacheWrite,
  COALESCE(SUM(cost_usd),0) AS costUsd`;

// MariaDB liefert SUM() als DECIMAL-String → überall in Zahlen umwandeln.
const totals = (r: any) => ({
  jobs: Number(r?.jobs ?? 0),
  input: Number(r?.input ?? 0),
  output: Number(r?.output ?? 0),
  cacheRead: Number(r?.cacheRead ?? 0),
  cacheWrite: Number(r?.cacheWrite ?? 0),
  costUsd: Number(r?.costUsd ?? 0),
});

export async function projectUsage(projectId: number) {
  const rows = await db.all(
    `SELECT j.*, u.name AS user_name FROM jobs j LEFT JOIN users u ON u.id = j.user_id WHERE j.project_id = ? ORDER BY j.id`,
    [projectId],
  );
  const sum = await db.get(`SELECT ${TOTALS_SQL} FROM jobs WHERE project_id = ?`, [projectId]);
  return {
    totals: totals(sum),
    jobs: rows.map((j: any) => ({
      id: j.id,
      user: j.user_name,
      model: j.model,
      status: j.status,
      input: Number(j.input_tokens),
      output: Number(j.output_tokens),
      cacheRead: Number(j.cache_read_tokens),
      cacheWrite: Number(j.cache_write_tokens),
      costUsd: j.cost_usd == null ? null : Number(j.cost_usd),
      renders: Number(j.renders),
      turns: j.turns == null ? null : Number(j.turns),
      startedAt: Number(j.started_at),
      durationMs: Number(j.finished_at) - Number(j.started_at),
    })),
  };
}

// --- Abo-Auslastung (rate_limit_event der Claude-CLI) ---------------------------------

interface RateLimit {
  type: string;
  status: string;
  utilization?: number;
  resetsAt?: number;
  updatedAt: number;
}

const rateFile = () => path.join(config.agentDir, "rate-limits.json");
let rateLimits: Record<string, RateLimit> | undefined;

function loadRateLimits() {
  if (!rateLimits) {
    try {
      rateLimits = JSON.parse(fs.readFileSync(rateFile(), "utf8"));
    } catch {
      rateLimits = {};
    }
  }
  return rateLimits!;
}

export function recordRateLimit(info: any) {
  const all = loadRateLimits();
  const type = info?.rateLimitType ?? "unbekannt";
  all[type] = { type, status: info?.status, utilization: info?.utilization, resetsAt: info?.resetsAt, updatedAt: Date.now() };
  try {
    fs.mkdirSync(config.agentDir, { recursive: true });
    fs.writeFileSync(rateFile(), JSON.stringify(all));
  } catch {
    /* nicht kritisch */
  }
}

export function registerUsageRoutes(app: FastifyInstance) {
  app.get("/api/usage", async () => {
    const d = new Date();
    const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const [month, all] = await Promise.all([
      db.get(`SELECT ${TOTALS_SQL} FROM jobs WHERE started_at >= ?`, [monthStart]),
      db.get(`SELECT ${TOTALS_SQL} FROM jobs`),
    ]);
    const perUser = await db.all(
      `SELECT u.name AS user_name, ${TOTALS_SQL} FROM jobs j LEFT JOIN users u ON u.id = j.user_id
       WHERE j.started_at >= ? GROUP BY u.name ORDER BY u.name`,
      [monthStart],
    );
    return {
      month: totals(month),
      all: totals(all),
      monthPerUser: perUser.map((r: any) => ({ user: r.user_name, ...totals(r) })),
      rateLimits: Object.values(loadRateLimits()),
    };
  });

  app.get<{ Params: { id: string } }>("/api/projects/:id/usage", async (req) => projectUsage(Number(req.params.id)));
}
