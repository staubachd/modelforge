// Werkzeuge: kurze Claude-Aufrufe ohne Projekt, z. B. Vorschläge für den Namensschild-Assistenten, und die Anlass-Motive.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import fs from "node:fs";
import { config } from "./config.js";
import { agentEnv } from "./agent.js";
import { LANG_NAMES, type Lang } from "./settings.js";
import { emptyUsage, recordJob, recordRateLimit, trackStreamEvent } from "./usage.js";

/** Werkzeug-Aufrufe gehören zu keinem Modell – im Verbrauch zählen sie unter Projekt 0 (Monat/Benutzer). */
const TOOL_PROJECT_ID = 0;

const SignRequest = z.object({
  beschreibung: z.string().trim().min(3).max(1000),
  aktuell: z.record(z.string(), z.unknown()).optional(),
  schriften: z.object({ buchstabe: z.array(z.string()).max(60), name: z.array(z.string()).max(60) }),
  vorlagen: z.array(z.string()).max(20),
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const SignSuggestion = z.object({
  vorlage: z.string().optional(),
  buchstabe: z.string().max(3).optional(),
  name: z.string().max(40).optional(),
  schrift_buchstabe: z.string().optional(),
  schrift_name: z.string().optional(),
  buchstabe_hoehe: z.number().min(30).max(240).optional(),
  name_hoehe: z.number().min(6).max(80).optional(),
  tiefe: z.number().min(2).max(30).optional(),
  name_y: z.number().min(-150).max(150).optional(),
  farbe_buchstabe: hexColor.optional(),
  farbe_name: hexColor.optional(),
  druckart: z.enum(["mehrfarbig", "einleger"]).optional(),
  begruendung: z.string().max(400).optional(),
});

function signPrompt(r: z.infer<typeof SignRequest>, lang: Lang) {
  return `Du hilfst beim Gestalten eines 3D-gedruckten Namensschilds: ein großer Buchstabe (meist der Anfangsbuchstabe),
darüber ein Name in Schreibschrift. Gedruckt wird auf einem Bambu Lab X2D mit AMS (mehrfarbig möglich), Bauraum ${config.buildVolume.join(" × ")} mm.

Wunsch des Nutzers: """${r.beschreibung}"""

Aktuelle Einstellungen (JSON): ${JSON.stringify(r.aktuell ?? {})}

Wähle passende Einstellungen. Erlaubte Werte:
- vorlage: ${r.vorlagen.join(", ")} (Stil-Vorlage, die am besten passt)
- schrift_buchstabe: genau einer von ${r.schriften.buchstabe.map((f) => `"${f}"`).join(", ")}
- schrift_name: genau einer von ${r.schriften.name.map((f) => `"${f}"`).join(", ")}
- buchstabe_hoehe 30–240 mm, name_hoehe 6–80 mm (gut lesbar: etwa 18–30 % der Buchstabenhöhe, bei dünnen Schreibschriften eher mehr), tiefe 2–30 mm
- name_y: Verschiebung des Namens nach oben (positiv) oder unten, meist 0 bis −15 % der Buchstabenhöhe
- farbe_buchstabe, farbe_name: Hex-Farben (#RRGGBB) wie gängiges PLA-Filament, mit gutem Kontrast zueinander
- druckart: "mehrfarbig" (ein Stück, AMS) oder "einleger" (Name separat drucken und einsetzen, z. B. ohne AMS)
- buchstabe / name: nur setzen, wenn sie aus dem Wunsch hervorgehen (Buchstabe = Anfangsbuchstabe des Namens, falls nicht anders gewünscht)
Lass Felder weg, die du nicht ändern willst. Achte auf Druckbarkeit: sehr dünne Schriften nicht zu klein.

Antworte ausschließlich mit einem JSON-Objekt dieser Form, ohne weiteren Text:
{"vorlage": "...", "buchstabe": "E", "name": "Emma", "schrift_buchstabe": "...", "schrift_name": "...", "buchstabe_hoehe": 100,
 "name_hoehe": 22, "tiefe": 8, "name_y": 0, "farbe_buchstabe": "#RRGGBB", "farbe_name": "#RRGGBB", "druckart": "mehrfarbig",
 "begruendung": "ein kurzer Satz auf ${LANG_NAMES[lang]}, warum diese Wahl passt"}`;
}

/** Erstes vollständiges JSON-Objekt aus einer Antwort lesen (Claude setzt es gelegentlich in einen Code-Block). */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Claude hat keine Einstellungen geliefert.");
  return JSON.parse(text.slice(start, end + 1));
}

// --- Anlass-Motive ---

const OccasionRequest = z.object({
  beschreibung: z.string().trim().min(3).max(1000),
  aktuell: z.record(z.string(), z.unknown()).optional(),
  produkte: z.array(z.object({ key: z.string(), label: z.string(), hinweis: z.string() })).max(10),
  anlaesse: z.array(z.string()).max(30),
  motive: z.array(z.object({ zeichen: z.string().max(8), name: z.string().max(40), anlass: z.string().max(30) })).max(200),
  schriften: z.array(z.string()).max(60),
});

const OccasionSuggestion = z.object({
  produkt: z.string().optional(),
  anlass: z.string().optional(),
  motiv: z.string().max(8).optional(),
  text: z.string().max(40).optional(),
  schrift: z.string().optional(),
  groesse: z.number().min(15).max(200).optional(),
  linien: z.enum(["erhaben", "vertieft", "keine"]).optional(),
  farbe_basis: hexColor.optional(),
  farbe_motiv: hexColor.optional(),
  begruendung: z.string().max(400).optional(),
});

function occasionPrompt(r: z.infer<typeof OccasionRequest>, lang: Lang) {
  const byOccasion = new Map<string, string[]>();
  for (const m of r.motive) byOccasion.set(m.anlass, [...(byOccasion.get(m.anlass) ?? []), `${m.zeichen} ${m.name}`]);
  return `Du hilfst, ein 3D-gedrucktes Motiv zu einem Anlass zu gestalten. Das Motiv ist ein einfarbiges Emoji (Linien-Grafik),
daraus entsteht eine Silhouette mit Rand; die Motivlinien sind erhaben in zweiter Farbe (AMS) oder vertieft (einfarbig).
Gedruckt wird auf einem Bambu Lab X2D mit AMS, Bauraum ${config.buildVolume.join(" × ")} mm.

Wunsch des Nutzers: """${r.beschreibung}"""

Aktuelle Einstellungen (JSON): ${JSON.stringify(r.aktuell ?? {})}

Produkte (genau einen Schlüssel wählen):
${r.produkte.map((p) => `- ${p.key}: ${p.label} – ${p.hinweis}`).join("\n")}

Motive nach Anlass (motiv = genau eines dieser Zeichen, nichts anderes):
${[...byOccasion].map(([a, ms]) => `- ${a}: ${ms.join(", ")}`).join("\n")}

Weitere Felder:
- anlass: einer von ${r.anlaesse.join(", ")}
- text: kurzer Text unter dem Motiv (Name, Gruß, Datum; höchstens etwa 20 Zeichen, gut lesbar; Grüße auf ${LANG_NAMES[lang]}, falls nicht anders gewünscht) – leer lassen, wenn nicht passend
  oder beim Ausstecher; keine Emoji im Text
- schrift: genau eine von ${r.schriften.map((f) => `"${f}"`).join(", ")}
- groesse: Höhe des Motivs in mm (Anhänger 40–70, Aufsteller 60–120, Stecker 40–60, Ausstecher 50–90)
- linien: "erhaben" (zweifarbig), "vertieft" (einfarbig, z. B. ohne AMS) oder "keine"
- farbe_basis, farbe_motiv: Hex-Farben (#RRGGBB) wie gängiges PLA-Filament, mit gutem Kontrast, passend zum Anlass
Lass Felder weg, die du nicht ändern willst. Wenn der Wunsch kein Produkt nennt, wähle das naheliegendste.

Antworte ausschließlich mit einem JSON-Objekt dieser Form, ohne weiteren Text:
{"produkt": "anhaenger", "anlass": "ostern", "motiv": "🐰", "text": "Emma", "schrift": "Fredoka", "groesse": 60, "linien": "erhaben",
 "farbe_basis": "#RRGGBB", "farbe_motiv": "#RRGGBB", "begruendung": "ein kurzer Satz auf ${LANG_NAMES[lang]}, warum diese Wahl passt"}`;
}

/** Eine Nutzernachricht mit Bildern vor dem Text (Streaming-Eingabe des SDK – ein reiner Text-Prompt kann keine Bilder tragen). */
async function* withImages(text: string, images: string[]): AsyncIterable<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
        { type: "text" as const, text },
      ],
    },
  };
}

