// Gemeinsamer Unterbau der Werkzeuge: Einstellungen mit Rückgängig, Rendern im Browser, Export und „Als Modell speichern“.
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { partPayload, renderModel, type RenderOutput } from "../openscad/render";
import type { Param, ParamValue } from "../openscad/params";
import { fontFilesFor } from "../openscad/fonts";
import { build3mf, groupObjects, mergeStl, saveFile, slug } from "../openscad/export";
import { snapshots, VIEWS } from "../openscad/snapshot";
import type { ParamPhase } from "../components/ParamPanel";
import { useUndoKeys } from "../components/useUndoKeys";
import { t, tx } from "../i18n";

export interface ToolSettings {
  values: Record<string, ParamValue>;
}

export interface SaveInfo {
  title: string;
  briefing: string;
  note: string;
  /** Läuft nach dem Anlegen des Projekts, vor der ersten Version (z. B. Referenzdateien hochladen); ein Rückgabewert ersetzt den Code. */
  prepare?: (projectId: number, out: RenderOutput) => Promise<string | void>;
}

/**
 * `code` wird aus den Einstellungen erzeugt; solange `ready` false ist (z. B. kein Text eingegeben), wird nicht gerendert.
 * Gerendert wird kurz entprellt, damit Tippen und Ziehen flüssig bleiben.
 * Werkzeuge, die ihr Netz selbst berechnen (z. B. aus einem Foto), geben `renderer` an; `renderKey` bestimmt dann,
 * wann neu gerendert wird (ohne Angabe: bei jeder Änderung des Codes).
 */
export function useToolModel<S extends ToolSettings>(opts: {
  initial: S;
  code: (s: S) => string;
  ready: (s: S) => boolean;
  buildVolume: [number, number, number];
  renderer?: (s: S) => Promise<RenderOutput>;
  renderKey?: (s: S) => string;
}) {
  const { buildVolume } = opts;
  const [settings, setSettings] = useState<S>(opts.initial);
  const history = useRef<{ undo: S[]; redo: S[] }>({ undo: [], redo: [] });
  const dragBase = useRef<S | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [out, setOut] = useState<RenderOutput | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [lastMs, setLastMs] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const lastRender = useRef<{ key: string; out: RenderOutput } | null>(null);
  const generation = useRef(0);
  const fitted = useRef(false); // Kamera nur beim ersten Modell einpassen, danach bleibt die Ansicht

  const code = opts.code(settings);
  const ready = opts.ready(settings);
  const keyOf = (s: S) => opts.renderKey?.(s) ?? opts.code(s);
  const key = keyOf(settings);

  const render = async (s: S) => {
    const gen = ++generation.current;
    const k = keyOf(s);
    setBusy(t("Rendere …"));
    let r: RenderOutput;
    if (opts.renderer) {
      // Eigener Renderer: einen Takt Luft lassen, damit „Rendere …“ erscheint, bevor die Rechnung den Thread belegt.
      await new Promise((res) => setTimeout(res, 0));
      r = await opts.renderer(s).catch((e: any) => ({ ok: false, error: String(e?.message ?? e), log: [], parts: [], ms: 0 }));
    } else {
      const src = opts.code(s);
      const files = await fontFilesFor(src).catch(() => undefined);
      r = await renderModel(src, files, buildVolume, { preview: true });
    }
    if (r.superseded || gen !== generation.current) return { ...r, superseded: true };
    lastRender.current = { key: k, out: r };
    setBusy(null);
    if (r.ok) {
      if (!fitted.current) {
        fitted.current = true;
        setFitKey((k) => k + 1);
      }
      setOut(r);
      setError(null);
      if (!r.cached) setLastMs(r.ms);
    } else setError(r.error ?? t("Fehler beim Rendern"));
    return r;
  };
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void render(settingsRef.current), 120);
    return () => clearTimeout(t);
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- Einstellungen ändern (mit Rückgängig) ---
  const commit = (next: S, base = settingsRef.current) => {
    history.current.undo.push(base);
    if (history.current.undo.length > 50) history.current.undo.shift();
    history.current.redo = [];
    setSettings(next);
  };
  const onParam = (p: Param, v: ParamValue, phase: ParamPhase = "final") => {
    const cur = settingsRef.current;
    const next = { ...cur, values: { ...cur.values, [p.name]: v } };
    if (phase === "live") {
      dragBase.current ??= cur;
      settingsRef.current = next;
      setSettings(next);
      return;
    }
    const base = dragBase.current ?? cur;
    dragBase.current = null;
    commit(next, base);
  };
  const undo = () => {
    const prev = history.current.undo.pop();
    if (!prev) return;
    history.current.redo.push(settingsRef.current);
    setSettings(prev);
  };
  const redo = () => {
    const next = history.current.redo.pop();
    if (!next) return;
    history.current.undo.push(settingsRef.current);
    setSettings(next);
  };
  useUndoKeys(undo, redo);

  // --- Ergebnis ---
  const current = async () => {
    const r = lastRender.current?.key === key && lastRender.current.out.ok ? lastRender.current.out : await render(settingsRef.current);
    if (!r.ok || !r.parts.length) throw new Error(r.error ?? t("Das Modell lässt sich nicht rendern."));
    return r;
  };

  const exportFile = async (kind: "3mf" | "stl", title: string) => {
    setExporting(true);
    try {
      const r = await current();
      const objects = groupObjects(r.parts, title);
      if (kind === "stl") return saveFile(mergeStl(objects.flatMap((o) => o.parts.map((p) => p.stl))), `${slug(title)}.stl`, "model/stl");
      const thumb = snapshots(r.parts, VIEWS.slice(0, 1), { lines: true })[0];
      saveFile(build3mf(title, objects, { thumbnail: Uint8Array.from(atob(thumb), (c) => c.charCodeAt(0)) }), `${slug(title)}.3mf`, "model/3mf");
    } catch (e: any) {
      alert(t("Export fehlgeschlagen: {error}", { error: tx(String(e.message ?? e)) }));
    } finally {
      setExporting(false);
    }
  };

  /** Legt ein Projekt mit dem aktuellen Stand als erster Version an und gibt dessen ID zurück. */
  const saveAsModel = async (info: SaveInfo): Promise<number | null> => {
    setSaving(true);
    try {
      const r = await current();
      const { id } = await api.createProject(info.title, info.briefing);
      const prepared = info.prepare ? await info.prepare(id, r) : undefined;
      await api.saveVersion(id, {
        code: prepared ?? code,
        stats: r.stats,
        parts: r.parts.map(partPayload),
        thumbnail: snapshots(r.parts, VIEWS.slice(0, 1), { lines: true })[0],
        note: info.note,
      });
      return id;
    } catch (e: any) {
      alert(tx(String(e.message ?? e)));
      return null;
    } finally {
      setSaving(false);
    }
  };

  return {
    settings,
    settingsRef,
    setSettings,
    commit,
    onParam,
    undo,
    redo,
    canUndo: history.current.undo.length > 0,
    canRedo: history.current.redo.length > 0,
    /** Noch nichts geändert – z. B. um eine Vorgabe nachträglich zu setzen, ohne Rückgängig-Schritt. */
    untouched: () => history.current.undo.length === 0,
    code,
    ready,
    out,
    busy,
    error,
    fitKey,
    live: lastMs != null && lastMs < 800,
    saving,
    exporting,
    exportFile,
    saveAsModel,
  };
}

export type ToolModel<S extends ToolSettings> = ReturnType<typeof useToolModel<S>>;
