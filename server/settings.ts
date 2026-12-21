// Persönliche Einstellungen je Benutzer (Seite „Einstellungen“). Bisher nur die Sprache: Sie gilt für die Oberfläche
// und für alles, was Claude für diesen Benutzer schreibt.
import type { FastifyInstance } from "fastify";
import { db } from "./db.js";

export type Lang = "de" | "ro";
export const LANGS: readonly Lang[] = ["de", "ro"];
export const isLang = (s: unknown): s is Lang => LANGS.includes(s as Lang);
/** Name der Sprache in den (deutschen) Anweisungen an Claude. */
export const LANG_NAMES: Record<Lang, string> = { de: "Deutsch", ro: "Rumänisch" };

export function registerSettingsRoutes(app: FastifyInstance) {
  app.put<{ Body: { lang?: string } }>("/api/settings", async (req, reply) => {
    const lang = req.body?.lang;
    if (!isLang(lang)) return reply.code(400).send({ error: "Unbekannte Sprache" });
    // REPLACE kennen SQLite und MariaDB gleichermaßen.
    await db.run("REPLACE INTO user_settings (user_id, name, value) VALUES (?, 'lang', ?)", [req.user!.id, lang]);
    return { lang };
  });
}
