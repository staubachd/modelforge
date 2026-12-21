import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { createSdkMcpServer, deleteSession, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { config } from "./config.js";
import { db } from "./db.js";
import { addMessage, createVersion, getProject, type PartInput } from "./projects.js";
import { systemPrompt } from "./prompt.js";
import { fontSpec, listFonts } from "./fonts.js";
import type { Lang } from "./settings.js";
import { emptyUsage, recordJob, recordRateLimit, trackStreamEvent } from "./usage.js";
import { isPhoto, isVector, projectRefs, readRefImages, REF_IMAGE_VIEWS, type RefRow } from "./refs.js";

/** Ergebnis eines Renders im Browser. */
interface RenderResult {
  ok: boolean;
  error?: string;
  log?: string[];
  stats?: {
    size: number[];
    min: number[];
    max: number[];
    volume: number;
    triangles: number;
    bodies?: number; // getrennte Körper, nur ohne Teile-Konvention gezählt
    // nur bei getrennten Druckobjekten (Teile mit @objekt), von der App auf Platten verteilt
    plates?: number;
    objects?: { name: string; label: string; size: number[]; plate: number }[];
  };
  parts?: PartInput[];
  images?: string[]; // base64 PNG
  ghost?: string; // Name der Referenz, die in den Bildern eingeblendet ist
}

interface PendingRender {
  reqId: string;
  code: string;
  resolve: (r: RenderResult) => void;
  timer: NodeJS.Timeout;
}

interface Job {
  abort: AbortController;
  status: string;
  partialText: string;
}

/** Pro Projekt: verbundene Browser (SSE), laufender Claude-Job und offene Render-Aufträge. */
interface Hub {
  clients: Set<FastifyReply>;
  job?: Job;
  pending: Map<string, PendingRender>;
  briefingSent?: string;
  refsSent?: string; // Referenzdateien, die Claude zuletzt genannt wurden
  fontsSent?: string; // eigene Schriften, die Claude zuletzt genannt wurden
}

const hubs = new Map<number, Hub>();
const pendingById = new Map<string, { projectId: number; pending: PendingRender }>();
const RENDER_TIMEOUT_MS = 10 * 60_000;

function hub(projectId: number): Hub {
  let h = hubs.get(projectId);
  if (!h) hubs.set(projectId, (h = { clients: new Set(), pending: new Map() }));
  return h;
}

export function isJobRunning(projectId: number) {
  return !!hubs.get(projectId)?.job;
}

/** Ereignis an alle Browser, die das Projekt geöffnet haben. */
export const notify = (projectId: number, event: Record<string, unknown>) => broadcast(projectId, event);

function broadcast(projectId: number, event: Record<string, unknown>) {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const c of hub(projectId).clients) c.raw.write(data);
}

function setStatus(projectId: number, status: string) {
  const job = hub(projectId).job;
  if (job) job.status = status;
  broadcast(projectId, { type: "status", status });
}

/** Schickt Code an den/die geöffneten Browser und wartet auf das Ergebnis. */
function requestRender(projectId: number, code: string): Promise<RenderResult> {
  const h = hub(projectId);
  return new Promise((resolve) => {
    const reqId = crypto.randomUUID();
    const finish = (r: RenderResult) => {
      clearTimeout(p.timer);
      h.pending.delete(reqId);
      pendingById.delete(reqId);
      resolve(r);
    };
    const p: PendingRender = {
      reqId,
      code,
      resolve: finish,
      timer: setTimeout(
        () => finish({ ok: false, error: "Zeitüberschreitung: Kein geöffneter Browser hat das Modell gerendert." }),
        RENDER_TIMEOUT_MS,
      ),
    };
    h.pending.set(reqId, p);
    pendingById.set(reqId, { projectId, pending: p });
    if (h.clients.size === 0) setStatus(projectId, "Warte auf geöffnetes Projekt im Browser zum Rendern …");
    broadcast(projectId, { type: "render_request", reqId, code });
  });
}

