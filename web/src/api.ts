import type { ModelStats } from "./openscad/render";
import { t, tx, type Lang } from "./i18n";

export interface User {
  id: number;
  name: string;
  /** Sprache des Benutzers – nur beim angemeldeten Benutzer in status() enthalten. */
  lang?: Lang;
}

export interface Version {
  id: number;
  nr: number;
  code: string;
  stats: ModelStats | null;
  parts: { name: string; label: string; color: string | null }[];
  source: "claude" | "manuell";
  note: string | null;
  createdBy: string | null;
  createdAt: number;
}

/** Hochgeladene Schrift (global). `spec` ist die Angabe für text(font="…"). */
export interface CustomFont {
  id: number;
  family: string;
  style: string;
  spec: string;
  fileName: string;
  originalName: string;
  size: number;
  createdBy: string | null;
  createdAt: number;
}

export interface Ref {
  id: number;
  name: string;
  originalName: string;
  origin: "eigen" | "fremd";
  kind: "modell" | "foto" | "vektor";
  stats: ModelStats | null; // bei Fotos null, bei SVG nur X/Y (2D)
  createdBy: string | null;
  createdAt: number;
}

export interface UsageTotals {
  jobs: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number;
}

export interface JobUsage {
  id: number;
  user: string | null;
  model: string | null;
  status: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number | null;
  renders: number;
  turns: number | null;
  startedAt: number;
  durationMs: number;
}

export interface ProjectUsage {
  totals: UsageTotals;
  jobs: JobUsage[];
}

export interface RateLimit {
  type: string;
  status: string;
  utilization?: number;
  resetsAt?: number;
  updatedAt: number;
}

export interface UsageOverview {
  month: UsageTotals;
  all: UsageTotals;
  monthPerUser: (UsageTotals & { user: string | null })[];
  rateLimits: RateLimit[];
}

export type StorageKind = "stl" | "3mf" | "png" | "scad" | "refs" | "other";

export interface StorageOverview {
  dataDir: string;
  /** So viele neueste Versionen je Modell behalten STL/3MF. */
  keepModelFiles: number;
  total: number;
  /** Dateien im Ablageordner außerhalb der Projektordner (z. B. SQLite am PC). */
  otherTotal: number;
  sizes: Record<StorageKind, number>;
  disk: { free: number; size: number } | null;
  projects: {
    /** null = Ordner ohne Projekt in der Datenbank */
    id: number | null;
    title: string | null;
    folder: string;
    total: number;
    files: number;
    sizes: Record<StorageKind, number>;
    /** Neueste zuerst. */
    versions: { nr: number; bytes: number; sizes: Record<StorageKind, number>; createdAt: number | null; source: string | null }[];
  }[];
}

export interface Message {
  id: number | string;
  /** question/drafts: Konzeptphase, Inhalt als JSON (siehe ConceptCards). */
  role: "user" | "assistant" | "event" | "usage" | "question" | "drafts";
  content: string;
  versionId?: number | null;
  userName?: string | null;
  createdAt: number;
  error?: boolean;
}

/** Im Modell markierte Stelle; Punkt in Koordinaten des OpenSCAD-Codes. */
export interface SpotPayload {
  nr: number;
  teil: string;
  label: string;
  punkt: number[];
  normale: number[];
  schnitt: boolean;
}

export interface ProjectSummary {
  id: number;
  title: string;
  status: string;
  tags: string;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  versions: number;
  cost_usd: number;
  tokens: number;
  foreign_refs: number;
}

export interface Project {
  id: number;
  title: string;
  briefing: string;
  status: string;
  tags: string;
  folder: string;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  versions: Version[];
  messages: Message[];
  usage: ProjectUsage;
  refs: Ref[];
}

export const STATUS_LABELS: Record<string, string> = {
  entwurf: t("Entwurf"),
  testdruck: t("Testdruck"),
  freigegeben: t("Freigegeben"),
  verkauf: t("Im Verkauf"),
  archiv: t("Archiv"),
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.includes("/login")) window.dispatchEvent(new Event("ai3d:logout"));
    throw new ApiError(res.status, tx(data?.error as string | undefined) ?? t("Fehler {status}", { status: res.status }));
  }
  return data as T;
}

