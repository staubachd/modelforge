import CodeMirror, { type EditorView } from "@uiw/react-codemirror";
import { StreamLanguage } from "@codemirror/language";
import { clike } from "@codemirror/legacy-modes/mode/clike";
import { lintGutter, setDiagnostics, type Diagnostic as CmDiagnostic } from "@codemirror/lint";
import { keymap } from "@codemirror/view";
import { useEffect, useMemo, useRef } from "react";
import type { Diagnostic } from "../openscad/render";
import { t, tn } from "../i18n";

const words = (s: string) => Object.fromEntries(s.split(" ").map((w) => [w, true]));

// OpenSCAD auf Basis des C-ähnlichen Modus: Schlüsselwörter, Grundkörper/Operationen, Konstanten und $-Variablen.
const openscad = clike({
  name: "openscad",
  keywords: words("module function if else for let each include use intersection_for assert echo"),
  blockKeywords: words("if else for module function let intersection_for"),
  builtin: words(
    "cube sphere cylinder polyhedron square circle polygon text import surface " +
      "union difference intersection translate rotate scale resize mirror multmatrix color offset hull minkowski " +
      "linear_extrude rotate_extrude projection render children " +
      "abs sign sin cos tan asin acos atan atan2 floor round ceil ln log pow sqrt exp min max norm cross len concat " +
      "lookup str chr ord search version version_num is_undef is_bool is_num is_string is_list is_function rands",
  ),
  atoms: words("true false undef PI"),
  // $fn, $fa, $fs, $t, $children … als Sondervariablen hervorheben
  hooks: {
    $: (stream: any) => {
      stream.eatWhile(/[\w]/);
      return "builtin";
    },
  },
});
const lang = StreamLanguage.define(openscad);

/** Meldungen von OpenSCAD (Zeilennummern) als Markierungen in den Editor übertragen. */
function applyDiagnostics(view: EditorView, list: Diagnostic[]) {
  const doc = view.state.doc;
  // Fehler am Dateiende meldet OpenSCAD mit einer Zeile hinter dem Text → auf die letzte Zeile mit Inhalt legen.
  let lastFilled = doc.lines;
  while (lastFilled > 1 && !doc.line(lastFilled).text.trim()) lastFilled--;
  const marks: CmDiagnostic[] = list
    .filter((d) => d.line >= 1)
    .map((d) => {
      const n = d.line > doc.lines || !doc.line(d.line).text.trim() ? Math.min(d.line, lastFilled) : d.line;
      const line = doc.line(Math.min(n, doc.lines));
      return { from: line.from, to: line.to, severity: d.severity, message: d.message };
    });
  view.dispatch(setDiagnostics(view.state, marks));
}

interface Props {
  code: string;
  onChange: (c: string) => void;
  onRender: () => void;
  /** Fehler/Warnungen des letzten Renders */
  diagnostics?: Diagnostic[];
}

export default function CodeEditor({ code, onChange, onRender, diagnostics = [] }: Props) {
  const viewRef = useRef<EditorView | null>(null);
  const extensions = useMemo(
    () => [lang, lintGutter(), keymap.of([{ key: "Mod-Enter", run: () => (onRender(), true) }])],
    [onRender],
  );
  useEffect(() => {
    if (viewRef.current) applyDiagnostics(viewRef.current, diagnostics);
  }, [diagnostics]);
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.length - errors;

  return (
    <div className="code-editor">
      <div className="code-bar">
        <span className="muted small">
          {t("OpenSCAD · Strg+Enter rendert")}
          {errors ? <span className="code-errors"> · {tn(errors, "1 Fehler", "{n} Fehler")}</span> : null}
          {warnings ? <span className="code-warnings"> · {tn(warnings, "{n} Warnung", "{n} Warnungen")}</span> : null}
        </span>
        <button onClick={onRender}>{t("Rendern")}</button>
      </div>
      <CodeMirror
        value={code}
        onChange={onChange}
        extensions={extensions}
        theme="dark"
        height="100%"
        className="cm-wrap"
        onCreateEditor={(view) => {
          viewRef.current = view;
          applyDiagnostics(view, diagnostics);
        }}
      />
    </div>
  );
}