function warnings(stats: RenderResult["stats"]): string[] {
  const w: string[] = [];
  if (!stats || !stats.triangles) return ["Das Ergebnis ist leer (keine Geometrie)."];
  const [bx, by, bz] = config.buildVolume;
  const tooBig = (s: number[]) => s[0] > bx || s[1] > by || s[2] > bz;
  if (stats.objects?.length) {
    // Getrennte Objekte: jedes einzeln prüfen – die Gesamtanordnung erstreckt sich über mehrere Platten.
    for (const o of stats.objects)
      if (tooBig(o.size)) w.push(`Objekt „${o.label}“ (${fmt(o.size)}) ist größer als der Bauraum ${bx}×${by}×${bz} mm.`);
  } else if (tooBig(stats.size)) w.push(`Modell (${fmt(stats.size)}) ist größer als der Bauraum ${bx}×${by}×${bz} mm.`);
  if (!stats.objects?.length && (stats.bodies ?? 1) > 1)
    w.push(
      `Das Modell besteht aus ${stats.bodies} getrennt liegenden Körpern, wird aber als EIN Druckobjekt behandelt. ` +
        "Sind das eigenständige Teile (z. B. Dose und Deckel), lege sie als getrennte Druckobjekte mit `part` und " +
        "`@objekt` an (jedes in Druckausrichtung auf z = 0) und rendere erneut. Gehören sie bewusst zusammen " +
        "(z. B. Wörter eines Schriftzugs ohne Platte), ist das in Ordnung – dann diesen Hinweis ignorieren.",
    );
  if (Math.abs(stats.min[2]) > 0.01) w.push(`Unterseite liegt bei z = ${stats.min[2].toFixed(2)} mm statt auf z = 0.`);
  return w;
}

const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} Mio.` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));
const fmt = (v: number[]) => v.map((n) => n.toFixed(1)).join(" × ") + " mm";

/** Umgebung für die Claude-CLI: nie einen API-Key durchreichen (sonst würde per API abgerechnet). */
export function agentEnv(): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC_)/.test(k) || k === "CLAUDE_CODE_OAUTH_TOKEN"),
  );
}

function refsBlock(refs: RefRow[]) {
  const origin = (r: RefRow) => (r.origin === "fremd" ? "FREMD – nur private Nutzung" : "eigen");
  const models = refs.filter((r) => !isPhoto(r.name) && !isVector(r.name));
  const vectors = refs.filter((r) => isVector(r.name));
  const photos = refs.filter((r) => isPhoto(r.name));
  const parts = ["## Referenzdateien"];
  if (models.length)
    parts.push(
      "Im Projekt liegen diese Dateien. Sieh sie dir mit `show_reference` an, bevor du sie verwendest; " +
        'per `import("name.stl")` lassen sie sich in OpenSCAD einbinden.',
      ...models.map((r) => {
        const st = r.stats_json ? JSON.parse(r.stats_json) : null;
        const size = st?.size ? fmt(st.size) : "Maße unbekannt";
        return `- \`${r.name}\` (hochgeladen als „${r.original_name}“, ${size}, ${st?.triangles ?? "?"} Dreiecke, Herkunft: ${origin(r)})`;
      }),
    );
  if (vectors.length)
    parts.push(
      "SVG-Grafiken (2D-Formen, z. B. Logo oder Umriss; vor der Verwendung mit `show_reference` ansehen) – per " +
        '`linear_extrude(height = …) import("name.svg", center = true);` einbindbar:',
      ...vectors.map((r) => {
        const st = r.stats_json ? JSON.parse(r.stats_json) : null;
        const size = st?.size ? fmt(st.size) : "Maße unbekannt";
        return `- \`${r.name}\` (hochgeladen als „${r.original_name}“, ${size}, Herkunft: ${origin(r)})`;
      }),
    );
  if (photos.length)
    parts.push(
      "Fotos (nur zum Ansehen mit `show_reference`, nicht per import() einbindbar):",
      ...photos.map((r) => `- \`${r.name}\` (hochgeladen als „${r.original_name}“, Herkunft: ${origin(r)})`),
    );
  return parts.join("\n");
}

