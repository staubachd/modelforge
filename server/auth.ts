import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { config, localToolbar } from "./config.js";
import { db } from "./db.js";
import { isLang, type Lang } from "./settings.js";

export interface User {
  id: number;
  name: string;
}

/** Angemeldeter Benutzer mit seinen Einstellungen. */
export interface CurrentUser extends User {
  lang: Lang;
}

const COOKIE = "ai3d_sid";
const SESSION_DAYS = 60;

declare module "fastify" {
  interface FastifyRequest {
    user?: CurrentUser;
  }
}

// Benutzer haben kein Passwort; password_hash bleibt nur aus Schema-Gründen (leer) bestehen.
export async function createUser(name: string): Promise<number> {
  const r = await db.run("INSERT INTO users (name, password_hash, created_at) VALUES (?, ?, ?)", [
    name.trim(),
    "",
    Date.now(),
  ]);
  return r.insertId;
}

function listUsers(): Promise<User[]> {
  return db.all<User>("SELECT id, name FROM users ORDER BY name");
}

async function userCount(): Promise<number> {
  const row = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users");
  return Number(row?.n ?? 0);
}

async function startSession(userId: number): Promise<string> {
  const token = crypto.randomBytes(32).toString("hex");
  await db.run("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)", [
    token,
    userId,
    Date.now() + SESSION_DAYS * 86400_000,
  ]);
  return token;
}

async function userFromRequest(req: FastifyRequest): Promise<CurrentUser | undefined> {
  const token = req.cookies[COOKIE];
  if (!token) return undefined;
  const row = await db.get<User & { lang: string | null }>(
    `SELECT u.id, u.name, l.value AS lang FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN user_settings l ON l.user_id = u.id AND l.name = 'lang'
     WHERE s.token = ? AND s.expires_at > ?`,
    [token, Date.now()],
  );
  return row && { id: row.id, name: row.name, lang: isLang(row.lang) ? row.lang : "de" };
}

export function registerAuth(app: FastifyInstance) {
  const cookieOpts = {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    maxAge: SESSION_DAYS * 86400,
  };

  // Alle /api-Routen außer Login/Ersteinrichtung brauchen eine Sitzung.
  app.addHook("preHandler", async (req, reply) => {
    if (!req.url.startsWith("/api/")) return;
    if (/^\/api\/(login|setup|status)\b/.test(req.url)) return;
    const user = await userFromRequest(req);
    if (!user) return reply.code(401).send({ error: "Nicht angemeldet" });
    req.user = user;
  });

  // Enthält die Benutzerliste, damit die Anmeldeseite sie zur Auswahl anbieten kann.
  app.get("/api/status", async (req) => {
    const users = await listUsers();
    const user = (await userFromRequest(req)) ?? null;
    return {
      setupNeeded: users.length === 0,
      user,
      users,
      buildVolume: config.buildVolume,
      toolbar: user ? localToolbar() : "",
    };
  });

  // Ersteinrichtung: nur solange noch kein Benutzer existiert.
  app.post<{ Body: { name: string } }>("/api/setup", async (req, reply) => {
    if ((await userCount()) > 0) return reply.code(403).send({ error: "Bereits eingerichtet" });
    const { name } = req.body ?? ({} as any);
    if (!name?.trim()) return reply.code(400).send({ error: "Name angeben" });
    const id = await createUser(name);
    reply.setCookie(COOKIE, await startSession(id), cookieOpts);
    return { id, name: name.trim() };
  });

  // Anmeldung nur über den Namen – ohne Passwort.
  app.post<{ Body: { name: string } }>("/api/login", async (req, reply) => {
    const { name } = req.body ?? ({} as any);
    const row = await db.get<User>("SELECT id, name FROM users WHERE name = ?", [String(name ?? "").trim()]);
    if (!row) return reply.code(401).send({ error: "Unbekannter Benutzer" });
    reply.setCookie(COOKIE, await startSession(row.id), cookieOpts);
    return { id: row.id, name: row.name };
  });

  app.post("/api/logout", async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) await db.run("DELETE FROM sessions WHERE token = ?", [token]);
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/users", async () => listUsers());

  app.post<{ Body: { name: string } }>("/api/users", async (req, reply) => {
    const { name } = req.body ?? ({} as any);
    if (!name?.trim()) return reply.code(400).send({ error: "Name angeben" });
    try {
      return { id: await createUser(name) };
    } catch {
      return reply.code(409).send({ error: "Name bereits vergeben" });
    }
  });
}
