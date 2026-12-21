import { useState } from "react";
import { t } from "../i18n";

const KEY = "ai3d-left-width";
/** Schmalste linke Spalte (Chat & Co.). */
const LEFT_MIN = 300;
/** So viel Breite bleibt der 3D-Ansicht mindestens. */
const STAGE_MIN = 400;

/** Gemerkte Breite der linken Spalte, null = Standardbreite aus dem CSS. */
export function loadLeftWidth(): number | null {
  try {
    const w = Number(localStorage.getItem(KEY));
    return w >= LEFT_MIN ? w : null;
  } catch {
    return null;
  }
}

function saveLeftWidth(w: number | null) {
  try {
    if (w == null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(w));
  } catch {
    // nur für diese Sitzung
  }
}

interface Props {
  onChange: (width: number | null) => void;
}

/** Ziehgriff zwischen linker Spalte und 3D-Ansicht; Doppelklick stellt die Standardbreite wieder her. */
export default function Splitter({ onChange }: Props) {
  const [drag, setDrag] = useState<{ x: number; w: number; max: number } | null>(null);

  // Die Nachbarn messen: links die Spalte, rechts die Bühne – zusammen ergeben sie den verteilbaren Platz.
  const measure = (el: HTMLElement) => {
    const w = (el.previousElementSibling as HTMLElement).offsetWidth;
    const stage = (el.nextElementSibling as HTMLElement).offsetWidth;
    return { w, max: Math.max(LEFT_MIN, w + stage - STAGE_MIN) };
  };
  const clamp = (w: number, max: number) => Math.round(Math.min(Math.max(w, LEFT_MIN), max));

  return (
    <div
      className={`splitter ${drag ? "dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Breite der Spalten ändern")}
      title={t("Ziehen, um die Breite zu ändern · Doppelklick: Standardbreite")}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ x: e.clientX, ...measure(e.currentTarget) });
      }}
      onPointerMove={(e) => {
        if (drag) onChange(clamp(drag.w + e.clientX - drag.x, drag.max));
      }}
      onPointerUp={(e) => {
        if (!drag) return;
        const w = clamp(drag.w + e.clientX - drag.x, drag.max);
        setDrag(null);
        onChange(w);
        saveLeftWidth(w);
      }}
      onPointerCancel={() => setDrag(null)}
      onDoubleClick={() => {
        onChange(null);
        saveLeftWidth(null);
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowLeft" ? -20 : e.key === "ArrowRight" ? 20 : 0;
        if (!step) return;
        e.preventDefault();
        const { w, max } = measure(e.currentTarget);
        const next = clamp(w + (e.shiftKey ? step * 4 : step), max);
        onChange(next);
        saveLeftWidth(next);
      }}
    />
  );
}