function buildPrompt(
  project: any,
  h: Hub,
  message: string,
  currentCode: string | undefined,
  latestCode: string | undefined,
  resumed: boolean,
  refs: RefRow[],
  fonts: string[],
) {
  const parts: string[] = [];
  const briefing = (project.briefing ?? "").trim();
  // Eigene Schriften stehen im System-Prompt; in einem fortgesetzten Gespräch zusätzlich ausdrücklich
  // melden, wenn sich die Liste geändert hat – sonst bleibt Claude bei dem, was es früher gesagt hat.
  const fontsKey = fonts.join("|");
  if (resumed && h.fontsSent !== fontsKey && fonts.length)
    parts.push(
      `(Hinweis: Diese vom Nutzer hochgeladenen Schriften sind jetzt verfügbar und per font="…" nutzbar: ${fonts
        .map((f) => `"${f}"`)
        .join(", ")}.)`,
    );
  h.fontsSent = fontsKey;
  // Referenzliste bei neuer Sitzung oder wenn sich die Dateien geändert haben.
  const refsKey = refs.map((r) => r.name).join("|");
  if (refs.length && (!resumed || h.refsSent !== refsKey)) parts.push(refsBlock(refs));
  else if (!refs.length && resumed && h.refsSent) parts.push("(Hinweis: Es gibt keine Referenzdateien mehr im Projekt.)");
  h.refsSent = refsKey;
  if (!resumed) {
    if (briefing) parts.push(`## Projekt-Briefing\n${briefing}`);
    parts.push(`## Projekt\n${project.title}`);
    if (latestCode) parts.push(`## Aktueller Stand des Modells\n\`\`\`openscad\n${currentCode ?? latestCode}\n\`\`\``);
    parts.push(`## Auftrag\n${message}`);
  } else {
    if (h.briefingSent !== undefined && briefing !== h.briefingSent)
      parts.push(`(Das Projekt-Briefing wurde geändert. Neue Fassung:)\n${briefing}`);
    if (currentCode && latestCode && currentCode.trim() !== latestCode.trim())
      parts.push(
        `(Hinweis: Der Nutzer hat den Code seit der letzten Version selbst geändert – Regler oder Editor. Arbeite mit diesem Stand weiter:)\n\`\`\`openscad\n${currentCode}\n\`\`\``,
      );
    parts.push(message);
  }
  h.briefingSent = briefing;
  return parts.join("\n\n");
}

/** Werkzeug show_reference: Maße und gespeicherte Ansichten einer hochgeladenen Datei. */
async function showReference(projectId: number, name: string) {
  const r = await readRefImages(projectId, name);
  if (!r) {
    const names = (await projectRefs(projectId)).map((x) => x.name).join(", ") || "keine";
    return { isError: true, content: [{ type: "text" as const, text: `Keine Referenz „${name}“. Vorhanden: ${names}` }] };
  }
  if (isPhoto(r.ref.name)) {
    const text = [
      `Foto ${r.ref.name} (Original: ${r.ref.original_name})`,
      r.ref.origin === "fremd"
        ? "Herkunft: FREMDES Produkt/Design – Nachbau nur für private Nutzung, nicht verkaufen."
        : "Herkunft: eigenes Foto/Objekt.",
      "Ein Foto ist nicht maßstäblich und perspektivisch verzerrt: Maße aus dem Auftrag nehmen oder an bekannten " +
        "Gegenständen im Bild abschätzen und als Annahme nennen.",
    ].join("\n");
    return {
      content: [
        { type: "text" as const, text },
        ...r.images.map((data) => ({ type: "image" as const, data, mimeType: "image/jpeg" })),
      ],
    };
  }
  const st = r.ref.stats_json ? JSON.parse(r.ref.stats_json) : null;
  const n2 = (v: number[]) => v.map((n) => n.toFixed(2)).join(", ");
  if (isVector(r.ref.name)) {
    const text = [
      `SVG-Grafik ${r.ref.name} (Original: ${r.ref.original_name}) – eine 2D-Form für OpenSCAD.`,
      st
        ? `Maße (X × Y): ${fmt(st.size)}; ohne center liegt sie bei Min [${n2(st.min)}], Max [${n2(st.max)}]` +
          (st.area ? `; Fläche ${(st.area / 100).toFixed(1)} cm²` : "") + "."
        : "",
      `Einbinden: \`linear_extrude(height = 2) import("${r.ref.name}", center = true);\` (center = true legt die Form mittig auf den ` +
        "Ursprung). Auf eine Wunschgröße bringen mit `resize([breite, 0], auto = true)` um den import() herum; für Relief/Gravur " +
        "mit difference() bzw. union() auf eine Fläche setzen, für Ausstecher/Rand offset() verwenden.",
      "Texte und eingebettete Rasterbilder im SVG übernimmt OpenSCAD nicht – nur Formen.",
      r.ref.origin === "fremd"
        ? "Herkunft: FREMDE Grafik – Ergebnis nur für private Nutzung, nicht verkaufen."
        : "Herkunft: eigene Grafik.",
      "Bilder: 1) die Grafik, wie sie gezeichnet ist; 2) Draufsicht auf das, was OpenSCAD daraus macht (maßstäblich, Rasterweite 10 mm).",
    ]
      .filter(Boolean)
      .join("\n");
    return {
      content: [
        { type: "text" as const, text },
        ...r.images.map((data) => ({ type: "image" as const, data, mimeType: "image/png" })),
      ],
    };
  }
  const text = [
    `Referenz ${r.ref.name} (Original: ${r.ref.original_name})`,
    st
      ? `Außenmaße (X × Y × Z): ${fmt(st.size)}; Min [${n2(st.min)}], Max [${n2(st.max)}]; ` +
        `Volumen ${(st.volume / 1000).toFixed(1)} cm³; ${st.triangles} Dreiecke`
      : "",
    r.ref.origin === "fremd"
      ? "Herkunft: FREMDE Datei – Ergebnis nur für private Nutzung, nicht verkaufen."
      : "Herkunft: eigene Datei.",
    `Bilder: ${REF_IMAGE_VIEWS.map((v, i) => `${i + 1}) ${v}`).join(", ")}. Drauf- und Vorderansicht sind maßstäblich (orthografisch), Rasterweite 10 mm.`,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    content: [
      { type: "text" as const, text },
      ...r.images.map((data) => ({ type: "image" as const, data, mimeType: "image/png" })),
    ],
  };
}

