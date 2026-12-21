import { useEffect, useRef, useState } from "react";
import type { Param } from "../openscad/params";
import { probeParams, type ParamEffect } from "../openscad/paramProbe";

/** Nach einer Code-Änderung so lange warten, bevor neu ausgewertet wird (Regler ziehen, tippen). */
const DEBOUNCE_MS = 900;
const CACHE_SIZE = 4;

export interface ParamProbeState {
  effects: Map<string, ParamEffect>;
  /** Läuft gerade: erledigt / gesamt. */
  progress: { done: number; total: number } | null;
  failed: boolean;
}

// Über Projektwechsel hinweg: Rückgängig oder ein erneutes Einschalten braucht keine neue Auswertung.
const cache = new Map<string, Map<string, ParamEffect>>();

/**
 * Wertet bei eingeschaltetem `enabled` die Regler des Codes im Hintergrund aus. Bis neue Ergebnisse
 * da sind, bleiben die vorigen stehen – so springen die Markierungen beim Ziehen nicht weg.
 */
export function useParamProbe(
  enabled: boolean,
  code: string,
  params: Param[],
  getFiles: (code: string) => Promise<Record<string, Uint8Array> | undefined>,
  bed: [number, number, number],
): ParamProbeState {
  const [state, setState] = useState<ParamProbeState>({ effects: new Map(), progress: null, failed: false });
  const filesRef = useRef(getFiles);
  filesRef.current = getFiles;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const key = `${bed.join("x")}|${code}`;

  useEffect(() => {
    if (!enabled || !code.trim()) {
      setState((s) => (s.progress ? { ...s, progress: null } : s));
      return;
    }
    const list = paramsRef.current;
    const hit = cache.get(key);
    if (hit && hit.size === list.length) {
      cache.delete(key);
      cache.set(key, hit);
      setState({ effects: hit, progress: null, failed: false });
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      if (!list.length) return setState({ effects: new Map(), progress: null, failed: false });
      const found = new Map<string, ParamEffect>();
      setState((s) => ({ ...s, progress: { done: 0, total: list.length }, failed: false }));
      try {
        const files = await filesRef.current(code).catch(() => undefined);
        const ok = await probeParams(code, list, files, bed, ctrl.signal, (e) => {
          found.set(e.name, e);
          // Neue Ergebnisse ersetzen die alten einzeln; Regler, die es nicht mehr gibt, fallen weg.
          setState((s) => {
            const effects = new Map(s.effects);
            effects.set(e.name, e);
            for (const k of effects.keys()) if (!list.some((p) => p.name === k)) effects.delete(k);
            return { effects, progress: { done: found.size, total: list.length }, failed: false };
          });
        });
        if (ctrl.signal.aborted) return;
        if (ok) {
          cache.set(key, found);
          if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
          setState({ effects: found, progress: null, failed: false });
        } else setState((s) => ({ ...s, progress: null, failed: true }));
      } catch {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, progress: null, failed: true }));
      }
    }, hit ? 0 : DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}