export const api = {
  status: () => call<{ setupNeeded: boolean; user: User | null; users: User[] }>("GET", "/api/status"),
  setup: (name: string) => call<User>("POST", "/api/setup", { name }),
  login: (name: string) => call<User>("POST", "/api/login", { name }),
  logout: () => call("POST", "/api/logout"),
  users: () => call<User[]>("GET", "/api/users"),
  saveSettings: (lang: Lang) => call<{ lang: Lang }>("PUT", "/api/settings", { lang }),
  addUser: (name: string) => call("POST", "/api/users", { name }),

  projects: (q = "", status = "") =>
    call<ProjectSummary[]>("GET", `/api/projects?${new URLSearchParams({ ...(q && { q }), ...(status && { status }) })}`),
  createProject: (title: string, briefing: string) => call<{ id: number }>("POST", "/api/projects", { title, briefing }),
  project: (id: number) => call<Project>("GET", `/api/projects/${id}`),
  updateProject: (id: number, patch: Partial<Pick<Project, "title" | "briefing" | "status" | "tags">>) =>
    call("PATCH", `/api/projects/${id}`, patch),
  deleteProject: (id: number) => call("DELETE", `/api/projects/${id}`),
  usage: () => call<UsageOverview>("GET", "/api/usage"),
  projectUsage: (id: number) => call<ProjectUsage>("GET", `/api/projects/${id}/usage`),
  storage: () => call<StorageOverview>("GET", "/api/storage"),
  pruneStorage: () => call<{ freed: number }>("POST", "/api/storage/prune"),
  uploadRef: (id: number, body: unknown) => call<Ref>("POST", `/api/projects/${id}/refs`, body),
  deleteRef: (refId: number) => call("DELETE", `/api/refs/${refId}`),
  refStl: async (refId: number) => {
    const res = await fetch(`/api/refs/${refId}/stl`, { credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, t("Datei konnte nicht geladen werden ({status})", { status: res.status }));
    return new Uint8Array(await res.arrayBuffer());
  },
  saveVersion: (id: number, body: unknown) => call<Version>("POST", `/api/projects/${id}/versions`, body),
  fonts: () => call<CustomFont[]>("GET", "/api/fonts"),
  uploadFont: (originalName: string, data: string) => call<CustomFont>("POST", "/api/fonts", { originalName, data }),
  deleteFont: (fontId: number) => call("DELETE", `/api/fonts/${fontId}`),
  fontFile: async (fontId: number) => {
    const res = await fetch(`/api/fonts/${fontId}/file`, { credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, t("Schrift konnte nicht geladen werden ({status})", { status: res.status }));
    return new Uint8Array(await res.arrayBuffer());
  },
  /** Im Browser erzeugte 3MF im Projektordner auf dem NAS ablegen. */
  store3mf: (versionId: number, data: string) => call("POST", `/api/versions/${versionId}/3mf`, { data }),

  chat: (id: number, message: string, currentCode?: string, marked?: { spots: SpotPayload[]; images: string[] }) =>
    call("POST", `/api/projects/${id}/chat`, { message, currentCode, ...marked }),
  abort: (id: number) => call("POST", `/api/projects/${id}/abort`),
  /** Neues Modell ab einer Version (ohne Angabe: neueste) – Code, Briefing, Tags und Dateien. */
  duplicateProject: (id: number, versionId?: number) =>
    call<{ id: number }>("POST", `/api/projects/${id}/duplicate`, { versionId }),
  /** Claude vergisst den bisherigen Gesprächsverlauf (Chat bleibt sichtbar). */
  newSession: (id: number) => call("POST", `/api/projects/${id}/new-session`),
  renderResult: (reqId: string, body: unknown) => call("POST", `/api/render-results/${reqId}`, body),

  /** Namensschild-Assistent: Claude schlägt aus einer Beschreibung Einstellungen vor. */
  signSuggestion: (body: {
    beschreibung: string;
    aktuell: Record<string, unknown>;
    schriften: { buchstabe: string[]; name: string[] };
    vorlagen: string[];
  }) => call<SignSuggestion>("POST", "/api/tools/namensschild/vorschlag", body),

  /** Anlass-Motive: Claude wählt aus einer Beschreibung Produkt, Motiv, Text und Farben. */
  occasionSuggestion: (body: {
    beschreibung: string;
    aktuell: Record<string, unknown>;
    produkte: { key: string; label: string; hinweis: string }[];
    anlaesse: string[];
    motive: { zeichen: string; name: string; anlass: string }[];
    schriften: string[];
  }) => call<OccasionSuggestion>("POST", "/api/tools/anlass/vorschlag", body),

};

export interface OccasionSuggestion {
  produkt?: string;
  anlass?: string;
  motiv?: string;
  text?: string;
  schrift?: string;
  groesse?: number;
  linien?: "erhaben" | "vertieft" | "keine";
  farbe_basis?: string;
  farbe_motiv?: string;
  begruendung?: string;
}

export interface SignSuggestion {
  vorlage?: string;
  buchstabe?: string;
  name?: string;
  schrift_buchstabe?: string;
  schrift_name?: string;
  buchstabe_hoehe?: number;
  name_hoehe?: number;
  tiefe?: number;
  name_y?: number;
  farbe_buchstabe?: string;
  farbe_name?: string;
  druckart?: "mehrfarbig" | "einleger";
  begruendung?: string;
}
