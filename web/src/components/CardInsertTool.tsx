import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { CARD_SIZES, cardInsertCode, COLORS, DEFAULT_SETTINGS, DEFAULT_VALUES, insertLayout, SLEEVE, type InsertSettings } from "../tools/cardInsert";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";

/** Den Teile-Schalter legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));

const mm = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const size = (s: number[]) => `${s.map(mm).join(" × ")} mm`;

export default function CardInsertTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const m = useToolModel<InsertSettings>({
    initial: DEFAULT_SETTINGS,
    code: cardInsertCode,
    ready: () => true,
    buildVolume,
  });
  const { settings } = m;
  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const layout = useMemo(() => insertLayout(settings), [settings]);

  const set = (patch: Partial<InsertSettings>) => m.commit({ ...m.settingsRef.current, ...patch });
  const setValues = (patch: Record<string, ParamValue>) => set({ values: { ...m.settingsRef.current.values, ...patch } });

  const v = { ...DEFAULT_VALUES, ...settings.values };
  const karte = CARD_SIZES.find((c) => c.b === Number(v.karte_breite) && c.h === Number(v.karte_hoehe));
  const sleeves = v.huellen === true;
  const stacks = layout.nx * layout.ny;
  const title = `Spieleinsatz ${stacks} × ${karte?.label ?? `${mm(Number(v.karte_breite))} × ${mm(Number(v.karte_hoehe))}`}`;
  // Der Deckel ist das größte Teil; er liegt wie der Einsatz flach auf dem Bett.
  const biggest = layout.mitDeckel;
  const tooBig = biggest[0] > buildVolume[0] || biggest[1] > buildVolume[1] || layout.aussen[2] > buildVolume[2];
  const tokenNarrow = layout.nt > 0 && layout.tokenBreite < 12;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady=""
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          `Karten- und Spieleinsatz: ${layout.nx} × ${layout.ny} Fächer für liegende Kartenstapel (Karte ${mm(Number(v.karte_breite))} × ${mm(Number(v.karte_hoehe))} mm${sleeves ? " in Hüllen" : ""}, ` +
          `${v.karten_anzahl} Karten je Stapel, Fach innen ${size(layout.fach)}, ${mm(layout.tiefe)} mm tief)` +
          (v.griff !== "keine" ? ", mit Griffmulden" : "") +
          (layout.nt > 0 ? `, dahinter ${layout.nt} Marker-${layout.nt > 1 ? "Fächer" : "Fach"} mit runder Sohle` : "") +
          `. Außenmaß ${size(layout.aussen)}${layout.deckel ? ", mit Stülpdeckel" : ""}. Erstellt mit dem Werkzeug „Spieleinsatz“.`,
        note: "Erstellt mit dem Werkzeug „Spieleinsatz“",
      })}
      headNote={
        <>
          {tooBig && <span className="chip foreign-chip foreign-note">⚠ Größer als das Druckbett – weniger Stapel wählen oder in zwei Einsätze aufteilen</span>}
          {tokenNarrow && <span className="chip foreign-chip foreign-note">⚠ Marker-Fächer nur {mm(layout.tokenBreite)} mm breit – weniger Fächer wählen</span>}
        </>
      }
    >
      <section className="tool-section">
        <h4>Kartengröße</h4>
        <div className="tool-row wrap">
          {CARD_SIZES.map((c) => (
            <button
              key={c.key}
              className={`pill-btn ${karte?.key === c.key ? "active" : ""}`}
              onClick={() => setValues({ karte_breite: c.b, karte_hoehe: c.h })}
              title={`${mm(c.b)} × ${mm(c.h)} mm`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <label className="tool-check">
          <input type="checkbox" checked={sleeves} onChange={(e) => setValues({ huellen: e.target.checked })} />
          Karten stecken in Hüllen (+{mm(SLEEVE.b)} mm Breite, +{mm(SLEEVE.h)} mm Höhe)
        </label>
        <span className="muted small">
          {karte ? `${karte.label}: ${mm(karte.b)} × ${mm(karte.h)} mm` : "Eigenes Maß"} – andere Größen unten unter „Karten“. Im Zweifel eine Karte nachmessen.
        </span>
      </section>

      <section className="tool-section">
        <h4>Ergebnis</h4>
        <div className="tray-facts">
          <span className="muted">Kartenfächer</span>
          <span>
            {layout.nx} × {layout.ny} = {stacks}, innen {size(layout.fach)}
          </span>
          <span className="muted">Stapel</span>
          <span>
            {mm(layout.stapel)} mm hoch ({String(v.karten_anzahl)} Karten), Fach {mm(layout.tiefe)} mm tief
          </span>
          {layout.nt > 0 && (
            <>
              <span className="muted">Marker-Fächer</span>
              <span>
                {layout.nt}, je {mm(layout.tokenBreite)} × {mm(Number(v.token_tiefe))} mm
              </span>
            </>
          )}
          <span className="muted">Außenmaß</span>
          <span>{size(layout.aussen)}</span>
          {layout.deckel && (
            <>
              <span className="muted">Mit Deckel</span>
              <span>{size(layout.mitDeckel)}</span>
            </>
          )}
        </div>
        <span className="muted small">Das Außenmaß mit dem Innenmaß der Spieleschachtel vergleichen – auch die Höhe unter dem Schachteldeckel.</span>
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
        defaults={DEFAULTS}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => set({ values: { ...DEFAULT_VALUES } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note="Die Karten liegen flach in den Fächern. Ohne Stützen drucken, wie gezeigt. Die Kartendicke schwankt je nach Spiel und Hülle – am besten einen Stapel messen und durch die Kartenzahl teilen. „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann."
      />
    </ToolPage>
  );
}
