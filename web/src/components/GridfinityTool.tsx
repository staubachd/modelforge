import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { COLORS, DEFAULT_SETTINGS, DEFAULTS, GRID, gridCode, gridLayout, type GridMode, type GridSettings } from "../tools/gridfinity";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t, tx } from "../i18n";

/** Teile-Schalter und Teilung legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const MODES: [GridMode, string, string][] = [
  ["behaelter", t("Behälter"), t("Behälter mit Fächern, Stapelrand und optional Magneten")],
  ["grundplatte", t("Grundplatte"), t("Raster für die Schublade, auf Wunsch passend aufgefüllt")],
];

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });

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
    ? t("Gridfinity-Behälter {size}", { size: `${layout.x.units} × ${layout.y.units} × ${Math.round(layout.height / 7)}` })
    : t("Gridfinity-Grundplatte {size}", { size: `${layout.x.units} × ${layout.y.units}` });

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
          ? t(
              "Gridfinity-Behälter {x} × {y} Rastereinheiten (42 mm), {z} Höheneinheiten (7 mm), {cx} × {cy} Fächer nach dem Gridfinity-Standard. Erstellt mit dem Werkzeug „Gridfinity“.",
              { x: layout.x.units, y: layout.y.units, z: layout.height / 7, cx: Number(v.faecher_x), cy: Number(v.faecher_y) },
            )
          : t("Gridfinity-Grundplatte mit {x} × {y} Zellen (42 mm){fit}{split}. Erstellt mit dem Werkzeug „Gridfinity“.", {
              x: layout.x.units,
              y: layout.y.units,
              fit: Number(v.schublade_breite) > 0 || Number(v.schublade_tiefe) > 0 ? t(", passend zur Schublade mit Rand aufgefüllt") : "",
              split: pieces > 1 ? t(", geteilt in {n} Stücke", { n: pieces }) : "",
            }),
        note: "Erstellt mit dem Werkzeug „Gridfinity“",
      })}
      headNote={
        layout.tooBig && (
          <span className="chip foreign-chip foreign-note" title={t("Mindestens ein Teil ist größer als das Druckbett.")}>
            {bin ? t("⚠ Größer als das Druckbett – weniger Rastereinheiten wählen") : t("⚠ Größer als das Druckbett – Teilung einschalten")}
          </span>
        )
      }
    >
      <section className="tool-section">
        <h4>{t("Art")}</h4>
        <div className="seg">
          {MODES.map(([mode, label, hint]) => (
            <button key={mode} className={settings.mode === mode ? "active" : ""} onClick={() => setMode(mode)} title={hint}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="tool-section">
        <h4>{t("Ergebnis")}</h4>
        <div className="tray-facts">
          {bin ? (
            <>
              <span className="muted">{t("Außenmaß")}</span>
              <span>
                {mm(layout.x.pieces[0])} × {mm(layout.y.pieces[0])} × {mm(layout.height)} mm{v.stapelrand !== false ? t(" + 3,8 mm Stapelrand") : ""}
              </span>
              <span className="muted">{t("Fach innen")}</span>
              <span>
                {t("{w} × {d} mm, {depth} mm tief", { w: mm(layout.cell!.w), d: mm(layout.cell!.d), depth: mm(layout.cell!.depth) })}
              </span>
            </>
          ) : (
            <>
              <span className="muted">{t("Zellen")}</span>
              <span>
                {layout.x.units} × {layout.y.units} = {layout.x.units * layout.y.units} {t("(je {size} mm)", { size: GRID })}
              </span>
              <span className="muted">{t("Außenmaß")}</span>
              <span>
                {mm(layout.x.pieces.reduce((a, b) => a + b, 0))} × {mm(layout.y.pieces.reduce((a, b) => a + b, 0))} × {mm(layout.height)} mm
              </span>
              {(layout.x.pad[0] > 0 || layout.y.pad[0] > 0) && (
                <>
                  <span className="muted">{t("Rand")}</span>
                  <span>
                    {t("links/rechts je {x} mm, vorn/hinten je {y} mm", { x: mm(layout.x.pad[0]), y: mm(layout.y.pad[0]) })}
                  </span>
                </>
              )}
              <span className="muted">{t("Druckstücke")}</span>
              <span>{pieces === 1 ? t("1 – passt am Stück aufs Bett") : t("{pieces} ({x} × {y}), werden aneinandergelegt", { pieces, x: layout.x.pieces.length, y: layout.y.pieces.length })}</span>
            </>
          )}
        </div>
        {!bin && (
          <label className="tool-check">
            <input type="checkbox" checked={settings.split} onChange={(e) => set({ split: e.target.checked })} />
            {t("Automatisch in Stücke teilen, wenn die Platte größer als das Druckbett ist")}
          </label>
        )}
      </section>

      <section className="tool-section">
        <h4>{t("Farbe")}</h4>
        <div className="tool-row wrap">
          {Object.entries(COLORS).map(([label, c]) => (
            <button key={c} className={`pill-btn ${settings.color === c ? "active" : ""}`} onClick={() => set({ color: c })}>
              <span className="swatch" style={{ background: c }} />
              {tx(label)}
            </button>
          ))}
          <label className="color-field">
            <input type="color" value={settings.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} />
            {t("Eigene")}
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
        note={t("Maße nach dem offenen Gridfinity-Standard (Raster 42 mm, Höhe in 7-mm-Schritten) – passt zu Behältern und Platten anderer Generatoren. Alles rendert sofort im Browser.")}
      />
    </ToolPage>
  );
}
