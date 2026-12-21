import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Param, ParamValue } from "../openscad/params";
import type { ParamEffect } from "../openscad/paramProbe";
import { isTranslated, rich, t, tx } from "../i18n";

/** `live`: Zwischenwert beim Ziehen (kein Rückgängig-Schritt); `final`: abgeschlossene Änderung. */
export type ParamPhase = "live" | "final";

/** Höchstens alle … ms beim Ziehen neu rendern. */
const LIVE_INTERVAL_MS = 120;

function NumberControl({ p, live, onChange }: { p: Param; live: boolean; onChange: (v: ParamValue, phase: ParamPhase) => void }) {
  // Lokaler Wert, damit Tippen im Zahlenfeld flüssig bleibt.
  const [v, setV] = useState(String(p.value));
  const vRef = useRef(v);
  const dragging = useRef(false);
  const touchDrag = useRef(false);
  const rangeRef = useRef<HTMLInputElement>(null);
  const lastSent = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Während des Ziehens nicht vom Code überschreiben lassen, sonst springt der Regler zurück.
  useEffect(() => {
    if (!dragging.current) setV((vRef.current = String(p.value)));
  }, [p.value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // iOS-Safari zieht den Regler nur, wenn genau der Knopf getroffen wird, und ignoriert Tippen auf die Leiste.
  // Darum Touch selbst auswerten (siehe onPointerDown) und das native Verhalten unterbinden.
  const hasRange = !!p.range;
  useEffect(() => {
    const el = rangeRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => e.preventDefault();
    el.addEventListener("touchstart", block, { passive: false });
    return () => el.removeEventListener("touchstart", block);
  }, [hasRange]);

  const num = (s: string) => Number(s.replace(",", "."));
  const commit = (s: string, afterDrag = false) => {
    const n = num(s);
    // Nach einem Live-Ziehen steht der Wert schon im Code – trotzdem melden, damit ein Rückgängig-Schritt entsteht.
    if (!Number.isNaN(n) && (n !== p.value || afterDrag)) onChange(n, "final");
  };
  const sendLive = (s: string) => {
    clearTimeout(timer.current);
    const wait = LIVE_INTERVAL_MS - (performance.now() - lastSent.current);
    const send = () => {
      lastSent.current = performance.now();
      const n = num(s);
      if (!Number.isNaN(n)) onChange(n, "live");
    };
    if (wait <= 0) send();
    else timer.current = setTimeout(send, wait);
  };
  const endDrag = (s: string) => {
    const wasLive = dragging.current && live;
    dragging.current = false;
    touchDrag.current = false;
    clearTimeout(timer.current);
    commit(s, wasLive);
  };
  const update = (s: string) => {
    setV((vRef.current = s));
    if (live && dragging.current) sendLive(s);
  };
  /** Fingerposition auf der Leiste in einen Wert umrechnen (auf `step` gerundet). */
  const fromPointer = (e: PointerEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const b = el.getBoundingClientRect();
    const min = Number(el.min), max = Number(el.max), step = Number(el.step) || 1;
    const t = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
    const n = Math.min(max, Math.max(min, min + Math.round((t * (max - min)) / step) * step));
    const dec = (el.step.split(".")[1] ?? "").length;
    update(String(Number(n.toFixed(dec))));
  };

  return (
    <div className="param-number">
      {p.range && (
        <input
          ref={rangeRef}
          type="range"
          min={p.range.min}
          max={p.range.max}
          step={p.range.step ?? (Number.isInteger(p.value) ? 1 : 0.1)}
          value={Number(v)}
          onPointerDown={(e) => {
            dragging.current = true;
            if (e.pointerType === "mouse") return; // mit der Maus funktioniert der native Regler
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            touchDrag.current = true;
            fromPointer(e);
          }}
          onPointerMove={(e) => touchDrag.current && fromPointer(e)}
          onChange={(e) => update(e.target.value)}
          onPointerUp={(e) => endDrag(touchDrag.current ? vRef.current : e.currentTarget.value)}
          onPointerCancel={() => touchDrag.current && endDrag(vRef.current)}
          onKeyUp={(e) => commit((e.target as HTMLInputElement).value)}
        />
      )}
      <input
        type="number"
        value={v}
        step={p.range?.step ?? "any"}
        onChange={(e) => setV((vRef.current = e.target.value))}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit((e.target as HTMLInputElement).value)}
      />
    </div>
  );
}

interface Props {
  params: Param[];
  /** Werte der gespeicherten Version (zum Zurücksetzen). */
  defaults: Map<string, ParamValue>;
  /** Beim Ziehen mitrendern (nur bei schnellen Modellen sinnvoll). */
  live: boolean;
  onChange: (p: Param, v: ParamValue, phase?: ParamPhase) => void;
  onResetAll: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Ersetzt den Hinweis unter der Leiste (z. B. im Namensschild-Assistenten). */
  note?: string;
  /** „Regler im Modell“ ist an: Nummern wie im 3D-Modell, Überfahren hebt die Wirkung hervor. */
  marks?: ParamMarks;
}

export interface ParamMarks {
  nr: Map<string, number>;
  effects: Map<string, ParamEffect>;
  active: string | null;
  selected: string | null;
  onHover: (name: string | null) => void;
  onSelect: (name: string | null) => void;
}

function MarkBadge({ p, marks }: { p: Param; marks: ParamMarks }) {
  const e = marks.effects.get(p.name);
  const nr = marks.nr.get(p.name);
  const silent = e && e.status !== "ok";
  return (
    <button
      type="button"
      className={`pm-dot ${silent ? "silent" : ""} ${!e ? "pending" : ""} ${marks.selected === p.name ? "selected" : ""}`}
      onClick={(ev) => {
        ev.preventDefault();
        marks.onSelect(marks.selected === p.name ? null : p.name);
      }}
      title={
        !e
          ? t("Wird noch ausgewertet …")
          : e.status === "none"
            ? t("Keine sichtbare Wirkung am Modell")
            : e.status === "error"
              ? t("Probewert ließ sich nicht rendern")
              : t("Im Modell hervorheben (festhalten)")
      }
    >
      {nr}
    </button>
  );
}

const fmtValue = (v: ParamValue) => (typeof v === "boolean" ? (v ? t("an") : t("aus")) : String(v));

export default function ParamPanel({ params, defaults, live, onChange, onResetAll, onUndo, onRedo, canUndo, canRedo, note, marks }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Im Modell gewählter Regler → in der Liste sichtbar machen.
  const selected = marks?.selected;
  useEffect(() => {
    if (!selected) return;
    rootRef.current?.querySelector(`[data-param="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  if (!params.length)
    return (
      <div className="panel-empty">
        {rich("Keine Parameter gefunden. Claude legt sie automatisch im Customizer-Format oben im Code an ({example}).", {
          example: <code>breite = 80; // [20:200]</code>,
        })}
      </div>
    );
  const groups = [...new Set(params.map((p) => p.group))];
  const changed = params.filter((p) => defaults.has(p.name) && defaults.get(p.name) !== p.value);
  return (
    <div className="params" ref={rootRef} onPointerLeave={() => marks?.onHover(null)}>
      <div className="params-bar">
        <button className="small-btn" disabled={!canUndo} onClick={onUndo} title={t("Regler-Änderung rückgängig (Strg+Z)")}>
          {t("↶ Rückgängig")}
        </button>
        <button className="small-btn" disabled={!canRedo} onClick={onRedo} title={t("Wiederholen (Strg+Y)")}>
          ↷
        </button>
        <span className="spacer" />
        <button className="small-btn" disabled={!changed.length} onClick={onResetAll} title={t("Alle Regler auf die gespeicherte Version zurücksetzen")}>
          {t("Alle zurücksetzen")}{changed.length ? ` (${changed.length})` : ""}
        </button>
      </div>
      <p className="muted small">
        {note ??
          (live
            ? t("Änderungen rendern sofort im Browser – ohne Claude, bei diesem Modell schon beim Ziehen. Zum Behalten „Als Version speichern“.")
            : t("Änderungen rendern sofort im Browser – ohne Claude. Zum Behalten „Als Version speichern“."))}
      </p>
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{tx(g)}</legend>
          {params
            .filter((p) => p.group === g)
            .map((p) => {
              const def = defaults.get(p.name);
              const isChanged = def !== undefined && def !== p.value;
              // Kein <label> um Regler: iOS leitet Berührungen darin an das Label weiter, der Regler reagiert dann nicht.
              const Row = p.type === "number" && !p.options ? "div" : "label";
              return (
                <Row
                  key={p.name}
                  data-param={p.name}
                  className={`param ${marks?.active === p.name ? "pm-active" : ""}`}
                  onPointerEnter={marks ? () => marks.onHover(p.name) : undefined}
                >
                  <span className="param-label" title={p.description ? p.name : undefined}>
                    <span className="param-title">
                      {marks && <MarkBadge p={p} marks={marks} />}
                      {tx(p.description) || p.name}
                    </span>
                    {/* Bei übersetzter Beschreibung wäre der deutsche Name aus dem Code nur verwirrend – er steht dann im Tooltip. */}
                    {p.description && !isTranslated(p.description) && <small>{p.name}</small>}
                  </span>
                  {p.options ? (
                    <select
                      value={String(p.value)}
                      onChange={(e) => {
                        const opt = p.options!.find((o) => String(o.value) === e.target.value);
                        if (opt) onChange(p, opt.value);
                      }}
                    >
                      {p.options.map((o) => (
                        <option key={String(o.value)} value={String(o.value)}>
                          {tx(o.label.replace(/#[0-9a-fA-F]{6}\b/, "").trim())}
                        </option>
                      ))}
                    </select>
                  ) : p.type === "boolean" ? (
                    <input type="checkbox" checked={p.value as boolean} onChange={(e) => onChange(p, e.target.checked)} />
                  ) : p.type === "number" ? (
                    <NumberControl p={p} live={live} onChange={(v, phase) => onChange(p, v, phase)} />
                  ) : (
                    <input
                      type="text"
                      defaultValue={p.value as string}
                      key={p.value as string}
                      onBlur={(e) => e.target.value !== p.value && onChange(p, e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    />
                  )}
                  {isChanged ? (
                    <button
                      type="button"
                      className="param-reset"
                      onClick={(e) => {
                        e.preventDefault();
                        onChange(p, def);
                      }}
                      title={t("Zurücksetzen auf {def}", { def: fmtValue(def) })}
                    >
                      ↺
                    </button>
                  ) : (
                    <span />
                  )}
                </Row>
              );
            })}
        </fieldset>
      ))}
    </div>
  );
}
