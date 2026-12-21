import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { api, STATUS_LABELS, type Message, type Project, type ProjectUsage, type Ref, type Version } from "../api";
import {
  partPayload,
  renderModel,
  toBase64,
  type Diagnostic,
  type ModelStats,
  type RenderedPart,
  type RenderOutput,
} from "../openscad/render";
import { modelImages, snapshots, VIEWS } from "../openscad/snapshot";
import { build3mf, exportBase, groupObjects, mergeStl, saveFile, slug } from "../openscad/export";
import { strToU8, zipSync, type Zippable } from "fflate";
import { parseParams, parseParts, setParam, type Param, type ParamValue } from "../openscad/params";
import Viewer, { type ParamMapProps } from "./Viewer";
import { useParamProbe } from "./useParamProbe";
import PrintCheck from "./PrintCheck";
import SplitButton from "./SplitButton";
import Chat from "./Chat";
import { startKey } from "./concept";
import Splitter, { loadLeftWidth } from "./Splitter";
import { useUndoKeys } from "./useUndoKeys";
import ParamPanel, { type ParamMarks, type ParamPhase } from "./ParamPanel";
import CodeEditor from "./CodeEditor";
import Versions from "./Versions";
import { fmtUsd, fmtTokens, ProjectUsageDialog, totalTokens } from "./UsageDialogs";
import RefsPanel from "./RefsPanel";
import RefUpload, { isRefFile, type RefUploadResult } from "./RefUpload";
import { addImportToCode, importCode } from "../tools/importModel";
import CodeDiff from "./CodeDiff";
import { fontFilesFor } from "../openscad/fonts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type Tab = "chat" | "code" | "files" | "versions" | "briefing";

const INSPECTOR_KEY = "ai3d-inspector";
function loadInspector() {
  try {
    return localStorage.getItem(INSPECTOR_KEY) !== "0";
  } catch {
    return true;
  }
}

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** So viele der neuesten Versionen stehen in der Leiste unter der 3D-Ansicht. */
const STRIP_MAX = 5;

/** Rendert ein Modell schneller als das, laufen die Regler schon beim Ziehen mit. */
const LIVE_MAX_MS = 800;

/** So lange warten Tabs, die den Claude-Auftrag nicht selbst geschickt haben, bevor sie beim Rendern einspringen. */
const HELPER_DELAY_MS = 20_000;

// „Dieser Tab hat den laufenden Claude-Auftrag geschickt“ – in sessionStorage, damit es ein Neuladen übersteht.
const jobKey = (id: number) => `ai3d-job-${id}`;
const myJobs = new Set<number>(); // Rückfall, falls sessionStorage gesperrt ist
function jobIsMine(id: number) {
  if (myJobs.has(id)) return true;
  try {
    return sessionStorage.getItem(jobKey(id)) === "1";
  } catch {
    return false;
  }
}
function setJobMine(id: number, mine: boolean) {
  if (mine) myJobs.add(id);
  else myJobs.delete(id);
  try {
    if (mine) sessionStorage.setItem(jobKey(id), "1");
    else sessionStorage.removeItem(jobKey(id));
  } catch {
    // nur im Speicher gemerkt
  }
}

interface Props {
  id: number;
  buildVolume: [number, number, number];
  back: () => void;
  /** Titel für die Pfadzeile im Kopf der App. */
  onTitle?: (title: string) => void;
}

