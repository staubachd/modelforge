import { useEffect, useMemo, useState } from "react";
import { parseParams, type ParamValue } from "../openscad/params";
import { customFonts } from "../openscad/fonts";
import { floatingBodies } from "../openscad/export";
import { loadMotifFont, MOTIF_CSS_FONT } from "../tools/motifFont";
import { cleanMotif } from "../tools/motifs";
import {
  COLOR_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_VALUES,
  FILLERS,
  illusionCode,
  illusionInfo,
  type IllusionColors,
  type IllusionSettings,
} from "../tools/textIllusion";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { locale, t, tn } from "../i18n";

/** Teile-Schalter und Füllzeichen (eigene Knöpfe) gehören nicht in die Regler. */
const HIDDEN = new Set(["part", "fuellzeichen"]);
const DEFAULTS = new Map<string, ParamValue>(Object.entries(DEFAULT_VALUES));

const mm = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });

export default function TextIllusionTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [extraFonts, setExtraFonts] = useState<string[]>([]);
  const m = useToolModel<IllusionSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => illusionCode(s, extraFonts),
    ready: (s) => !!String(s.values.text_vorne ?? "").trim() && !!String(s.values.text_seite ?? "").trim(),
    buildVolume,
  });
  const { settings } = m;

  useEffect(() => {
    void loadMotifFont();
    void customFonts().then((fs) => setExtraFonts(fs.map((f) => f.family)));
  }, []);

  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const info = useMemo(() => illusionInfo(settings), [settings]);

  // Teile der Buchstaben ohne Verbindung nach unten (z. B. Umlautpunkte, i-Punkt) – sie hätten beim Druck keinen Halt.
  const floating = useMemo(() => {
    const letters = m.out?.parts.find((p) => p.name === "schrift");
    return letters ? floatingBodies(letters.stl) : 0;
  }, [m.out]);

  const setValues = (patch: Record<string, ParamValue>) => m.commit({ ...m.settingsRef.current, values: { ...m.settingsRef.current.values, ...patch } });
  const setColors = (colors: IllusionColors) => m.commit({ ...m.settingsRef.current, colors });

  const v = settings.values;
  const a = String(v.text_vorne ?? "").trim(), b = String(v.text_seite ?? "").trim();
  const fuell = String(v.fuellzeichen ?? "");
  const usesFiller = info.gefuellt > 0 || info.leerzeichen;
  const title = t("Text-Illusion {a} / {b}", { a: a || "…", b: b || "…" });
  const tooBig = info.seite > buildVolume[0] || info.seite > buildVolume[1] || info.hoehe > buildVolume[2];
  const { colors } = settings;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady={t("Bitte beide Wörter eingeben.")}
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          t("Text-Illusion: Von vorne liest man „{a}“, von der rechten Seite „{b}“ ({schriftart}, Buchstabenhöhe {hoehe} mm). Je Buchstabenplatz sind die beiden Buchstaben miteinander geschnitten; die {n} Plätze stehen diagonal auf einem Sockel{filler}. Erstellt mit dem Werkzeug „Text-Illusion“.", { a, b, schriftart: String(v.schriftart), hoehe: mm(Number(v.hoehe)), n: info.n, filler: usesFiller ? t(" (freie Plätze und Leerzeichen: {filler})", { filler: fuell ? t("Füllzeichen {fuell}", { fuell }) : t("voller Block") }) : "" }),
        note: "Erstellt mit dem Werkzeug „Text-Illusion“",
      })}
      headNote={
        <>
          {tooBig && <span className="chip foreign-chip foreign-note">{t("⚠ Größer als der Bauraum – Buchstaben kleiner oder kürzere Wörter wählen")}</span>}
          {floating > 0 && (
            <span className="chip foreign-chip foreign-note" title={t("Zeichen mit Lücke in der Höhe (Ä, Ö, Ü, i, j, !, ?) lassen in beiden Ansichten einen Spalt und lose Stücke entstehen.")}>
              {tn(
                floating,
                "⚠ {n} loses Stück – Zeichen mit Punkten oder Lücken vermeiden (z. B. AE statt Ä)",
                "⚠ {n} lose Stücke – Zeichen mit Punkten oder Lücken vermeiden (z. B. AE statt Ä)",
              )}
            </span>
          )}
        </>
      }
    >
      <section className="tool-section">
        <h4>{t("Ergebnis")}</h4>
        <div className="tray-facts">
          <span className="muted">{t("Von vorne")}</span>
          <span>{a || "–"}</span>
          <span className="muted">{t("Von rechts")}</span>
          <span>{b || "–"}</span>
          <span className="muted">{t("Größe")}</span>
          <span>
            {mm(info.seite)} × {mm(info.seite)} × {mm(info.hoehe)} mm, {tn(info.n, "{n} Buchstabenplatz", "{n} Buchstabenplätze")}
          </span>
        </div>
        <span className="muted small">
          {t("Die Buchstaben stehen diagonal: Dreht man das Modell um eine Vierteldrehung, wechselt das Wort. Am schönsten wirken zwei gleich lange Wörter.")}
        </span>
      </section>

      <section className="tool-section">
        <h4>{t("Füllzeichen")}</h4>
        <div className="motif-grid" style={{ fontFamily: `"${MOTIF_CSS_FONT}"` }}>
          {FILLERS.map((c) => (
            <button key={c} className={fuell === c ? "active" : ""} onClick={() => setValues({ fuellzeichen: c })}>
              {c}
            </button>
          ))}
          <button className={fuell === "" ? "active" : ""} title={t("Voller Block")} onClick={() => setValues({ fuellzeichen: "" })}>
            ■
          </button>
        </div>
        <label className="motif-custom">
          <span className="muted small">{t("Anderes Zeichen")}</span>
          <input
            type="text"
            value={FILLERS.includes(fuell) ? "" : fuell}
            placeholder={t("z. B. & oder 🦋")}
            onChange={(e) => setValues({ fuellzeichen: [...cleanMotif(e.target.value)].slice(-1)[0] ?? "" })}
          />
        </label>
        <span className="muted small">
          {usesFiller
            ? info.gefuellt === 0
              ? t("Belegt die Leerzeichen.")
              : info.leerzeichen
                ? tn(info.gefuellt, "Belegt {n} freien Platz des kürzeren Worts und die Leerzeichen.", "Belegt {n} freie Plätze des kürzeren Worts und die Leerzeichen.")
                : tn(info.gefuellt, "Belegt {n} freien Platz des kürzeren Worts.", "Belegt {n} freie Plätze des kürzeren Worts.")
            : t("Wird nur gebraucht, wenn die Wörter verschieden lang sind oder Leerzeichen enthalten.")}
        </span>
      </section>

      <section className="tool-section">
        <h4>{t("Farben")}</h4>
        <div className="tool-row wrap">
          {Object.entries(COLOR_PRESETS).map(([k, p]) => (
            <button
              key={k}
              className={`pill-btn ${colors.sockel === p.colors.sockel && colors.schrift === p.colors.schrift ? "active" : ""}`}
              onClick={() => setColors({ ...p.colors })}
            >
              <span className="swatch" style={{ background: p.colors.sockel }} />
              <span className="swatch" style={{ background: p.colors.schrift }} />
              {p.label}
            </button>
          ))}
        </div>
        <div className="tool-row">
          <label className="color-field">
            <input type="color" value={colors.sockel} onChange={(e) => setColors({ ...colors, sockel: e.target.value.toUpperCase() })} />
            {t("Sockel")}
          </label>
          <label className="color-field">
            <input type="color" value={colors.schrift} onChange={(e) => setColors({ ...colors, schrift: e.target.value.toUpperCase() })} />
            {t("Buchstaben")}
          </label>
        </div>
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
        note={t("Stehend auf dem Sockel drucken, mit Stützen – die geschnittenen Buchstaben haben Überhänge. Mit AMS zweifarbig, ohne AMS per Farbwechsel auf Höhe des Sockels. „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann.")}
      />
    </ToolPage>
  );
}
