import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { COLORS, DEFAULT_SETTINGS, DEFAULTS, GRID, gridCode, gridLayout, type GridMode, type GridSettings } from "../tools/gridfinity";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";

/** Teile-Schalter und Teilung legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const MODES: [GridMode, string, string][] = [
  ["behaelter", "Behälter", "Behälter mit Fächern, Stapelrand und optional Magneten"],
  ["grundplatte", "Grundplatte", "Raster für die Schublade, auf Wunsch passend aufgefüllt"],
];

const mm = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

export default function GridfinityTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const m = useToolModel<GridSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => gridCode(s, gridLayout(s, buildVolume)),
    ready: () => true,
    buildVolume,
  });
  const { settings } = m;
  const layout = useMemo(() => gridLayout(settings, buildVolume), [settings, buildVolume]);
  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const defaults = useMemo(() => new Map<string, ParamValue>(Object.entries(DEFAULTS[settings.mode])), [settings.mode]);

  const set = (patch: Partial<GridSettings>) => m.commit({ ...m.settingsRef.current, ...patch });
  // Beim Wechsel der Art bleiben die Werte der anderen Art erhalten.
  const setMode = (mode: GridMode) => {
    const cur = m.settingsRef.current;
    if (cur.mode === mode) return;
    m.commit({ ...cur, mode, values: cur.stash[mode] ?? { ...DEFAULTS[mode] }, stash: { ...cur.stash, [cur.mode]: cur.values } });
  };

  const bin = settings.mode === "behaelter";
  const v = settings.values;
  const pieces = layout.x.pieces.length * layout.y.pieces.length;
  const title = bin
    ? `Gridfinity-Behälter ${layout.x.units} × ${layout.y.units} × ${Math.round(layout.height / 7)}`
    : `Gridfinity-Grundplatte ${layout.x.units} × ${layout.y.units}`;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady=""
      open={open}
      saveInfo={() => ({
        title,
        briefing: bin
          ? `Gridfinity-Behälter ${layout.x.units} × ${layout.y.units} Rastereinheiten (42 mm), ${layout.height / 7} Höheneinheiten (7 mm), ` +
            `${v.faecher_x} × ${v.faecher_y} Fächer nach dem Gridfinity-Standard. Erstellt mit dem Werkzeug „Gridfinity“.`
          : `Gridfinity-Grundplatte mit ${layout.x.units} × ${layout.y.units} Zellen (42 mm)` +
            (Number(v.schublade_breite) > 0 || Number(v.schublade_tiefe) > 0 ? ", passend zur Schublade mit Rand aufgefüllt" : "") +
            `${pieces > 1 ? `, geteilt in ${pieces} Stücke` : ""}. Erstellt mit dem Werkzeug „Gridfinity“.`,
        note: "Erstellt mit dem Werkzeug „Gridfinity“",
      })}
      headNote={
        layout.tooBig && (
          <span className="chip foreign-chip foreign-note" title="Mindestens ein Teil ist größer als das Druckbett.">
            ⚠ Größer als das Druckbett – {bin ? "weniger Rastereinheiten wählen" : "Teilung einschalten"}
          </span>
        )
      }
    >
      <section className="tool-section">
        <h4>Art</h4>
        <div className="seg">
          {MODES.map(([mode, label, hint]) => (
            <button key={mode} className={settings.mode === mode ? "active" : ""} onClick={() => setMode(mode)} title={hint}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="tool-section">
        <h4>Ergebnis</h4>
        <div className="tray-facts">
          {bin ? (
            <>
              <span className="muted">Außenmaß</span>
              <span>
                {mm(layout.x.pieces[0])} × {mm(layout.y.pieces[0])} × {mm(layout.height)} mm{v.stapelrand !== false ? " + 3,8 mm Stapelrand" : ""}
              </span>
              <span className="muted">Fach innen</span>
              <span>
                {mm(layout.cell!.w)} × {mm(layout.cell!.d)} mm, {mm(layout.cell!.depth)} mm tief
              </span>
            </>
          ) : (
            <>
              <span className="muted">Zellen</span>
              <span>
                {layout.x.units} × {layout.y.units} = {layout.x.units * layout.y.units} (je {GRID} mm)
              </span>
              <span className="muted">Außenmaß</span>
              <span>
                {mm(layout.x.pieces.reduce((a, b) => a + b, 0))} × {mm(layout.y.pieces.reduce((a, b) => a + b, 0))} × {mm(layout.height)} mm
              </span>
              {(layout.x.pad[0] > 0 || layout.y.pad[0] > 0) && (
                <>
                  <span className="muted">Rand</span>
                  <span>
                    links/rechts je {mm(layout.x.pad[0])} mm, vorn/hinten je {mm(layout.y.pad[0])} mm
                  </span>
                </>
              )}
              <span className="muted">Druckstücke</span>
              <span>{pieces === 1 ? "1 – passt am Stück aufs Bett" : `${pieces} (${layout.x.pieces.length} × ${layout.y.pieces.length}), werden aneinandergelegt`}</span>
            </>
          )}
        </div>
        {!bin && (
          <label className="tool-check">
            <input type="checkbox" checked={settings.split} onChange={(e) => set({ split: e.target.checked })} />
            Automatisch in Stücke teilen, wenn die Platte größer als das Druckbett ist
          </label>
        )}
      </section>

      <section className="tool-section">
        <h4>Farbe</h4>
        <div className="tool-row wrap">
          {Object.entries(COLORS).map(([label, c]) => (
            <button key={c} className={`pill-btn ${settings.color === c ? "active" : ""}`} onClick={() => set({ color: c })}>
              <span className="swatch" style={{ background: c }} />
              {label}
            </button>
          ))}
          <label className="color-field">
            <input type="color" value={settings.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} />
            Eigene
          </label>
        </div>
      </section>

      <ParamPanel
        params={params}
        defaults={defaults}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => set({ values: { ...DEFAULTS[settings.mode] } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note="Maße nach dem offenen Gridfinity-Standard (Raster 42 mm, Höhe in 7-mm-Schritten) – passt zu Behältern und Platten anderer Generatoren. Alles rendert sofort im Browser."
      />
    </ToolPage>
  );
}