/** Werkzeug render_model: im Browser rendern lassen, als Version speichern, Ergebnis für Claude aufbereiten. */
export async function renderAndStore(projectId: number, userId: number, scad_code: string, change_note?: string) {
  setStatus(projectId, "Modell wird gerendert …");
  const r = await requestRender(projectId, scad_code);
  setStatus(projectId, "Claude prüft das Ergebnis …");
  if (!r.ok || !r.parts?.length || !r.stats) {
    const log = (r.log ?? [])
      .filter((l) => /ERROR|WARNING|error/i.test(l) && !(r.error ?? "").includes(l))
      .slice(-30)
      .join("\n");
    await addMessage(projectId, "event", `Renderfehler: ${r.error ?? "unbekannt"}`);
    broadcast(projectId, { type: "event", text: `Renderfehler: ${r.error ?? "unbekannt"}` });
    return {
      isError: true,
      content: [{ type: "text" as const, text: `Rendern fehlgeschlagen: ${r.error ?? ""}\n${log}`.trim() }],
    };
  }
  const version = await createVersion(projectId, {
    code: scad_code,
    stats: r.stats,
    parts: r.parts,
    thumbnail: r.images?.[0],
    source: "claude",
    note: change_note,
    userId,
  });
  const objects = r.stats!.objects;
  const plates = r.stats!.plates ?? 1;
  const text = `Version ${version.nr} gespeichert – ${
    objects?.length ? `${objects.length} Druckobjekte${plates > 1 ? ` auf ${plates} Platten` : ""}` : fmt(r.stats!.size)
  }`;
  await addMessage(projectId, "event", text, null, version.id);
  broadcast(projectId, { type: "version", version, text });

  const w = warnings(r.stats);
  const logWarn = (r.log ?? []).filter((l) => /WARNING/.test(l)).slice(0, 15);
  const summary = [
    `Gerendert als Version ${version.nr}.`,
    ...(objects?.length
      ? [
          `Getrennte Druckobjekte – von der App automatisch auf ${plates} Platte(n) angeordnet und auf z = 0 gelegt ` +
            "(die Positionen in den Bildern stammen aus dieser Anordnung, nicht aus deinem Code):",
          ...objects.map((o) => `- ${o.label}: ${fmt(o.size)}${plates > 1 ? ` (Platte ${o.plate})` : ""}`),
        ]
      : [
          `Außenmaße (X × Y × Z): ${fmt(r.stats!.size)}`,
          `Min: [${r.stats!.min.map((n) => n.toFixed(2)).join(", ")}], Max: [${r.stats!.max.map((n) => n.toFixed(2)).join(", ")}]`,
        ]),
    `Volumen: ${(r.stats!.volume / 1000).toFixed(1)} cm³, Dreiecke: ${r.stats!.triangles}`,
    r.parts.length > 1 ? `Teile: ${r.parts.map((p) => p.label ?? p.name).join(", ")}` : "",
    w.length ? `WARNUNGEN:\n- ${w.join("\n- ")}` : "",
    logWarn.length ? `OpenSCAD-Meldungen:\n${logWarn.join("\n")}` : "",
    r.images && r.images.length >= 3
      ? "Bilder: 1) Schrägansicht von vorne rechts oben, 2) Ansicht von hinten links oben, " +
        (plates > 1
          ? `ab 3) je Druckplatte ein Blatt mit maßstäblichen Ansichten (oben, vorne, rechts, unten), Platte 1 bis ${r.images.length - 2}`
          : "3) maßstäbliche Ansichten (oben, vorne, rechts, unten)") +
        "; Maßstabsbalken in jeder Ansicht, Raster 10 mm." +
        (r.ghost ? ` Orange, halbtransparent zum Vergleich eingeblendet: ${String(r.ghost).slice(0, 80)}.` : "")
      : "Bilder: 1) Schrägansicht von vorne rechts oben, 2) Ansicht von hinten links oben.",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    content: [
      { type: "text" as const, text: summary },
      ...(r.images ?? []).map((data) => ({ type: "image" as const, data, mimeType: "image/png" })),
    ],
  };
}

