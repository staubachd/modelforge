import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import { config } from "./config.js";
import { initDb } from "./db.js";
import { registerAuth } from "./auth.js";
import { registerProjectRoutes } from "./projects.js";
import { registerAgentRoutes } from "./agent.js";
import { registerUsageRoutes } from "./usage.js";
import { registerRefRoutes } from "./refs.js";
import { registerStorageRoutes } from "./storage.js";
import { registerFontRoutes } from "./fonts.js";
import { registerToolRoutes } from "./tools.js";
import { registerSettingsRoutes } from "./settings.js";

function startupChecks(log: (msg: string) => void) {
  if (process.env.ANTHROPIC_API_KEY)
    log("Hinweis: ANTHROPIC_API_KEY ist gesetzt, wird aber bewusst NICHT an Claude weitergegeben – es wird das Abo verwendet.");
  const hasToken = !!process.env.CLAUDE_CODE_OAUTH_TOKEN;
  const hasLogin = fs.existsSync(path.join(os.homedir(), ".claude", ".credentials.json"));
  if (!hasToken && !hasLogin)
    log("WARNUNG: Kein Claude-Login gefunden. Am PC „claude setup-token“ ausführen und CLAUDE_CODE_OAUTH_TOKEN in .env eintragen.");
  else log(`Claude-Anmeldung: ${hasToken ? "CLAUDE_CODE_OAUTH_TOKEN" : "Claude-Code-Login dieses Rechners"}`);
}

async function main() {
  const app = Fastify({ logger: { level: "warn" }, bodyLimit: 128 * 1024 * 1024 });
  await initDb();
  fs.mkdirSync(config.dataDir, { recursive: true });

  await app.register(cookie);
  registerAuth(app);
  registerSettingsRoutes(app);
  registerProjectRoutes(app);
  registerAgentRoutes(app);
  registerUsageRoutes(app);
  registerRefRoutes(app);
  registerStorageRoutes(app);
  registerFontRoutes(app);
  registerToolRoutes(app);

  // Gebaute Weboberfläche ausliefern (im Entwicklungsmodus übernimmt das Vite).
  if (fs.existsSync(config.webDist)) {
    // wildcard: Dateien bei jeder Anfrage auf der Platte suchen – nach einem Update (neue
    // Asset-Namen) funktioniert die Oberfläche so auch dann, wenn der Server nicht neu gestartet wurde.
    await app.register(fastifyStatic, { root: config.webDist, wildcard: true });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "Nicht gefunden" });
      // Fehlende Skripte/Styles nie durch index.html ersetzen – sonst bleibt die Seite kommentarlos leer.
      if (req.url.startsWith("/assets/")) return reply.code(404).send("Datei nicht gefunden");
      return reply.sendFile("index.html");
    });
  }

  await app.listen({ port: config.port, host: config.host });
  console.log(`ModelForge läuft auf http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${config.port}`);
  console.log(`Datenbank: ${config.db.type}, Ablage: ${config.dataDir}`);
  startupChecks((m) => console.log(m));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
