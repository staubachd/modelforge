import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { parseParams, type ParamValue } from "../openscad/params";
import { customFonts } from "../openscad/fonts";
import { TEXT_FONTS as BUNDLED_FONTS } from "../openscad/bundledFonts";
import { countBodies } from "../openscad/export";
import { DEFAULT_SETTINGS, DEFAULT_VALUES, nameSignCode, PRESETS, type SignMode, type SignSettings } from "../tools/nameSign";
import { useToolModel } from "../tools/useToolModel";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { t, tn } from "../i18n";

/** Regler, die der Assistent selbst anbietet (Teile-Schalter) oder die in dieser Druckart nicht gelten. */
const HIDDEN = new Set(["part"]);

export default function NameSignTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [preset, setPreset] = useState<string | null>("klassisch");
  const [extraFonts, setExtraFonts] = useState<string[]>([]);
  const m = useToolModel<SignSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => nameSignCode(s, extraFonts),
    ready: (s) => !!String(s.values.buchstabe ?? "").trim() && !!String(s.values.name ?? "").trim(),
    buildVolume,
  });
  const { settings, settingsRef, commit } = m;

  // KI-Vorschlag
  const [wish, setWish] = useState("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    void customFonts().then((fs) => setExtraFonts(fs.map((f) => f.family)));
  }, []);

  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const defaults = useMemo(
    () => new Map<string, ParamValue>(Object.entries({ ...DEFAULT_VALUES, ...(preset ? PRESETS[preset].values : {}) })),
    [preset],
  );

  // Lose Teile im Schild (z. B. ein i-Punkt außerhalb des Buchstabens) – würden beim Druck abfallen.
  const loose = useMemo(() => {
    const body = m.out?.parts.find((p) => p.name === "buchstabe");
    return body ? countBodies(body.stl) - 1 : 0;
  }, [m.out]);

  const applyPreset = (key: string) => {
    const p = PRESETS[key];
    setPreset(key);
    commit({ ...settingsRef.current, values: { ...settingsRef.current.values, ...p.values }, colors: { ...p.colors } });
  };
  const setMode = (mode: SignMode) => commit({ ...settingsRef.current, mode });
  const setColor = (which: "letter" | "name", c: string) =>
    commit({ ...settingsRef.current, colors: { ...settingsRef.current.colors, [which]: c } });

  // --- KI-Vorschlag ---
  const ask = async () => {
    if (wish.trim().length < 3 || asking) return;
    setAsking(true);
    setReason(null);
    try {
      const fam = (kind: "letter" | "name") => [
        ...BUNDLED_FONTS.filter((f) => f.kind === kind).map((f) => f.family),
        ...BUNDLED_FONTS.filter((f) => f.kind !== kind).map((f) => f.family),
        ...extraFonts,
      ];
      const cur = settingsRef.current;
      const s = await api.signSuggestion({
        beschreibung: wish.trim(),
        aktuell: { ...cur.values, druckart: cur.mode, farbe_buchstabe: cur.colors.letter, farbe_name: cur.colors.name },
        schriften: { buchstabe: fam("letter"), name: fam("name") },
        vorlagen: Object.keys(PRESETS),
      });
      const p = s.vorlage ? PRESETS[s.vorlage] : undefined;
      const values = { ...cur.values, ...(p?.values ?? {}) };
      for (const k of ["buchstabe", "name", "schrift_buchstabe", "schrift_name", "buchstabe_hoehe", "name_hoehe", "tiefe", "name_y"] as const)
        if (s[k] !== undefined) values[k] = s[k]!;
      if (s.vorlage && p) setPreset(s.vorlage);
      commit({
        values,
        mode: s.druckart ?? cur.mode,
        colors: { letter: s.farbe_buchstabe ?? p?.colors.letter ?? cur.colors.letter, name: s.farbe_name ?? p?.colors.name ?? cur.colors.name },
      });
      setReason(s.begruendung ?? t("Einstellungen übernommen."));
    } catch (e: any) {
      setReason(null);
      alert(e.message);
    } finally {
      setAsking(false);
    }
  };

  const title = t("Namensschild {name}", { name: String(settings.values.name ?? "").trim() || t("ohne Namen") });
  const saveInfo = () => {
    const v = settings.values;
    return {
      title,
      briefing:
        t("Namensschild: großer Buchstabe „{letter}“ ({letterFont}) mit dem Namen „{name}“ ({nameFont}). {kind} Erstellt mit dem Namensschild-Assistenten.", {
          letter: String(v.buchstabe),
          letterFont: String(v.schrift_buchstabe),
          name: String(v.name),
          nameFont: String(v.schrift_name),
          kind:
            settings.mode === "einleger"
              ? t("Der Name wird als separater Einleger gedruckt und in die Aussparung gesetzt.")
              : t("Mehrfarbig in einem Stück: der Name ist die farbige Oberschicht."),
        }),
      note: "Erstellt mit dem Namensschild-Assistenten",
    };
  };

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady={t("Bitte Buchstabe und Name eingeben.")}
      open={open}
      saveInfo={saveInfo}
      headNote={
        loose > 0 && (
          <span className="chip foreign-chip foreign-note" title={t("Diese Teile hängen nicht am Schild und würden beim Druck abfallen.")}>
            {tn(loose, "⚠ {n} loses Teil – „verbinden“ einschalten oder Kontur/Steg erhöhen", "⚠ {n} lose Teile – „verbinden“ einschalten oder Kontur/Steg erhöhen")}
          </span>
        )
      }
    >
      <section className="tool-section">
        <h4>{t("Mit Claude gestalten")}</h4>
        <textarea
          rows={3}
          value={wish}
          onChange={(e) => setWish(e.target.value)}
          placeholder={t("z. B. für Emmas Kinderzimmer, verspielt, rosa und weiß, ca. 15 cm hoch")}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), void ask())}
        />
        <div className="tool-row">
          <button className="primary small-btn" disabled={asking || wish.trim().length < 3} onClick={() => void ask()}>
            {asking ? t("Claude überlegt …") : t("Vorschlag holen")}
          </button>
          {asking && <div className="spinner" />}
          <span className="muted small">{t("stellt Stil, Schriften, Farben und Maße ein")}</span>
        </div>
        {reason && <p className="tool-reason">{reason}</p>}
      </section>

      <section className="tool-section">
        <h4>{t("Stil")}</h4>
        <div className="tool-row wrap">
          {Object.entries(PRESETS).map(([k, p]) => (
            <button key={k} className={`pill-btn ${preset === k ? "active" : ""}`} onClick={() => applyPreset(k)}>
              <span className="swatch" style={{ background: p.colors.letter }} />
              <span className="swatch" style={{ background: p.colors.name }} />
              {p.label}
            </button>
          ))}
        </div>
      </section>

      <section className="tool-section">
        <h4>{t("Druckart")}</h4>
        <div className="seg">
          {(
            [
              ["mehrfarbig", t("Mehrfarbig (AMS)"), t("Ein Stück – der Name ist die farbige Oberschicht")],
              ["einleger", t("Name als Einleger"), t("Zwei Teile – den Namen separat drucken und einsetzen")],
            ] as [SignMode, string, string][]
          ).map(([mode, label, hint]) => (
            <button key={mode} className={settings.mode === mode ? "active" : ""} onClick={() => setMode(mode)} title={hint}>
              {label}
            </button>
          ))}
        </div>
        <div className="tool-row">
          <label className="color-field">
            <input type="color" value={settings.colors.letter} onChange={(e) => setColor("letter", e.target.value)} />
            {t("Buchstabe")}
          </label>
          <label className="color-field">
            <input type="color" value={settings.colors.name} onChange={(e) => setColor("name", e.target.value)} />
            {t("Name")}
          </label>
        </div>
      </section>

      <ParamPanel
        params={params}
        defaults={defaults}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => preset && applyPreset(preset)}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Alles rendert sofort im Browser. „Als Modell speichern“ legt ein Projekt an – dort kann Claude im Chat weiterbauen (z. B. Aufhängeloch, Herz statt i-Punkt).")}
      />
    </ToolPage>
  );
}