// --- Konzeptphase: Rückfragen mit Auswahlknöpfen und Entwürfe zur Auswahl ---
// Beide werden als eigene Nachrichtenart gespeichert (Inhalt: JSON) und im Chat als Karte mit Knöpfen gezeigt.
// Die Antwort des Nutzers kommt als normale nächste Chat-Nachricht.

const END_TURN =
  "Beende jetzt deinen Zug: keine weiteren Werkzeugaufrufe, höchstens ein kurzer Satz. Die Antwort des Nutzers kommt als nächste Nachricht.";

const Question = z.object({
  frage: z.string().min(3).max(200).describe("Kurze, konkrete Frage"),
  optionen: z.array(z.string().min(1).max(80)).min(2).max(5).describe("2–5 kurze Antwortmöglichkeiten"),
  mehrfach: z.boolean().optional().describe("true, wenn mehrere Antworten zugleich passen"),
});

async function askUser(projectId: number, fragen: z.infer<typeof Question>[]) {
  const content = JSON.stringify({ fragen });
  const id = await addMessage(projectId, "question", content);
  broadcast(projectId, { type: "structured", id, role: "question", content });
  setStatus(projectId, "Wartet auf deine Antwort …");
  return { content: [{ type: "text" as const, text: `Die Fragen werden dem Nutzer mit Auswahlknöpfen angezeigt (er kann auch frei antworten). ${END_TURN}` }] };
}

const Draft = z.object({
  version: z.number().int().describe("Versionsnummer des Entwurfs (aus render_model)"),
  titel: z.string().min(1).max(60).describe("Kurzer Titel, z. B. „Flacher Anhänger mit Relief“"),
  beschreibung: z.string().max(240).describe("Ein Satz zur Idee des Entwurfs"),
});

async function presentDrafts(projectId: number, entwuerfe: z.infer<typeof Draft>[]) {
  const rows = await db.all<{ id: number; nr: number }>("SELECT id, nr FROM versions WHERE project_id = ?", [projectId]);
  const byNr = new Map(rows.map((r) => [Number(r.nr), Number(r.id)]));
  const missing = entwuerfe.filter((e) => !byNr.has(e.version)).map((e) => e.version);
  if (missing.length)
    return {
      isError: true,
      content: [{ type: "text" as const, text: `Version(en) ${missing.join(", ")} gibt es nicht. Vorhanden: ${[...byNr.keys()].join(", ") || "keine"}.` }],
    };
  const content = JSON.stringify({ entwuerfe: entwuerfe.map((e) => ({ ...e, versionId: byNr.get(e.version) })) });
  const id = await addMessage(projectId, "drafts", content);
  broadcast(projectId, { type: "structured", id, role: "drafts", content });
  setStatus(projectId, "Wartet auf deine Auswahl …");
  return { content: [{ type: "text" as const, text: `Die Entwürfe werden dem Nutzer als Karten zur Auswahl angezeigt. ${END_TURN}` }] };
}

