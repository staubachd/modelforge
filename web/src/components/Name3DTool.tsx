import { useEffect, useMemo, useState } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { customFonts } from "../openscad/fonts";
import { countBodies } from "../openscad/export";
import {
  COLOR_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_VALUES,
  name3dCode,
  PREFERRED_CUSTOM_FONT,
  type Name3dColors,
  type Name3dSettings,
} from "../tools/name3d";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { t, tn } from "../i18n";

/** Der Teile-Schalter gehört nicht in die Regler – Basis und Name werden immer beide gerendert. */
const HIDDEN = new Set(["part"]);

export default function Name3DTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [extraFonts, setExtraFonts] = useState<string[]>([]);
  const m = useToolModel<Name3dSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => name3dCode(s, extraFonts),
    ready: (s) => !!String(s.values.text_inhalt ?? "").trim(),
    buildVolume,
  });
  const { settings } = m;

  // Hochgeladene Schriften; ist die typische Bubble-Schrift dabei und noch nichts geändert, wird sie die Vorgabe.
  const [defaultFont, setDefaultFont] = useState(String(DEFAULT_VALUES.schriftart));
  useEffect(() => {
    void customFonts().then((fs) => {
      const families = fs.map((f) => f.family);
      setExtraFonts(families);
      if (families.includes(PREFERRED_CUSTOM_FONT) && m.untouched()) {
        setDefaultFont(PREFERRED_CUSTOM_FONT);
        m.setSettings((s) => ({ ...s, values: { ...s.values, schriftart: PREFERRED_CUSTOM_FONT } }));
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const defaults = useMemo(() => new Map<string, ParamValue>(Object.entries({ ...DEFAULT_VALUES, schriftart: defaultFont })), [defaultFont]);

  // Lose Teile der Basis (z. B. i- oder Umlaut-Punkte ohne Verbindung) – würden beim Druck abfallen.
  const loose = useMemo(() => {
    const base = m.out?.parts.find((p) => p.name === "basis");
    return base ? countBodies(base.stl) - 1 : 0;
  }, [m.out]);

  const resetAll = () => m.commit({ values: { ...DEFAULT_VALUES, schriftart: defaultFont }, colors: { ...DEFAULT_SETTINGS.colors } });
  const setColors = (colors: Name3dColors) => m.commit({ ...m.settingsRef.current, colors });

  const v = settings.values;
  const title = t("3D-Name {text}", { text: String(v.text_inhalt ?? "").trim() || t("ohne Text") });
  const { colors } = settings;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady={t("Bitte einen Text eingeben.")}
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          t("3D-Name: Schriftzug „{text}“ ({font}), erhaben auf einer Basis, die dem Umriss der Buchstaben folgt{extra}. Erstellt mit dem Werkzeug „3D-Name“.", {
            text: String(v.text_inhalt),
            font: String(v.schriftart),
            extra: v.ebene_unterkante !== false ? t(", mit gerader Standfläche und durchgehender Leiste") : "",
          }),
        note: "Erstellt mit dem Werkzeug „3D-Name“",
      })}
      headNote={
        loose > 0 && (
          <span className="chip foreign-chip foreign-note" title={t("Diese Teile hängen nicht an der Basis und würden beim Druck abfallen.")}>
            {tn(loose, "⚠ {n} loses Teil – Rand erhöhen oder Buchstabenabstand verringern", "⚠ {n} lose Teile – Rand erhöhen oder Buchstabenabstand verringern")}
          </span>
        )
      }
    >
      <section className="tool-section">
        <h4>{t("Farben")}</h4>
        <div className="tool-row wrap">
          {Object.entries(COLOR_PRESETS).map(([k, p]) => (
            <button
              key={k}
              className={`pill-btn ${colors.base === p.colors.base && colors.name === p.colors.name ? "active" : ""}`}
              onClick={() => setColors({ ...p.colors })}
            >
              <span className="swatch" style={{ background: p.colors.base }} />
              <span className="swatch" style={{ background: p.colors.name }} />
              {p.label}
            </button>
          ))}
        </div>
        <div className="tool-row">
          <label className="color-field">
            <input type="color" value={colors.base} onChange={(e) => setColors({ ...colors, base: e.target.value.toUpperCase() })} />
            {t("Basis")}
          </label>
          <label className="color-field">
            <input type="color" value={colors.name} onChange={(e) => setColors({ ...colors, name: e.target.value.toUpperCase() })} />
            {t("Name")}
          </label>
        </div>
      </section>

      <ParamPanel
        params={params}
        defaults={defaults}
        live={m.live}
        onChange={m.onParam}
        onResetAll={resetAll}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Alles rendert sofort im Browser. Mit AMS zweifarbig drucken – ohne AMS per Farbwechsel auf Höhe der Basis. „Als Modell speichern“ legt ein Projekt an, in dem Claude im Chat weiterbauen kann.")}
      />
    </ToolPage>
  );
}
