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

/** Teile-Schalter legt das Werkzeug fest; Stil und Form haben eigene Knöpfe. */
const HIDDEN = new Set(["part", "stil", "form"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));
const COLOR_FIELDS: [keyof SignColors, string][] = [
  ["gehaeuse", "Gehäuse"],
  ["blende", "Blende"],
  ["streuscheibe", "Streuscheibe"],
];

const mm = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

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
  const title = `Leuchtschild ${text || "ohne Text"}`;
  const { colors } = settings;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady="Bitte einen Text eingeben."
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          `Leuchtschild für einen LED-Streifen: Schriftzug „${text}“ (${v.schriftart}, ${mm(Number(v.breite))} mm breit), Gehäuse ${form === "rechteck" ? "als Rechteck" : "entlang des Umrisses der Schrift"}, ` +
          `${mm(signDepth(settings))} mm tief. Vorn liegt eine Front aus weißer Streuscheibe und dunkler Blende im Falz – ${stil === "leuchtschrift" ? "die Schrift leuchtet" : "die Fläche leuchtet, die Schrift steht dunkel davor"}. ` +
          "Kabelloch im unteren Rand. Erstellt mit dem Werkzeug „Leuchtschild“.",
        note: "Erstellt mit dem Werkzeug „Leuchtschild“",
      })}
      headNote={
        <>
          <span className="chip foreign-chip" title="Nur LED-Streifen mit Kleinspannung (5 V über USB oder 12 V mit Netzteil) verwenden – sie bleiben kühl genug für PLA und PETG.">
            Für LED-Streifen
          </span>
          {housings > 1 && (
            <span className="chip foreign-chip foreign-note" title="Jeder Kasten bräuchte einen eigenen LED-Streifen und ein eigenes Kabel.">
              ⚠ Gehäuse zerfällt in {housings} Kästen – Rand erhöhen, Schreibschrift wählen oder Form „Rechteck“
            </span>
          )}
        </>
      }
    >
      <section className="tool-section">
        <h4>Was leuchtet</h4>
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
        <h4>Form</h4>
        <div className="seg">
          {(Object.entries(FORMS) as [SignForm, (typeof FORMS)[SignForm]][]).map(([key, f]) => (
            <button key={key} className={form === key ? "active" : ""} onClick={() => setValues({ form: key })} title={f.hint}>
              {f.label}
            </button>
          ))}
        </div>
        <span className="muted small">
          {FORMS[form].hint}. Gesamttiefe {mm(signDepth(settings))} mm.
        </span>
      </section>

      <section className="tool-section">
        <h4>Farben</h4>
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
        <span className="muted small">Die Streuscheibe in Weiß oder Natur drucken – sie verteilt das Licht. Gehäuse und Blende in einer dunklen, deckenden Farbe.</span>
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
        note="Gehäuse mit der Rückwand nach unten drucken, die Front flach mit der Schrift nach oben – beides ohne Stützen. Die Streuscheibe mit 100 % Füllung drucken, sonst zeichnet sich das Füllmuster im Licht ab. LED-Streifen auf die Rückwand kleben, Kabel durchs Loch führen, Front einlegen (bei Bedarf mit einem Tropfen Kleber)."
      />
    </ToolPage>
  );
}