/** `job` ist bereits in `hub.job` eingetragen (siehe Chat-Route) und wird am Ende in jedem Fall freigegeben. */
async function runJob(projectId: number, job: Job, userId: number, lang: Lang, message: string, currentCode?: string) {
  const h = hub(projectId);
  const usage = emptyUsage();
  const startedAt = Date.now();
  let jobStatus = "ok";
  let project: any;
  let latest: { scad_code: string } | undefined;
  broadcast(projectId, { type: "job_started" });
  setStatus(projectId, job.status);

  const cad = createSdkMcpServer({
    name: "cad",
    version: "1.0.0",
    alwaysLoad: true,
    tools: [
      tool(
        "render_model",
        "Rendert vollständigen OpenSCAD-Code zu einem 3D-Modell. Liefert Maße, Volumen, Warnungen und Bilder (Schrägansichten und maßstäbliche Ansichten oben/vorne/rechts/unten). Jede erfolgreiche Fassung wird als Version gespeichert und dem Nutzer angezeigt.",
        {
          scad_code: z.string().describe("Vollständiger OpenSCAD-Quellcode der ganzen Datei"),
          change_note: z.string().optional().describe("Kurz: was wurde gegenüber der vorigen Fassung geändert"),
        },
        ({ scad_code, change_note }) => {
          usage.renders++;
          return renderAndStore(projectId, userId, scad_code, change_note);
        },
      ),
      tool(
        "show_reference",
        "Zeigt eine hochgeladene Referenz des Projekts: bei 3D-Dateien Maße, Herkunft und vier Ansichten als Bilder, bei Fotos das Foto selbst.",
        { name: z.string().describe("Dateiname der Referenz, z. B. halter.stl, logo.svg oder foto.jpg") },
        ({ name }) => showReference(projectId, name),
      ),
      tool(
        "rueckfrage",
        "Stellt dem Nutzer 1–3 Rückfragen mit anklickbaren Antwortmöglichkeiten (Konzeptphase, nur bei gestalterisch offenen Aufträgen). Danach endet dein Zug; die Antworten kommen als nächste Nachricht.",
        { fragen: z.array(Question).min(1).max(3).describe("Die Fragen") },
        ({ fragen }) => askUser(projectId, fragen),
      ),
      tool(
        "entwuerfe_vorstellen",
        "Stellt 2–3 zuvor mit render_model gerenderte Entwürfe als Karten zur Auswahl vor. Danach endet dein Zug; der Nutzer wählt mit der nächsten Nachricht einen Entwurf.",
        { entwuerfe: z.array(Draft).min(2).max(3).describe("Die Entwürfe in der gewünschten Reihenfolge (A, B, C)") },
        ({ entwuerfe }) => presentDrafts(projectId, entwuerfe),
      ),
    ],
  });

  const workDir = config.agentDir;
  fs.mkdirSync(workDir, { recursive: true });

  const AUTH_HINT =
    "Claude-Anmeldung fehlgeschlagen. Bitte CLAUDE_CODE_OAUTH_TOKEN in der .env prüfen (am PC „claude setup-token“ ausführen) und den Server neu starten.";
  let reported = false; // Fehler schon im Chat gemeldet → Ausnahme danach nicht doppelt melden

  const run = async (resume: string | undefined) => {
    const fonts = (await listFonts()).map(fontSpec);
    const prompt = buildPrompt(project, h, message, currentCode, latest?.scad_code, !!resume, await projectRefs(projectId), fonts);
    const q = query({
      prompt,
      options: {
        systemPrompt: systemPrompt(fonts, lang),
        model: config.claudeModel,
        tools: [],
        mcpServers: { cad },
        allowedTools: ["mcp__cad__render_model", "mcp__cad__show_reference", "mcp__cad__rueckfrage", "mcp__cad__entwuerfe_vorstellen"],
        permissionMode: "dontAsk",
        settingSources: [],
        includePartialMessages: true,
        maxTurns: 40,
        cwd: workDir,
        env: agentEnv(),
        resume,
        abortController: job.abort,
      },
    });
    let authError = false;
    const streamState = { out: 0 };
    for await (const m of q) {
      if (m.type === "system" && m.subtype === "init") {
        if (m.session_id && m.session_id !== project.sdk_session_id) {
          project.sdk_session_id = m.session_id;
          await db.run("UPDATE projects SET sdk_session_id = ? WHERE id = ?", [m.session_id, projectId]);
        }
      } else if (m.type === "stream_event" && !m.parent_tool_use_id) {
        const ev: any = m.event;
        trackStreamEvent(usage, ev, streamState);
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
          job.partialText += ev.delta.text;
          broadcast(projectId, { type: "delta", text: ev.delta.text });
        }
      } else if (m.type === "assistant" && !m.parent_tool_use_id) {
        if (m.error === "authentication_failed") authError = true;
        if (m.error) continue; // Fehlermeldungen der CLI nicht als Claude-Antwort speichern
        const text = (m.message.content as any[])
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();
        if (text) {
          const id = await addMessage(projectId, "assistant", text);
          job.partialText = "";
          broadcast(projectId, { type: "assistant", id, text });
        }
        if ((m.message.content as any[]).some((b) => b.type === "tool_use")) setStatus(projectId, "Claude schreibt OpenSCAD-Code …");
      } else if (m.type === "rate_limit_event") {
        recordRateLimit(m.rate_limit_info);
      } else if (m.type === "result") {
        usage.sessionId = m.session_id;
        usage.cumCostUsd = m.total_cost_usd;
        usage.turns = (usage.turns ?? 0) + m.num_turns;
        usage.model = Object.keys(m.modelUsage ?? {})[0] ?? config.claudeModel;
        if (authError || m.subtype !== "success" || m.is_error) {
          const reason = authError
            ? AUTH_HINT
            : m.subtype === "error_max_turns"
              ? "Claude hat die maximale Anzahl an Arbeitsschritten erreicht – bitte mit einer kurzen Nachricht fortsetzen lassen."
              : `Claude hat abgebrochen (${m.subtype}).`;
          reported = true;
          jobStatus = authError ? "auth" : "fehler";
          await addMessage(projectId, "event", reason);
          broadcast(projectId, { type: "event", text: reason, error: true });
        }
      }
    }
  };

  try {
    project = await getProject(projectId);
    if (!project) throw new Error("Projekt nicht gefunden");
    latest = await db.get<{ scad_code: string }>(
      "SELECT scad_code FROM versions WHERE project_id = ? ORDER BY nr DESC LIMIT 1",
      [projectId],
    );
    try {
      await run(project.sdk_session_id || undefined);
    } catch (e: any) {
      // Sitzung nicht mehr vorhanden (z. B. nach Umzug auf das NAS) → frisch mit vollem Kontext starten.
      if (project?.sdk_session_id && !job.abort.signal.aborted && /No conversation found/i.test(String(e?.message))) {
        project.sdk_session_id = null;
        await db.run("UPDATE projects SET sdk_session_id = NULL WHERE id = ?", [projectId]);
        await run(undefined);
      } else throw e;
    }
  } catch (e: any) {
    jobStatus = job.abort.signal.aborted ? "abgebrochen" : "fehler";
    if (!reported) {
      const msg = String(e?.message ?? e);
      const text = job.abort.signal.aborted ? "Abgebrochen." : /authenticat/i.test(msg) ? AUTH_HINT : `Fehler: ${msg.slice(0, 500)}`;
      await addMessage(projectId, "event", text);
      broadcast(projectId, { type: "event", text, error: !job.abort.signal.aborted });
    }
  } finally {
    // Verbrauch erfassen (auch bei Abbruch – die bis dahin gezählten Token sind verbraucht).
    try {
      if (usage.input || usage.output || usage.cacheRead || usage.cacheWrite) {
        const cost = await recordJob(projectId, userId, jobStatus, usage, startedAt);
        const text = `Auftrag beendet · ${fmtTokens(usage.input + usage.cacheWrite + usage.cacheRead)} Eingabe-, ${fmtTokens(usage.output)} Ausgabe-Token${cost != null ? ` · ≈ ${cost.toFixed(2)} $ API-Gegenwert` : ""} · ${Math.round((Date.now() - startedAt) / 1000)} s`;
        await addMessage(projectId, "usage", text);
        broadcast(projectId, { type: "usage", text });
      }
    } catch (e) {
      console.error("Verbrauch konnte nicht gespeichert werden:", e);
    }
    for (const p of h.pending.values()) p.resolve({ ok: false, error: "Job beendet" });
    h.job = undefined;
    broadcast(projectId, { type: "job_done" });
  }
}

