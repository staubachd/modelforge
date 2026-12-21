import { useEffect, useMemo, useState } from "react";
import { diffLines, type DiffLine } from "../openscad/diff";
import { t, tn } from "../i18n";

/** Unveränderte Zeilen um eine Änderung herum, die sichtbar bleiben. */
const CONTEXT = 3;

type Row = DiffLine | { type: "gap"; count: number; from: number };

interface Props {
  oldTitle: string;
  oldCode: string;
  newTitle: string;
  newCode: string;
  close: () => void;
}

export default function CodeDiff({ oldTitle, oldCode, newTitle, newCode, close }: Props) {
  const lines = useMemo(() => diffLines(oldCode, newCode), [oldCode, newCode]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const added = lines.filter((l) => l.type === "add").length;
  const removed = lines.filter((l) => l.type === "del").length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  // Lange unveränderte Abschnitte einklappen (anklickbar).
  const rows = useMemo(() => {
    const near = lines.map((_, i) => {
      for (let k = Math.max(0, i - CONTEXT); k <= Math.min(lines.length - 1, i + CONTEXT); k++) if (lines[k].type !== "same") return true;
      return false;
    });
    const out: Row[] = [];
    let i = 0;
    while (i < lines.length) {
      if (near[i] || expanded.has(i)) {
        out.push(lines[i++]);
        continue;
      }
      let j = i;
      while (j < lines.length && !near[j]) j++;
      if (j - i <= 2 * CONTEXT) out.push(...lines.slice(i, j));
      else out.push({ type: "gap", count: j - i, from: i });
      i = j;
    }
    return out;
  }, [lines, expanded]);

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide code-diff" onClick={(e) => e.stopPropagation()}>
        <h3>{t("Code-Vergleich")}</h3>
        <p className="muted small">
          <span className="diff-del-text">− {oldTitle}</span> → <span className="diff-add-text">+ {newTitle}</span> ·{" "}
          {added || removed ? `${tn(added, "{n} Zeile neu", "{n} Zeilen neu")}, ${t("{n} entfernt", { n: removed })}` : t("keine Unterschiede")}
        </p>
        <div className="diff-body">
          {rows.map((r, k) =>
            r.type === "gap" ? (
              <button
                key={k}
                className="diff-gap"
                onClick={() => setExpanded((s) => new Set([...s, ...Array.from({ length: r.count }, (_, n) => r.from + n)]))}
              >
                {t("… {n} unveränderte Zeilen anzeigen", { n: r.count })}
              </button>
            ) : (
              <div key={k} className={`diff-line diff-${r.type}`}>
                <span className="diff-no">{r.a ?? ""}</span>
                <span className="diff-no">{r.b ?? ""}</span>
                <span className="diff-sign">{r.type === "add" ? "+" : r.type === "del" ? "−" : " "}</span>
                <span className="diff-text">{r.text || " "}</span>
              </div>
            ),
          )}
        </div>
        <div className="modal-actions">
          <button onClick={close}>{t("Schließen")}</button>
        </div>
      </div>
    </div>
  );
}
