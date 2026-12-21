import { useEffect, useRef } from "react";

/** Strg+Z / Strg+Y (bzw. Strg+Umschalt+Z) für die Regler – nicht in Textfeldern, dort gilt das Rückgängig des Browsers. */
export function useUndoKeys(undo: () => void, redo: () => void, enabled = true) {
  const ref = useRef({ undo, redo });
  ref.current = { undo, redo };
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && /^(text|number|search)$/.test((t as HTMLInputElement).type));
      if (typing) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) ref.current.undo();
      else if (k === "y" || (k === "z" && e.shiftKey)) ref.current.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