/**
 * Kurzer Claude-Aufruf ohne Werkzeuge, der genau ein JSON-Objekt liefern soll. `pick` prüft und bereinigt die Antwort.
 * Verbrauch wird unter Projekt 0 verbucht; Fehler werden als lesbare Meldung (502) zurückgegeben.
 */
async function suggest<T>(
  req: FastifyRequest,
  reply: FastifyReply,
  prompt: string,
  systemPrompt: string,
  pick: (json: unknown) => T,
  /** JPEG-Bilder (base64), die Claude vor dem Text sieht. */
  images: string[] = [],
) {
  const startedAt = Date.now();
  const usage = emptyUsage();
  const streamState = { out: 0 };
  let text = "";
  let status = "fertig";
  try {
    fs.mkdirSync(config.agentDir, { recursive: true });
    const q = query({
      prompt: images.length ? withImages(prompt, images) : prompt,
      options: {
        systemPrompt,
        model: config.claudeModel,
        tools: [],
        permissionMode: "dontAsk",
        settingSources: [],
        includePartialMessages: true,
        maxTurns: 1,
        cwd: config.agentDir,
        env: agentEnv(),
      },
    });
    for await (const m of q) {
      if (m.type === "stream_event") trackStreamEvent(usage, m.event, streamState);
      else if (m.type === "assistant" && !m.error)
        text += (m.message.content as any[]).filter((b) => b.type === "text").map((b) => b.text).join("");
      else if (m.type === "rate_limit_event") recordRateLimit(m.rate_limit_info);
      else if (m.type === "result") {
        usage.sessionId = m.session_id;
        usage.cumCostUsd = m.total_cost_usd;
        usage.turns = m.num_turns;
        usage.model = Object.keys(m.modelUsage ?? {})[0] ?? config.claudeModel;
        if (m.subtype !== "success" || m.is_error) status = "fehler";
      }
    }
    return pick(extractJson(text));
  } catch (e: any) {
    status = "fehler";
    const msg = String(e?.message ?? e);
    return reply.code(502).send({
      error: /authenticat/i.test(msg)
        ? "Claude-Anmeldung fehlgeschlagen – CLAUDE_CODE_OAUTH_TOKEN in der .env prüfen."
        : e instanceof z.ZodError || e instanceof SyntaxError
          ? "Claudes Vorschlag war unvollständig – bitte noch einmal versuchen."
          : `Vorschlag fehlgeschlagen: ${msg.slice(0, 300)}`,
    });
  } finally {
    await recordJob(TOOL_PROJECT_ID, req.user!.id, status, usage, startedAt).catch(() => undefined);
  }
}

