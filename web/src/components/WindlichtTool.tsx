import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { DEFAULT_SETTINGS, DEFAULT_VALUES, windlichtCode, windlichtInfo, type WindlichtSettings } from "../tools/windlicht";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";

/** Den Teile-Schalter legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));

const mm = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const size = ([x, y]: [number, number]) => `${mm(x)} × ${mm(y)} mm`;

export default function WindlichtTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const m = useToolModel<WindlichtSettings>({
    initial: DEFAULT_SETTINGS,
    code: windlichtCode,
    ready: () => true,
    buildVolume,
  });
  const { settings } = m;
  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const info = useMemo(() => windlichtInfo(settings), [settings]);

  const v = { ...DEFAULT_VALUES, ...settings.values };
  const aussen: [number, number] = [Number(v.aussen_x), Number(v.aussen_y)];
  const title = `Windlicht ${mm(aussen[0])} × ${mm(aussen[1])} × ${mm(Number(v.hoehe))}`;
  const tooBig = aussen[0] > buildVolume[0] || aussen[1] > buildVolume[1] || info.gesamtHoehe > buildVolume[2];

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
          `Viereckiges Windlicht für LED-Teelichter: Schirm außen ${size(aussen)}, ${mm(Number(v.hoehe))} mm hoch, Wand ${mm(Number(v.wand))} mm, ohne Motiv. ` +
          `Unten ein Steckzapfen (${size(info.zapfen)}, ${mm(Number(v.zapfen_h))} mm tief) für ein Gestell mit ${size([Number(v.hohl_x), Number(v.hohl_y)])} Hohlraum; ` +
          `Boden ${info.offen ? "offen zum Gestell" : "geschlossen"}. Erstellt mit dem Werkzeug „Windlicht“.`,
        note: "Erstellt mit dem Werkzeug „Windlicht“",
      })}
      headNote={
        <>
          <span className="chip foreign-chip" title="Echte Kerzen verformen PLA und PETG – nur batteriebetriebene LED-Teelichter verwenden.">
            Nur LED-Teelichter
          </span>
          {tooBig && <span className="chip foreign-chip foreign-note">⚠ Größer als der Bauraum</span>}
          {info.zapfenZuGross && <span className="chip foreign-chip foreign-note">⚠ Der Zapfen ist breiter als der Schirm – Hohlraum kleiner oder Schirm größer wählen</span>}
          {info.keineOeffnung && <span className="chip foreign-chip foreign-note">⚠ Zapfenwand zu dick – es bleibt keine Öffnung zum Gestell</span>}
        </>
      }
    >
      <section className="tool-section">
        <h4>Ergebnis</h4>
        <div className="tray-facts">
          <span className="muted">Schirm außen</span>
          <span>
            {size(aussen)}, {mm(Number(v.hoehe))} mm hoch
          </span>
          <span className="muted">Schirm innen</span>
          <span>{size(info.innen)}</span>
          <span className="muted">Steckzapfen</span>
          <span>
            {size(info.zapfen)}, {mm(Number(v.zapfen_h))} mm tief
          </span>
          <span className="muted">Öffnung unten</span>
          <span>{info.offen ? (info.keineOeffnung ? "keine" : size(info.oeffnung)) : "geschlossener Boden"}</span>
          <span className="muted">Gesamthöhe</span>
          <span>{mm(info.gesamtHoehe)} mm</span>
        </div>
      </section>

      <ParamPanel
        params={params}
        defaults={DEFAULTS}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => m.commit({ ...m.settingsRef.current, values: { ...DEFAULT_VALUES } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note="Die Maße stammen vom Modell „Windlicht Baum“. Stehend auf dem Zapfen drucken, ohne Stützen. „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann (z. B. ein Motiv auf die Wände setzen)."
      />
    </ToolPage>
  );
}
