import { useEffect, useMemo, useState } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { customFonts } from "../openscad/fonts";
import { separateBodies } from "../openscad/export";
import {
  COLOR_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_VALUES,
  FORMS,
  lightSignCode,
  signDepth,
  STYLES,
  type SignColors,
  type SignForm,
  type SignSettings,
  type SignStyle,
} from "../tools/lightSign";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t } from "../i18n";

/** Teile-Schalter legt das Werkzeug fest; Stil und Form haben eigene Knöpfe. */
const HIDDEN = new Set(["part", "stil", "form"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));
const COLOR_FIELDS: [keyof SignColors, string][] = [
  ["gehaeuse", t("Gehäuse")],
  ["blende", t("Blende")],
  ["streuscheibe", t("Streuscheibe")],
];

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });

export default function LightSignTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [extraFonts, setExtraFonts] = useState<string[]>([]);
  const m = useToolModel<SignSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => lightSignCode(s, extraFonts),
    ready: (s) => !!String(s.values.text_inhalt ?? "").trim(),
    buildVolume,
  });
  const { settings } = m;

  useEffect(() => {
    void customFonts().then((fs) => setExtraFonts(fs.map((f) => f.family)));
  }, []);

  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);

  // Beim Umriss zerfällt das Gehäuse in mehrere Kästen, wenn die Buchstaben weiter auseinanderstehen als der Rand reicht.
  const housings = useMemo(() => {
    const g = m.out?.parts.find((p) => p.name === "gehaeuse");
    return g ? separateBodies(g.stl) : 1;
  }, [m.out]);

  const setValues = (patch: Record<string, ParamValue>) => m.commit({ ...m.settingsRef.current, values: { ...m.settingsRef.current.values, ...patch } });
  const setColors = (colors: SignColors) => m.commit({ ...m.settingsRef.current, colors });

  const v = settings.values;
  const text = String(v.text_inhalt ?? "").trim();
  const stil: SignStyle = v.stil === "schattenschrift" ? "schattenschrift" : "leuchtschrift";
  const form: SignForm = v.form === "rechteck" ? "rechteck" : "umriss";
  const title = t("Leuchtschild {text}", { text: text || t("ohne Text") });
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
          t("Leuchtschild für einen LED-Streifen: Schriftzug „{text}“ ({schriftart}, {breite} mm breit), {housing}, {depth} mm tief. Vorn liegt eine Front aus weißer Streuscheibe und dunkler Blende im Falz – {glow}. Kabelloch im unteren Rand. Erstellt mit dem Werkzeug „Leuchtschild“.", { text, schriftart: String(v.schriftart), breite: mm(Number(v.breite)), housing: form === "rechteck" ? t("Gehäuse als Rechteck") : t("Gehäuse entlang des Umrisses der Schrift"), depth: mm(signDepth(settings)), glow: stil === "leuchtschrift" ? t("die Schrift leuchtet") : t("die Fläche leuchtet, die Schrift steht dunkel davor") }),
        note: "Erstellt mit dem Werkzeug „Leuchtschild“",
      })}
      headNote={
        <>
          <span className="chip foreign-chip" title={t("Nur LED-Streifen mit Kleinspannung (5 V über USB oder 12 V mit Netzteil) verwenden – sie bleiben kühl genug für PLA und PETG.")}>
            {t("Für LED-Streifen")}
          </span>
          {housings > 1 && (
            <span className="chip foreign-chip foreign-note" title={t("Jeder Kasten bräuchte einen eigenen LED-Streifen und ein eigenes Kabel.")}>
              {t("⚠ Gehäuse zerfällt in {n} Kästen – Rand erhöhen, Schreibschrift wählen oder Form „Rechteck“", { n: housings })}
            </span>
          )}
        </>
      }
    >
      <section className="tool-section">
        <h4>{t("Was leuchtet")}</h4>
        <div className="seg">
          {(Object.entries(STYLES) as [SignStyle, (typeof STYLES)[SignStyle]][]).map(([key, s]) => (
            <button key={key} className={stil === key ? "active" : ""} onClick={() => setValues({ stil: key })} title={s.hint}>
              {s.label}
            </button>
          ))}
        </div>
        <span className="muted small">{STYLES[stil].hint}.</span>
      </section>

      <section className="tool-section">
        <h4>{t("Form")}</h4>
        <div className="seg">
          {(Object.entries(FORMS) as [SignForm, (typeof FORMS)[SignForm]][]).map(([key, f]) => (
            <button key={key} className={form === key ? "active" : ""} onClick={() => setValues({ form: key })} title={f.hint}>
              {f.label}
            </button>
          ))}
        </div>
        <span className="muted small">
          {FORMS[form].hint}. {t("Gesamttiefe {depth} mm.", { depth: mm(signDepth(settings)) })}
        </span>
      </section>

      <section className="tool-section">
        <h4>{t("Farben")}</h4>
        <div className="tool-row wrap">
          {Object.entries(COLOR_PRESETS).map(([k, p]) => (
            <button
              key={k}
              className={`pill-btn ${COLOR_FIELDS.every(([f]) => colors[f] === p.colors[f]) ? "active" : ""}`}
              onClick={() => setColors({ ...p.colors })}
            >
              <span className="swatch" style={{ background: p.colors.gehaeuse }} />
              <span className="swatch" style={{ background: p.colors.blende }} />
              {p.label}
            </button>
          ))}
        </div>
        <div className="tool-row wrap">
          {COLOR_FIELDS.map(([f, label]) => (
            <label className="color-field" key={f}>
              <input type="color" value={colors[f]} onChange={(e) => setColors({ ...colors, [f]: e.target.value.toUpperCase() })} />
              {label}
            </label>
          ))}
        </div>
        <span className="muted small">{t("Die Streuscheibe in Weiß oder Natur drucken – sie verteilt das Licht. Gehäuse und Blende in einer dunklen, deckenden Farbe.")}</span>
      </section>

      <ParamPanel
        params={params}
        defaults={DEFAULTS}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => m.commit({ values: { ...DEFAULT_VALUES }, colors: { ...DEFAULT_SETTINGS.colors } })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Gehäuse mit der Rückwand nach unten drucken, die Front flach mit der Schrift nach oben – beides ohne Stützen. Die Streuscheibe mit 100 % Füllung drucken, sonst zeichnet sich das Füllmuster im Licht ab. LED-Streifen auf die Rückwand kleben, Kabel durchs Loch führen, Front einlegen (bei Bedarf mit einem Tropfen Kleber).")}
      />
    </ToolPage>
  );
}