export function registerAgentRoutes(app: FastifyInstance) {
  app.get<{ Params: { id: string } }>("/api/projects/:id/events", (req, reply) => {
    const projectId = Number(req.params.id);
    const h = hub(projectId);
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    reply.raw.write("retry: 3000\n\n");
    h.clients.add(reply);
    // Aktuellen Zustand nachliefern (Seite neu geladen / später geöffnet).
    reply.raw.write(
      `data: ${JSON.stringify({
        type: "hello",
        running: !!h.job,
        status: h.job?.status ?? null,
        partialText: h.job?.partialText ?? "",
      })}\n\n`,
    );
    for (const p of h.pending.values())
      reply.raw.write(`data: ${JSON.stringify({ type: "render_request", reqId: p.reqId, code: p.code })}\n\n`);
    if (h.pending.size && h.job) setStatus(projectId, "Modell wird gerendert …");
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25_000);
    req.raw.on("close", () => {
      clearInterval(ping);
      h.clients.delete(reply);
    });
  });

  app.post<{ Params: { id: string }; Body: { message: string; currentCode?: string } }>(
    "/api/projects/:id/chat",
    async (req, reply) => {
      const projectId = Number(req.params.id);
      const message = String(req.body?.message ?? "").trim();
      if (!message) return reply.code(400).send({ error: "Nachricht fehlt" });
      if (!(await getProject(projectId))) return reply.code(404).send({ error: "Projekt nicht gefunden" });
      const h = hub(projectId);
      if (h.job) return reply.code(409).send({ error: "Claude arbeitet bereits an diesem Projekt" });
      // Sofort (ohne await dazwischen) belegen, damit ein zweiter schneller Aufruf den 409 bekommt.
      const job: Job = { abort: new AbortController(), status: "Claude denkt nach …", partialText: "" };
      h.job = job;
      try {
        const id = await addMessage(projectId, "user", message, req.user!.id);
        broadcast(projectId, { type: "user", id, text: message, userName: req.user!.name });
      } catch (e) {
        h.job = undefined;
        throw e;
      }
      void runJob(projectId, job, req.user!.id, req.user!.lang, message, req.body.currentCode).catch((e) => {
        console.error("Claude-Job fehlgeschlagen:", e);
        if (h.job === job) h.job = undefined;
      });
      return { ok: true };
    },
  );

  // Claude vergisst den bisherigen Verlauf: weniger Kontext → schneller und sparsamer. Der Chat bleibt sichtbar.
  app.post<{ Params: { id: string } }>("/api/projects/:id/new-session", async (req, reply) => {
    const projectId = Number(req.params.id);
    const p = await getProject(projectId);
    if (!p) return reply.code(404).send({ error: "Projekt nicht gefunden" });
    const h = hub(projectId);
    if (h.job) return reply.code(409).send({ error: "Claude arbeitet gerade – erst abbrechen oder warten." });
    await db.run("UPDATE projects SET sdk_session_id = NULL WHERE id = ?", [projectId]);
    // Ohne Sitzung schickt buildPrompt Briefing, Dateiliste und aktuellen Code wieder vollständig.
    h.briefingSent = undefined;
    h.refsSent = undefined;
    h.fontsSent = undefined;
    if (p.sdk_session_id) await deleteSession(p.sdk_session_id, { dir: config.agentDir }).catch(() => undefined);
    const text = "Neues Gespräch – Claude startet beim nächsten Auftrag ohne den bisherigen Verlauf (mit Briefing, Dateiliste und aktuellem Code).";
    await addMessage(projectId, "event", text);
    broadcast(projectId, { type: "event", text });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/projects/:id/abort", async (req) => {
    hub(Number(req.params.id)).job?.abort.abort();
    return { ok: true };
  });

  app.post<{ Params: { reqId: string }; Body: RenderResult }>("/api/render-results/:reqId", async (req, reply) => {
    const entry = pendingById.get(req.params.reqId);
    if (!entry) return reply.code(404).send({ error: "Auftrag nicht (mehr) offen" });
    entry.pending.resolve(req.body);
    // Andere Browser, die auf ihren Einsatz warten, brauchen nicht mehr zu rendern.
    broadcast(entry.projectId, { type: "render_done", reqId: req.params.reqId });
    return { ok: true };
  });
}
