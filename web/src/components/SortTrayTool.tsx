import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { COLORS, DEFAULT_SETTINGS, DEFAULT_VALUES, sortTrayCode, trayLayout, type TraySettings } from "../tools/sortTray";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t, tx } from "../i18n";

/** Teile-Schalter und Teilung legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
/** „64,5“ bei gleichen Maßen, sonst „43 / 64,5 / 86“. */
const sizes = (cells: number[]) => (cells.every((c) => Math.abs(c - cells[0]) < 0.05) ? mm(cells[0]) : cells.map(mm).join(" / "));

export default function SortTrayTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const m = useToolModel<TraySettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => sortTrayCode(s, trayLayout(s, buildVolume)),
    ready: (s) => !trayLayout(s, buildVolume).invalid,
    buildVolume,
  });
  const { settings } = m;
  const layout = useMemo(() => trayLayout(settings, buildVolume), [settings, buildVolume]);
  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);

  const pieces = layout.px * layout.py;
  // Auch geteilt zu groß: ein einzelnes Fach ist breiter als das Bett
  const tooBig = Math.max(...layout.x.pieces) > buildVolume[0] || Math.max(...layout.y.pieces) > buildVolume[1];

  const set = (patch: Partial<TraySettings>) => m.commit({ ...m.settingsRef.current, ...patch });
  const v = settings.values;
  const nx = layout.x.cells.length, ny = layout.y.cells.length;
  const title = t("Sortierschale {size}", { size: `${mm(Number(v.breite))} × ${mm(Number(v.tiefe))}` });

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady={t("Die Fächer passen nicht hinein – weniger Fächer, dünnere Wände oder eine größere Schublade wählen.")}
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          t("Sortierschale für eine Schublade mit {breite} × {tiefe} mm Innenmaß, {hoehe} mm hoch, {nx} × {ny} Fächer{split}. Erstellt mit dem Werkzeug „Sortierschale“.", { breite: mm(Number(v.breite)), tiefe: mm(Number(v.tiefe)), hoehe: mm(Number(v.hoehe)), nx, ny, split: pieces > 1 ? t(", geteilt in {px} × {py} Druckteile", { px: layout.px, py: layout.py }) : "" }),
        note: "Erstellt mit dem Werkzeug „Sortierschale“",
      })}
      headNote={
        tooBig && (
          <span className="chip foreign-chip foreign-note" title={t("Auch geteilt ist mindestens ein Teil größer als das Druckbett.")}>
            {t("⚠ Ein Fach ist breiter als das Druckbett – Aufteilung ändern oder mehr Fächer wählen")}
          </span>
        )
      }
    >
      <section className="tool-section">
        <h4>{t("Ergebnis")}</h4>
        <div className="tray-facts">
          <span className="muted">{t("Fächer")}</span>
          <span>
            {nx} × {ny} = {nx * ny}
          </span>
          <span className="muted">{t("Breite innen")}</span>
          <span>{sizes(layout.x.cells)} mm</span>
          <span className="muted">{t("Tiefe innen")}</span>
          <span>{sizes(layout.y.cells)} mm</span>
          <span className="muted">{t("Nutzbare Höhe")}</span>
          <span>{mm(layout.depth)} mm</span>
          <span className="muted">{t("Druckteile")}</span>
          <span>{pieces === 1 ? t("1 – passt am Stück aufs Bett") : t("{pieces} ({x} × {y}), liegen nebeneinander in der Schublade", { pieces, x: layout.px, y: layout.py })}</span>
        </div>
        <label className="tool-check">
          <input type="checkbox" checked={settings.split} onChange={(e) => set({ split: e.target.checked })} />
          {t("Automatisch in Druckteile teilen, wenn die Schale größer als das Druckbett ist")}
        </label>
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
        defaults={DEFAULTS}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => set({ values: { ...DEFAULT_VALUES } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Breite und Tiefe sind die Innenmaße der Schublade. Alles rendert sofort im Browser; „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann (z. B. Beschriftungsfelder oder Griffmulden).")}
      />
    </ToolPage>
  );
}