export function registerToolRoutes(app: FastifyInstance) {
  app.post("/api/tools/namensschild/vorschlag", async (req, reply) => {
    const parsed = SignRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "Bitte kurz beschreiben, wie das Schild aussehen soll." });
    const r = parsed.data;
    return suggest(req, reply, signPrompt(r, req.user!.lang), "Du gestaltest 3D-druckbare Namensschilder und antwortest ausschließlich mit gültigem JSON.", (json) => {
      const suggestion = SignSuggestion.parse(json);
      // Nur Schriften übernehmen, die es wirklich gibt.
      if (suggestion.schrift_buchstabe && !r.schriften.buchstabe.includes(suggestion.schrift_buchstabe)) delete suggestion.schrift_buchstabe;
      if (suggestion.schrift_name && !r.schriften.name.includes(suggestion.schrift_name)) delete suggestion.schrift_name;
      if (suggestion.vorlage && !r.vorlagen.includes(suggestion.vorlage)) delete suggestion.vorlage;
      return suggestion;
    });
  });

  app.post("/api/tools/anlass/vorschlag", async (req, reply) => {
    const parsed = OccasionRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "Bitte kurz beschreiben, wofür das Motiv gedacht ist." });
    const r = parsed.data;
    return suggest(req, reply, occasionPrompt(r, req.user!.lang), "Du gestaltest 3D-druckbare Deko und Geschenke zu Anlässen und antwortest ausschließlich mit gültigem JSON.", (json) => {
      const s = OccasionSuggestion.parse(json);
      // Nur Werte übernehmen, die das Werkzeug kennt – das Motiv muss aus dem Katalog stammen (sonst fehlt es womöglich in der Schrift).
      if (s.motiv && !r.motive.some((m) => m.zeichen === s.motiv)) delete s.motiv;
      if (s.anlass && !r.anlaesse.includes(s.anlass)) delete s.anlass;
      if (s.schrift && !r.schriften.includes(s.schrift)) delete s.schrift;
      if (s.produkt && !r.produkte.some((p) => p.key === s.produkt)) delete s.produkt;
      return s;
    });
  });
}