export default function ProjectView({ id, buildVolume, back, onTitle }: Props) {
  const [project, setProject] = useState<Project | null>(null);
  const [leftWidth, setLeftWidth] = useState(loadLeftWidth);
  const [loadError, setLoadError] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [tab, setTab] = useState<Tab>("chat");
  // Rechte Spalte (Regler, Druckprüfung, Teile, Herkunft) – ein- und ausblendbar, gemerkt pro Browser.
  const [inspector, setInspectorState] = useState(loadInspector);
  const setInspector = (on: boolean) => {
    setInspectorState(on);
    try {
      localStorage.setItem(INSPECTOR_KEY, on ? "1" : "0");
    } catch {
      // nur für diese Sitzung
    }
  };
  const [overhangShown, setOverhangShown] = useState(false);

  // Code im Editor und die Version, auf der er basiert („gespeichert“).
  const [code, setCode] = useState("");
  const [shown, setShown] = useState<{ versionId: number | null; code: string }>({ versionId: null, code: "" });
  const codeRef = useRef(code);
  codeRef.current = code;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  // Eigene Änderungen, die ein Entwurf von Claude im Editor ersetzt hat – wiederherstellbar.
  const [stash, setStash] = useState<string | null>(null);
  const sentCode = useRef<string | null>(null); // mit der letzten eigenen Chat-Nachricht geschickter Code
  const claudeCode = useRef<string | null>(null); // zuletzt von Claude angezeigter Code
  const [draft, setDraft] = useState(""); // Chat-Entwurf, überlebt Tab-Wechsel

  // Angezeigtes Modell
  const [parts, setParts] = useState<RenderedPart[]>([]);
  const [stats, setStats] = useState<ModelStats | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  // Dauer des letzten echten Renders – bei schnellen Modellen rendern die Regler schon beim Ziehen.
  const [lastMs, setLastMs] = useState<number | null>(null);
  const [fitKey, setFitKey] = useState(0);
  // Beim Öffnen wird nicht automatisch gerendert – bis zum ersten Render zeigt der Viewer Bild + Button.
  const [needsRender, setNeedsRender] = useState(false);
  const lastRender = useRef<{ code: string; out: RenderOutput } | null>(null);
  const lastOk = useRef<RenderOutput | null>(null);
  const renderSeq = useRef(0);

  // Claude-Job
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [partialText, setPartialText] = useState("");

  const [usage, setUsage] = useState<ProjectUsage | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  // Referenzdateien (hochgeladene STL/3MF). Die Bytes werden nur bei Bedarf geladen und gemerkt.
  const [refs, setRefs] = useState<Ref[]>([]);
  const refsRef = useRef<Ref[]>([]);
  const refBytes = useRef(new Map<number, Uint8Array>());
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const uploadFromChat = useRef(false); // Upload über den Chat → danach im Chat bleiben
  // Orangefarbener Vergleich im Viewer: eine Referenzdatei oder eine frühere Version.
  // `name` beschreibt ihn für Claude, `label` für den Hinweis im Viewer.
  const [ghost, setGhost] = useState<{
    kind: "ref" | "version";
    id: number;
    name: string;
    label: string;
    geometry: THREE.BufferGeometry;
  } | null>(null);
  const [ghostVisible, setGhostVisible] = useState(true);
  const [comparingBusy, setComparingBusy] = useState(false);
  const [diffWith, setDiffWith] = useState<Version | null>(null);
  // Für Claudes Kontrollbilder: der Vergleich, der gerade im Viewer zu sehen ist.
  const visibleGhost = useRef<{ name: string; geometry: THREE.BufferGeometry } | null>(null);
  visibleGhost.current = ghost && ghostVisible ? ghost : null;
  const updateRefs = (r: Ref[]) => {
    refsRef.current = r;
    setRefs(r);
  };

  const refData = async (r: Ref) => {
    let b = refBytes.current.get(r.id);
    if (!b) refBytes.current.set(r.id, (b = await api.refStl(r.id)));
    return b;
  };

  /** Referenzdateien, die der Code per import() nutzt, und hochgeladene Schriften, die er nennt. */
  const filesFor = async (src: string) => {
    const files: Record<string, Uint8Array> = await fontFilesFor(src);
    for (const r of refsRef.current) if (r.kind !== "foto" && src.includes(r.name)) files[r.name] = await refData(r);
    return files;
  };

  // Der technische Teile-Schalter "part" wird nicht als Regler angezeigt – die App rendert alle Teile selbst.
  const params = useMemo(() => {
    const all = parseParams(code);
    return parseParts(code).length ? all.filter((p) => p.name !== "part") : all;
  }, [code]);
  // „Regler im Modell“: Wirkung jedes Reglers im Hintergrund auswerten und am Modell zeigen.
  const [paramMapOn, setParamMapOn] = useState(false);
  const [paramHover, setParamHover] = useState<string | null>(null);
  const [paramPick, setParamPick] = useState<string | null>(null);
  const probe = useParamProbe(paramMapOn, code, params, (src) => filesFor(src), buildVolume);
  const paramNr = useMemo(() => new Map(params.map((p, i) => [p.name, i + 1])), [params]);
  const paramMarkList = useMemo(
    () => params.map((p) => ({ name: p.name, nr: paramNr.get(p.name)!, label: p.description || p.name, effect: probe.effects.get(p.name) })),
    [params, paramNr, probe.effects],
  );
  const paramActive = paramMapOn ? (paramHover ?? paramPick) : null;
  const paramMap: ParamMapProps = {
    on: paramMapOn,
    onToggle: (on) => {
      setParamMapOn(on);
      setParamHover(null);
      setParamPick(null);
      // Nummern stehen auch an den Reglern – die rechte Spalte dazu einblenden.
      if (on && !inspector) setInspector(true);
    },
    marks: paramMarkList,
    progress: probe.progress,
    failed: probe.failed,
    active: paramActive,
    selected: paramPick,
    onHover: setParamHover,
    onSelect: setParamPick,
  };
  const paramMarks: ParamMarks | undefined = paramMapOn
    ? { nr: paramNr, effects: probe.effects, active: paramActive, selected: paramPick, onHover: setParamHover, onSelect: setParamPick }
    : undefined;
  const dirty = code.trim() !== shown.code.trim();
  const bedRef = useRef(buildVolume);
  bedRef.current = buildVolume;

  /** `preview`: darf übersprungen werden, wenn inzwischen ein neuerer Render angefordert wurde. */
  const display = useCallback(async (src: string, opts: { fit?: boolean; label?: string; preview?: boolean } = {}) => {
    setBusy(opts.label ?? "Rendere …");
    setNeedsRender(false);
    const files = await filesFor(src).catch(() => undefined);
    // Erst nach dem await zählen, damit renderSeq und die Render-Warteschlange dieselbe Reihenfolge haben.
    const seq = ++renderSeq.current;
    const prev = lastOk.current?.stats;
    const out = await renderModel(src, files, bedRef.current, { preview: opts.preview });
    if (out.superseded) return out; // der neuere Render aktualisiert die Anzeige
    lastRender.current = { code: src, out };
    if (out.ok) lastOk.current = out;
    // Einpassen beim ersten Modell oder wenn sich die Größe stark geändert hat.
    const fit =
      opts.fit ??
      (!prev ||
        (out.ok && out.stats!.size.some((s, i) => Math.abs(s - prev.size[i]) > Math.max(prev.size[i], s) * 0.5)));
    if (seq === renderSeq.current) {
      setBusy(null);
      setDiagnostics(out.diagnostics ?? []);
      if (out.ok) {
        setParts(out.parts);
        setStats(out.stats);
        setRenderError(null);
        if (!out.cached) setLastMs(out.ms);
        if (fit) setFitKey((k) => k + 1);
      } else {
        setRenderError(out.error ?? "Fehler beim Rendern");
      }
    }
    return out;
  }, []);

  // Rückgängig/Wiederholen für Regler-Änderungen (der Code-Editor hat sein eigenes).
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  const dragBase = useRef<string | null>(null); // Code vor einem Live-Ziehen
  const [, setHistoryTick] = useState(0);
  const clearHistory = () => {
    undoStack.current = [];
    redoStack.current = [];
    dragBase.current = null;
    setHistoryTick((n) => n + 1);
  };

  const showVersion = useCallback(
    (v: Version, fit = false, render = true) => {
      clearHistory();
      setCode(v.code);
      setShown({ versionId: v.id, code: v.code });
      if (render) return void display(v.code, { fit, preview: true });
      // Ohne Render: gespeicherte Maße anzeigen, gerendert wird erst per Button.
      setStats(v.stats ?? undefined);
      setNeedsRender(true);
      setFitKey((k) => k + 1);
    },
    [display],
  );

  // Projekt laden
  useEffect(() => {
    let cancelled = false;
    api
      .project(id)
      .then((p) => {
        if (cancelled) return;
        setProject(p);
        setMessages(p.messages);
        setVersions(p.versions);
        setUsage(p.usage);
        updateRefs(p.refs);
        const last = p.versions[p.versions.length - 1];
        if (last) showVersion(last, true, false);
        else setFitKey((k) => k + 1);
      })
      .catch((e) => setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [id, showVersion]);

  useEffect(() => {
    if (project) onTitle?.(project.title);
  }, [project?.title]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onTitle?.(""), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Live-Ereignisse vom Server (Claude-Text, Render-Aufträge, neue Versionen)
  useEffect(() => {
    const es = new EventSource(`/api/projects/${id}/events`);
    const addMsg = (m: Message) => setMessages((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]));
    let closed = false;
    let connectedBefore = false;
    const active = new Set<string>(); // Render-Aufträge, die dieser Tab gerade bearbeitet
    const done = new Set<string>(); // von irgendeinem Browser bereits erledigt

    const handleRender = async (reqId: string, src: string) => {
      if (active.has(reqId) || done.has(reqId)) return;
      active.add(reqId);
      try {
        // Gerendert wird im Tab, der den Auftrag geschickt hat. Andere Tabs springen nur ein,
        // wenn der nach einer Weile noch nicht geliefert hat (z. B. geschlossen).
        if (!jobIsMine(id)) {
          await new Promise((r) => setTimeout(r, HELPER_DELAY_MS));
          if (closed || done.has(reqId)) return;
        }
        // Eigene, ungespeicherte Änderungen, die Claude nicht kennt, nicht einfach verwerfen.
        const cur = codeRef.current;
        if (cur.trim() && cur.trim() !== shownRef.current.code.trim() && cur !== sentCode.current && cur !== claudeCode.current)
          setStash(cur);
        claudeCode.current = src;
        clearHistory();
        setCode(src);
        const out = await display(src, { label: "Rendere Claudes Entwurf …" });
        const ghostNow = visibleGhost.current;
        const body = out.ok
          ? {
              ok: true,
              log: out.log.slice(-200),
              stats: out.stats,
              parts: out.parts.map(partPayload),
              images: modelImages(out.parts, out.stats, ghostNow?.geometry),
              ghost: ghostNow?.name,
            }
          : { ok: false, error: out.error, log: out.log.slice(-200) };
        await api.renderResult(reqId, body).catch(() => undefined); // 404 = anderer Browser war schneller
      } finally {
        active.delete(reqId);
      }
    };

    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      switch (ev.type) {
        case "hello":
          setRunning(ev.running);
          setStatus(ev.status);
          setPartialText(ev.partialText ?? "");
          if (!ev.running) setJobMine(id, false);
          // Nach einem Verbindungsabbruch verpasste Nachrichten und Versionen nachladen.
          if (connectedBefore)
            void api
              .project(id)
              .then((p) => {
                if (closed) return;
                setMessages(p.messages);
                setVersions(p.versions);
                setUsage(p.usage);
                updateRefs(p.refs);
              })
              .catch(() => undefined);
          connectedBefore = true;
          break;
        case "render_done":
          done.add(ev.reqId);
          break;
        case "job_started":
          setRunning(true);
          setPartialText("");
          break;
        case "status":
          setStatus(ev.status);
          break;
        case "user":
          addMsg({ id: ev.id, role: "user", content: ev.text, userName: ev.userName, createdAt: Date.now() });
          break;
        case "delta":
          setPartialText((t) => t + ev.text);
          break;
        case "assistant":
          setPartialText("");
          addMsg({ id: ev.id, role: "assistant", content: ev.text, createdAt: Date.now() });
          break;
        case "structured":
          addMsg({ id: ev.id, role: ev.role, content: ev.content, createdAt: Date.now() });
          break;
        case "event":
          addMsg({ id: `e${Date.now()}${Math.random()}`, role: "event", content: ev.text, error: ev.error, createdAt: Date.now() });
          break;
        case "version": {
          const v: Version = ev.version;
          setVersions((vs) => (vs.some((x) => x.id === v.id) ? vs : [...vs, v]));
          setShown({ versionId: v.id, code: v.code });
          addMsg({ id: `v${v.id}`, role: "event", content: ev.text, versionId: v.id, createdAt: Date.now() });
          break;
        }
        case "render_request":
          void handleRender(ev.reqId, ev.code);
          break;
        case "usage":
          addMsg({ id: `u${Date.now()}`, role: "usage", content: ev.text, createdAt: Date.now() });
          void api.projectUsage(id).then(setUsage).catch(() => undefined);
          break;
        case "refs":
          void api.project(id).then((p) => updateRefs(p.refs)).catch(() => undefined);
          break;
        case "job_done":
          setRunning(false);
          setStatus(null);
          setPartialText("");
          setJobMine(id, false);
          break;
      }
    };
    return () => {
      closed = true;
      es.close();
    };
  }, [id, display]);

  const send = async (text: string) => {
    try {
      sentCode.current = codeRef.current;
      setJobMine(id, true);
      await api.chat(id, text, codeRef.current || undefined);
      return true;
    } catch (e: any) {
      setJobMine(id, false);
      alert(e.message);
      return false;
    }
  };

  const newSession = async () => {
    if (!confirm("Neues Gespräch beginnen?\n\nClaude vergisst den bisherigen Verlauf und startet beim nächsten Auftrag mit Briefing, Dateiliste und aktuellem Code. Der Chat bleibt hier sichtbar."))
      return;
    try {
      await api.newSession(id);
    } catch (e: any) {
      alert(e.message);
    }
  };

  /** Andere Version öffnen – ungespeicherte Änderungen nur nach Rückfrage verwerfen. */
  const pickVersion = (v: Version) => {
    if (dirty && code.trim() && code.trim() !== v.code.trim() && !confirm("Ungespeicherte Änderungen im Code verwerfen und die Version öffnen?"))
      return false;
    showVersion(v);
    return true;
  };

  /** Entwurf gewählt: Version öffnen und Claude mit genau deren Code als aktuellem Stand Bescheid geben. */
  const chooseDraft = (versionId: number, text: string) => {
    const v = versions.find((x) => x.id === versionId);
    if (!v || !pickVersion(v)) return;
    codeRef.current = v.code;
    void send(text);
  };

  // Nach dem geführten Briefing startet die Konzeptphase automatisch (Auftrag liegt in der Sitzung bereit).
  useEffect(() => {
    if (!project) return;
    const key = startKey(id);
    let start: string | null = null;
    try {
      start = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
    } catch {
      /* ohne Sitzungsspeicher kein Autostart */
    }
    // Die Meldungen zu den mitgeschickten Bildern („Foto hochgeladen“) zählen nicht als Gespräch.
    if (start && messages.every((m) => m.role === "event")) void send(start);
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const restoreStash = () => {
    if (stash == null) return;
    setCode(stash);
    setStash(null);
    void display(stash, { preview: true });
  };

  /** Code setzen und rendern (Regler, Rückgängig). */
  const applyCode = (next: string) => {
    codeRef.current = next; // mehrere Live-Änderungen vor dem nächsten React-Render bauen aufeinander auf
    setCode(next);
    void display(next, { preview: true });
  };

  const pushUndo = (before: string) => {
    undoStack.current.push(before);
    if (undoStack.current.length > 50) undoStack.current.shift();
    redoStack.current = [];
    setHistoryTick((n) => n + 1);
  };

  const onParam = (p: Param, v: ParamValue, phase: ParamPhase = "final") => {
    const before = codeRef.current;
    const next = setParam(before, p, v);
    if (phase === "live") dragBase.current ??= before;
    else {
      // Ein Rückgängig-Schritt je abgeschlossener Änderung, beim Ziehen ab dem Stand vor dem Ziehen.
      const base = dragBase.current ?? before;
      dragBase.current = null;
      if (base !== next) pushUndo(base);
    }
    if (next !== before) applyCode(next);
  };

  // Standardwerte der Regler = Werte der gespeicherten Version
  const paramDefaults = useMemo(() => new Map(parseParams(shown.code).map((p) => [p.name, p.value])), [shown.code]);

  const resetAllParams = () => {
    let next = codeRef.current;
    for (const p of parseParams(next)) {
      const def = paramDefaults.get(p.name);
      if (def !== undefined && def !== p.value) next = setParam(next, p, def);
    }
    if (next === codeRef.current) return;
    pushUndo(codeRef.current);
    applyCode(next);
  };

  const undo = () => {
    const prev = undoStack.current.pop();
    if (prev === undefined) return;
    redoStack.current.push(codeRef.current);
    setHistoryTick((n) => n + 1);
    applyCode(prev);
  };

  const redo = () => {
    const next = redoStack.current.pop();
    if (next === undefined) return;
    undoStack.current.push(codeRef.current);
    setHistoryTick((n) => n + 1);
    applyCode(next);
  };

  // Strg+Z / Strg+Y im Parameter-Tab
  useUndoKeys(undo, redo, inspector);

  /** Aktuellen Editor-Stand als neue Version speichern (rendert vorher, falls nötig). */
  const saveVersion = async (note = "Manuell angepasst (Regler/Editor)"): Promise<Version | null> => {
    const src = codeRef.current;
    setSaving(true);
    try {
      const out = lastRender.current?.code === src ? lastRender.current.out : await display(src);
      if (!out.ok) {
        alert("Speichern nicht möglich – der Code rendert nicht fehlerfrei.");
        return null;
      }
      const v = await api.saveVersion(id, {
        code: src,
        stats: out.stats,
        parts: out.parts.map(partPayload),
        thumbnail: snapshots(out.parts, VIEWS.slice(0, 1), { lines: true })[0],
        note,
      });
      setVersions((vs) => [...vs, v]);
      setShown({ versionId: v.id, code: v.code });
      return v;
    } catch (e: any) {
      alert(e.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  /**
   * Hochgeladene 3D-Datei als eigenes Druckobjekt in den aktuellen Code einbauen, rendern und als Version speichern.
   * Die Verteilung auf eine oder mehrere Platten übernimmt das Rendern (getrennte Objekte per @objekt).
   */
  const addToModel = async (add: NonNullable<RefUploadResult["add"]>) => {
    if (running) return alert("Claude arbeitet gerade an diesem Modell – die Datei liegt unter „Dateien“ und lässt sich danach einbauen.");
    let next: string;
    try {
      next = codeRef.current.trim()
        ? addImportToCode(codeRef.current, { fileName: add.fileName, modelTitle: project?.title ?? "Modell", parts: add.parts })
        : importCode(add.fileName, add.parts);
    } catch (e: any) {
      setTab("files");
      return alert(`Die Datei liegt jetzt unter „Dateien“, ließ sich aber nicht automatisch einbauen: ${e.message}\nBitte Claude im Chat, sie einzubauen.`);
    }
    clearHistory();
    codeRef.current = next;
    setCode(next);
    const out = await display(next, { label: "Rendere mit der neuen Datei …", fit: true });
    if (!out.ok)
      return alert(
        `Die Datei ist im Code eingebaut, das Modell rendert aber nicht: ${out.error ?? "unbekannter Fehler"}\n` +
          "Der Stand ist noch nicht gespeichert – im Code-Tab prüfen oder Claude fragen.",
      );
    await saveVersion(`Datei hinzugefügt: ${add.fileName}`);
  };

  const download = async (kind: "3mf" | "stl" | "scad" | "zip") => {
    if (!project) return;
    let version = versions.find((v) => v.id === shown.versionId) ?? null;
    if (dirty || !version) {
      if (!confirm("Der aktuelle Stand ist noch nicht gespeichert. Jetzt als neue Version speichern und exportieren?")) return;
      version = await saveVersion();
      if (!version) return;
    }
    // Die Dateien entstehen hier im Browser aus dem gerenderten Modell – der NAS wäre dafür
    // viel zu langsam und wäre währenddessen für alle blockiert.
    setExporting(kind);
    await new Promise((r) => setTimeout(r, 30)); // „Export läuft“ erst anzeigen, dann rechnen
    try {
      const title = project.title;
      const base = exportBase(title, version.nr);
      if (kind === "scad") return saveFile(version.code, `${base}.scad`, "text/plain;charset=utf-8");

      const out = lastRender.current?.code === version.code && lastRender.current.out.ok ? lastRender.current.out : await display(version.code);
      if (!out.ok || !out.parts.length) throw new Error(out.error ?? "Das Modell lässt sich nicht rendern.");
      const objects = groupObjects(out.parts, title);
      const meshParts = objects.flatMap((o) => o.parts);

      if (kind === "stl") return saveFile(mergeStl(meshParts.map((p) => p.stl)), `${base}.stl`, "model/stl");
      if (kind === "3mf") {
        const thumb = snapshots(out.parts, VIEWS.slice(0, 1), { lines: true })[0];
        const data = build3mf(title, objects, {
          thumbnail: Uint8Array.from(atob(thumb), (c) => c.charCodeAt(0)),
          designer: project.createdBy ?? undefined,
        });
        saveFile(data, `${base}.3mf`, "model/3mf");
        // Kopie im Projektordner auf dem NAS ablegen (über die Freigabe erreichbar) – im Hintergrund.
        void api.store3mf(version.id, toBase64(data)).catch((e) => console.warn("3MF nicht auf dem NAS abgelegt:", e));
        return;
      }
      // zip: SCAD + jedes Teil als STL + per import() eingebundene Referenzdateien
      const files: Zippable = { [`${base}.scad`]: strToU8(version.code) };
      for (const p of meshParts) files[`${base}-${slug(p.name)}.stl`] = new Uint8Array(p.stl);
      for (const r of refsRef.current)
        if (r.kind !== "foto" && version.code.includes(r.name)) files[r.name] = await refData(r);
      saveFile(zipSync(files, { level: 1 }), `${base}.zip`, "application/zip");
    } catch (e: any) {
      alert(`Export fehlgeschlagen: ${e.message ?? e}`);
    } finally {
      setExporting(null);
    }
  };

  const patch = async (p: Partial<Pick<Project, "title" | "briefing" | "status" | "tags">>) => {
    setProject((pr) => (pr ? { ...pr, ...p } : pr));
    await api.updateProject(id, p).catch((e) => alert(e.message));
  };

  const remove = async () => {
    const question =
      `Modell „${project?.title}“ endgültig löschen?\n\n` +
      "Alle Versionen, Dateien und der Chatverlauf werden entfernt. Das kann nicht rückgängig gemacht werden.";
    if (!project || !confirm(question)) return;
    try {
      await api.deleteProject(id);
      back();
    } catch (e: any) {
      alert(e.message);
    }
  };

  /** Frühere Version orange einblenden – im Browser neu gerendert (alte STL-Dateien werden auf dem NAS aufgeräumt). */
  const toggleVersionGhost = async (v: Version) => {
    if (ghost?.kind === "version" && ghost.id === v.id) return setGhost(null);
    setComparingBusy(true);
    try {
      const out = await renderModel(v.code, await filesFor(v.code), bedRef.current, { background: true });
      if (!out.ok) throw new Error(out.error ?? "Version lässt sich nicht rendern");
      // Kopie: der Viewer gibt die Geometrie des Vergleichs frei, die Teile können aber noch angezeigt werden.
      const geos = out.parts.map((p) => p.geometry);
      const geometry = geos.length === 1 ? geos[0].clone() : mergeGeometries(geos, false);
      if (!geometry) throw new Error("Teile ließen sich nicht zusammenführen");
      setGhost({ kind: "version", id: v.id, name: `frühere Version ${v.nr}`, label: `Version ${v.nr}`, geometry });
      setGhostVisible(true);
    } catch (e: any) {
      alert(`Vergleich nicht möglich: ${e.message}`);
    } finally {
      setComparingBusy(false);
    }
  };

  /** Code-Vergleich: die aktuelle Version mit ihrer Vorgängerin, sonst die gewählte mit dem Editor-Stand. */
  const diffInfo = (() => {
    if (!diffWith) return null;
    const cur = diffWith.id === shown.versionId && !dirty;
    if (cur) {
      const prev = versions.filter((x) => x.nr < diffWith.nr).pop();
      return {
        oldTitle: prev ? `Version ${prev.nr}` : "leer",
        oldCode: prev?.code ?? "",
        newTitle: `Version ${diffWith.nr}`,
        newCode: diffWith.code,
      };
    }
    const shownV = versions.find((x) => x.id === shown.versionId);
    return {
      oldTitle: `Version ${diffWith.nr}`,
      oldCode: diffWith.code,
      newTitle: dirty || !shownV ? "aktueller Editor-Stand" : `Version ${shownV.nr}`,
      newCode: code,
    };
  })();

  const duplicate = async (v?: Version) => {
    const which = v ?? versions.find((x) => x.id === shown.versionId) ?? versions[versions.length - 1];
    const note = dirty ? "\n\nHinweis: Ungespeicherte Änderungen im Editor werden nicht übernommen." : "";
    if (!confirm(`Neues Modell als Kopie anlegen${which ? ` (ab Version ${which.nr})` : ""}?\nBriefing, Tags und Dateien werden übernommen, der Chat nicht.${note}`))
      return;
    try {
      const r = await api.duplicateProject(id, which?.id);
      window.location.hash = `#/p/${r.id}`;
    } catch (e: any) {
      alert(e.message);
    }
  };

  const toggleGhost = async (r: Ref) => {
    if (ghost?.kind === "ref" && ghost.id === r.id) return setGhost(null);
    try {
      const data = await refData(r);
      const geometry = new STLLoader().parse(data.slice().buffer);
      setGhost({ kind: "ref", id: r.id, name: `Referenzdatei „${r.name}“`, label: "Referenz", geometry });
      setGhostVisible(true);
      if (!parts.length) setFitKey((k) => k + 1);
    } catch (e: any) {
      alert(e.message);
    }
  };

  const deleteRef = async (r: Ref) => {
    const used = codeRef.current.includes(r.name)
      ? "\n\nAchtung: Der aktuelle Code bindet diese Datei per import() ein und rendert danach nicht mehr."
      : "";
    if (!confirm("Datei „" + r.name + "“ aus dem Projekt löschen?" + used)) return;
    try {
      await api.deleteRef(r.id);
      refBytes.current.delete(r.id);
      if (ghost?.kind === "ref" && ghost.id === r.id) setGhost(null);
      updateRefs(refsRef.current.filter((x) => x.id !== r.id));
    } catch (e: any) {
      alert(e.message);
    }
  };

  if (loadError) return <div className="empty">{loadError}</div>;
  if (!project) return <div className="empty">Lade …</div>;

  const current = versions.find((v) => v.id === shown.versionId);
  const foreign = refs.filter((r) => r.origin === "fremd");
  const usesRefs = refs.some((r) => code.includes(r.name));

  const nextNr = Math.max(0, ...versions.map((v) => v.nr)) + 1;
  const statusSelect = (
    <select className="status-select" aria-label="Status" title="Status ändern" value={project.status} onChange={(e) => patch({ status: e.target.value })}>
      {Object.entries(STATUS_LABELS).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );

  return (
    <div
      className="project-page"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0];
        if (!f) return;
        e.preventDefault();
        if (isRefFile(f)) setUploadFile(f);
        else alert("Nur STL-, 3MF- und SVG-Dateien sowie Fotos können hochgeladen werden.");
      }}
    >
      {uploadFile && (
        <RefUpload
          projectId={id}
          file={uploadFile}
          onCancel={() => {
            uploadFromChat.current = false;
            setUploadFile(null);
          }}
          canAdd={!running}
          colorOffset={Math.max(1, parts.length)}
          onDone={({ refs: added, add }) => {
            setUploadFile(null);
            const ids = new Set(added.map((x) => x.id));
            updateRefs([...refsRef.current.filter((x) => !ids.has(x.id)), ...added]);
            if (add) {
              // Bytes sind schon da – nicht gleich wieder vom Server laden
              for (const x of added) if (add.stls[x.name]) refBytes.current.set(x.id, add.stls[x.name]);
              uploadFromChat.current = false;
              void addToModel(add);
              return;
            }
            const r = added[0];
            if (uploadFromChat.current) {
              // Im Chat bleiben und die Datei im Entwurf nennen, damit Claude sie sich sicher ansieht.
              const hint = `(siehe ${r.kind === "foto" ? "Foto" : "Datei"} ${r.name})`;
              setDraft((d) => (d.trim() ? `${d.trimEnd()} ${hint}` : `${hint} `));
            } else setTab("files");
            uploadFromChat.current = false;
            if (!parts.length && r.kind === "modell") void toggleGhost(r); // ohne Modell gleich die Datei zeigen
          }}
        />
      )}
      {usageOpen && usage && <ProjectUsageDialog usage={usage} close={() => setUsageOpen(false)} />}
      {diffInfo && <CodeDiff {...diffInfo} close={() => setDiffWith(null)} />}

      <section className="model-bar" aria-label="Modell">
        <div className="model-title">
          <input
            className="title-input"
            aria-label="Titel"
            defaultValue={project.title}
            key={project.title}
            size={Math.max(project.title.length, 8)}
            onBlur={(e) => e.target.value.trim() && e.target.value !== project.title && patch({ title: e.target.value.trim() })}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            title="Titel ändern"
          />
          <div className="model-meta">
            <span>
              {current ? `Version ${current.nr} vom ${fmtTime(current.createdAt)}` : versions.length ? "Ungespeicherter Stand" : "Noch keine Version"}
            </span>
            {statusSelect}
            {foreign.length > 0 && (
              <span
                className="chip foreign-chip"
                title={"Enthält fremde Datei(en): " + foreign.map((r) => r.originalName).join(", ") + " – das Ergebnis darf nicht verkauft werden."}
              >
                Fremddatei – nur privat
              </span>
            )}
          </div>
        </div>
        <div className="model-actions">
          {exporting && <span className="muted small">Export läuft …</span>}
          <button
            className={`icon-btn ${inspector ? "on" : ""}`}
            aria-pressed={inspector}
            onClick={() => setInspector(!inspector)}
            title={inspector ? "Regler und Druckprüfung ausblenden" : "Regler und Druckprüfung einblenden"}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 4h16v16H4zM15 4v16" />
            </svg>
            <span>Regler</span>
          </button>
          <button onClick={() => void duplicate()} disabled={!versions.length} title="Neues Modell als Kopie anlegen (angezeigte Version, Briefing, Tags, Dateien)">
            Duplizieren
          </button>
          <SplitButton
            label={
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
                </svg>
                Export 3MF
              </>
            }
            title="3MF für Bambu Studio (bei Teilen: mehrteilig)"
            disabled={!code || !!exporting}
            onClick={() => void download("3mf")}
            menuLabel="Weitere Formate"
            items={[
              { label: "STL", title: "Alle Teile als eine STL", onClick: () => void download("stl") },
              { label: "SCAD", title: "OpenSCAD-Quelltext", onClick: () => void download("scad") },
              ...(parts.length > 1 || usesRefs
                ? [{ label: "ZIP", title: "SCAD + jedes Teil als STL + eingebundene Referenzdateien", onClick: () => void download("zip") }]
                : []),
            ]}
          />
        </div>
      </section>

      <div className={`project ${inspector ? "with-inspector" : ""}`} style={leftWidth ? ({ "--left-w": `${leftWidth}px` } as CSSProperties) : undefined}>
        <aside className="left" aria-label="Gespräch und Quellen">
          <nav className="tabs" role="tablist">
            {(
              [
                ["chat", "Gespräch", 0],
                ["code", "Code", 0],
                ["files", "Dateien", refs.length],
                ["briefing", "Briefing", 0],
              ] as [Tab, string, number][]
            ).map(([t, label, count]) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {label}
                {count > 0 && <span className="count">{count}</span>}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === "chat" && (
              <Chat
                messages={messages}
                partialText={partialText}
                running={running}
                status={status}
                draft={draft}
                onDraft={setDraft}
                onSend={send}
                onAbort={() => void api.abort(id)}
                onShowVersion={(vid) => {
                  const v = versions.find((x) => x.id === vid);
                  if (v) pickVersion(v);
                }}
                onChooseDraft={chooseDraft}
                briefing={project?.briefing}
                onAttach={(f) => {
                  if (!isRefFile(f)) return alert("Nur Fotos sowie STL-, 3MF- und SVG-Dateien können hochgeladen werden.");
                  uploadFromChat.current = true;
                  setUploadFile(f);
                }}
                onNewSession={() => void newSession()}
              />
            )}
            {tab === "code" && <CodeEditor code={code} onChange={setCode} onRender={() => void display(codeRef.current, { preview: true })} diagnostics={diagnostics} />}
            {tab === "files" && (
              <RefsPanel
                refs={refs}
                ghostId={ghost?.kind === "ref" ? ghost.id : null}
                onPick={setUploadFile}
                onToggleGhost={(r) => void toggleGhost(r)}
                onDelete={(r) => void deleteRef(r)}
              />
            )}
            {tab === "versions" && (
              <div className="panel-head">
                <span>Alle Versionen</span>
                <button className="link-btn" onClick={() => setTab("chat")}>
                  Schließen
                </button>
              </div>
            )}
            {tab === "versions" && (
              <Versions
                versions={versions}
                current={shown.versionId}
                comparing={ghost?.kind === "version" ? ghost.id : null}
                comparingBusy={comparingBusy}
                onSelect={pickVersion}
                onCompare={(v) => void toggleVersionGhost(v)}
                onDiff={setDiffWith}
                onDuplicate={(v) => void duplicate(v)}
              />
            )}
            {tab === "briefing" && (
              <div className="brief">
                <label className="brief-field">
                  Briefing
                  <textarea
                    rows={9}
                    defaultValue={project.briefing}
                    placeholder="Zweck, Zielgruppe, Maße, Material, Farben, Stil, Verkaufskanal …"
                    onBlur={(e) => e.target.value !== project.briefing && patch({ briefing: e.target.value })}
                  />
                </label>
                <label className="brief-field">
                  Schlagwörter
                  <input
                    placeholder="z. B. büro, geschenk"
                    defaultValue={project.tags}
                    onBlur={(e) => e.target.value !== project.tags && patch({ tags: e.target.value })}
                  />
                </label>
                <div className="brief-meta">
                  <span title="Ordner in der Modell-Ablage">Ordner: {project.folder}</span>
                  <span>
                    Angelegt{project.createdBy ? ` von ${project.createdBy}` : ""} am {fmtTime(project.createdAt)}
                  </span>
                </div>
                <div className="brief-danger">
                  <button className="danger-btn" onClick={remove} title="Dieses Modell endgültig löschen">
                    Modell löschen
                  </button>
                  <span className="muted small">Entfernt alle Versionen, Dateien und das Gespräch.</span>
                </div>
              </div>
            )}
          </div>
        </aside>

        <Splitter onChange={setLeftWidth} />

        <Viewer
          parts={parts}
          stats={stats}
          ghost={ghost?.geometry}
          ghostLabel={ghost?.label}
          ghostVisible={ghostVisible}
          onGhostVisible={setGhostVisible}
          buildVolume={buildVolume}
          busy={busy}
          error={renderError}
          fitKey={fitKey}
          overhang={overhangShown}
          onOverhang={setOverhangShown}
          paramMap={params.length ? paramMap : undefined}
          pending={
            needsRender
              ? {
                  // Das Vorschaubild auf dem NAS gehört zur neuesten Version.
                  thumbnail: current && current.id === versions[versions.length - 1]?.id ? `/api/projects/${id}/thumb?t=${current.createdAt}` : undefined,
                  onRender: () => void display(codeRef.current, { fit: true, preview: true }),
                }
              : undefined
          }
          foot={
            <>
              <button
                className={`stage-foot-label ${tab === "versions" ? "active" : ""}`}
                onClick={() => setTab(tab === "versions" ? "chat" : "versions")}
                title="Alle Versionen links anzeigen – mit Vergleich, Code-Diff und „Als neues Modell“"
              >
                Versionen
              </button>
              {versions.length === 0 && <span className="muted small">noch keine</span>}
              {versions.length > STRIP_MAX && (
                <button className="vmore" onClick={() => setTab("versions")} title="Alle Versionen mit Vergleich und Code-Diff">
                  +{versions.length - STRIP_MAX}
                </button>
              )}
              {versions.slice(-STRIP_MAX).map((v) => (
                <button
                  key={v.id}
                  className={`vchip ${v.id === shown.versionId ? "current" : ""}`}
                  aria-current={v.id === shown.versionId}
                  onClick={() => pickVersion(v)}
                  title={`Version ${v.nr}${v.note ? ` – ${v.note}` : ""}`}
                >
                  <img src={`/api/versions/${v.id}/png`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
                  <span>v{v.nr}</span>
                </button>
              ))}
              {dirty && code && <span className="vchip vchip-new" aria-hidden="true">neu</span>}
              {stash != null && (
                <span className="stash-note">
                  Claudes Entwurf hat deine ungespeicherten Änderungen ersetzt.
                  <button className="small-btn" onClick={restoreStash}>
                    Wiederherstellen
                  </button>
                  <button className="link-btn" onClick={() => setStash(null)} aria-label="Hinweis schließen" title="Hinweis schließen">
                    ×
                  </button>
                </span>
              )}
              {dirty && code && (
                <span className="edit-state">
                  <span className="dot" />
                  Nicht gespeichert
                  {current && (
                    <button onClick={() => showVersion(current)}>
                      Verwerfen
                    </button>
                  )}
                  <button className="primary" disabled={saving} onClick={() => void saveVersion()}>
                    Als Version {nextNr} speichern
                  </button>
                </span>
              )}
            </>
          }
        />

        {inspector && (
          <aside className="inspector" aria-label="Regler und Druckprüfung">
            <section className="insp-section insp-params">
              <h2>Regler</h2>
              <ParamPanel
                params={params}
                defaults={paramDefaults}
                live={lastMs != null && lastMs < LIVE_MAX_MS}
                onChange={onParam}
                onResetAll={resetAllParams}
                onUndo={undo}
                onRedo={redo}
                canUndo={undoStack.current.length > 0}
                canRedo={redoStack.current.length > 0}
                marks={paramMarks}
              />
            </section>
            <section className="insp-section">
              <h2>Druckprüfung</h2>
              <PrintCheck
                parts={parts}
                stats={stats}
                buildVolume={buildVolume}
                error={renderError}
                needsRender={needsRender}
                overhangShown={overhangShown}
                onShowOverhang={setOverhangShown}
              />
            </section>
            {parts.length > 1 && (
              <section className="insp-section">
                <h2>Teile</h2>
                <ul className="part-list">
                  {parts.map((p) => (
                    <li key={p.name}>
                      <span className="part-swatch" style={{ background: p.color }} />
                      {p.label}
                    </li>
                  ))}
                </ul>
                <p className="muted small">Das Filament pro Teil weist du beim 3MF in Bambu Studio zu.</p>
              </section>
            )}
            <section className="insp-section">
              <h2>Herkunft</h2>
              {foreign.length > 0 ? (
                <p className="warn-text">
                  Enthält fremde Datei(en): {foreign.map((r) => r.originalName).join(", ")}. Das Ergebnis darf nicht verkauft werden.
                </p>
              ) : (
                <p>Keine Fremddatei im Projekt.</p>
              )}
              {usage && usage.totals.jobs > 0 && (
                <button className="link-btn inline" onClick={() => setUsageOpen(true)} title="Claude-Verbrauch dieses Modells (API-Gegenwert)">
                  {usage.totals.jobs} Aufträge, {fmtTokens(totalTokens(usage.totals))} Token, ≈ {fmtUsd(usage.totals.costUsd)}
                </button>
              )}
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
