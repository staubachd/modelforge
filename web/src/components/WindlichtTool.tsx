import { useMemo } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { DEFAULT_SETTINGS, DEFAULT_VALUES, windlichtCode, windlichtInfo, type WindlichtSettings } from "../tools/windlicht";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t } from "../i18n";

/** Den Teile-Schalter legt das Werkzeug selbst fest. */
const HIDDEN = new Set(["part"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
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
  const title = t("Windlicht {size}", { size: `${mm(aussen[0])} × ${mm(aussen[1])} × ${mm(Number(v.hoehe))}` });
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
          t("Viereckiges Windlicht für LED-Teelichter: Schirm außen {aussen}, {hoehe} mm hoch, Wand {wand} mm, ohne Motiv. Unten ein Steckzapfen ({zapfen}, {zapfen_h} mm tief) für ein Gestell mit {frame} Hohlraum; {floor}. Erstellt mit dem Werkzeug „Windlicht“.", { aussen: size(aussen), hoehe: mm(Number(v.hoehe)), wand: mm(Number(v.wand)), zapfen: size(info.zapfen), zapfen_h: mm(Number(v.zapfen_h)), frame: size([Number(v.hohl_x), Number(v.hohl_y)]), floor: info.offen ? t("Boden offen zum Gestell") : t("Boden geschlossen") }),
        note: "Erstellt mit dem Werkzeug „Windlicht“",
      })}
      headNote={
        <>
          <span className="chip foreign-chip" title={t("Echte Kerzen verformen PLA und PETG – nur batteriebetriebene LED-Teelichter verwenden.")}>
            {t("Nur LED-Teelichter")}
          </span>
          {tooBig && <span className="chip foreign-chip foreign-note">{t("⚠ Größer als der Bauraum")}</span>}
          {info.zapfenZuGross && <span className="chip foreign-chip foreign-note">{t("⚠ Der Zapfen ist breiter als der Schirm – Hohlraum kleiner oder Schirm größer wählen")}</span>}
          {info.keineOeffnung && <span className="chip foreign-chip foreign-note">{t("⚠ Zapfenwand zu dick – es bleibt keine Öffnung zum Gestell")}</span>}
        </>
      }
    >
      <section className="tool-section">
        <h4>{t("Ergebnis")}</h4>
        <div className="tray-facts">
          <span className="muted">{t("Schirm außen")}</span>
          <span>
            {t("{aussen}, {hoehe} mm hoch", { aussen: size(aussen), hoehe: mm(Number(v.hoehe)) })}
          </span>
          <span className="muted">{t("Schirm innen")}</span>
          <span>{size(info.innen)}</span>
          <span className="muted">{t("Steckzapfen")}</span>
          <span>
            {t("{zapfen}, {zapfen_h} mm tief", { zapfen: size(info.zapfen), zapfen_h: mm(Number(v.zapfen_h)) })}
          </span>
          <span className="muted">{t("Öffnung unten")}</span>
          <span>{info.offen ? (info.keineOeffnung ? t("keine") : size(info.oeffnung)) : t("geschlossener Boden")}</span>
          <span className="muted">{t("Gesamthöhe")}</span>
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
        note={t("Die Maße stammen vom Modell „Windlicht Baum“. Stehend auf dem Zapfen drucken, ohne Stützen. „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann (z. B. ein Motiv auf die Wände setzen).")}
      />
    </ToolPage>
  );
}
