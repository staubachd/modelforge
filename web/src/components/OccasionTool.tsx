import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { parseParams } from "../openscad/params";
import { customFonts } from "../openscad/fonts";
import { TEXT_FONTS } from "../openscad/bundledFonts";
import { countBodies } from "../openscad/export";
import { loadMotifFont } from "../tools/motifFont";
import { ALL_MOTIFS, cleanMotif, OCCASIONS } from "../tools/motifs";
import { DEFAULT_SETTINGS, DEFAULT_VALUES, occasionCode, PRODUCT_VALUES, PRODUCTS, type OccasionSettings, type Product } from "../tools/occasion";
import { useToolModel } from "../tools/useToolModel";
import MotifPicker from "./MotifPicker";
import ParamPanel from "./ParamPanel";
import ToolPage from "./ToolPage";
import { t, tn } from "../i18n";

/** Teile-Schalter legt das Werkzeug fest, das Motiv wird im Katalog gewählt. */
const HIDDEN = new Set(["part", "motiv"]);

const motifLabel = (c: string) => ALL_MOTIFS.find((m) => m.char === c)?.label ?? t("Motiv");

export default function OccasionTool({ buildVolume, open }: { buildVolume: [number, number, number]; open: (id: number) => void }) {
  const [extraFonts, setExtraFonts] = useState<string[]>([]);
  const [occasion, setOccasion] = useState("ostern");
  const m = useToolModel<OccasionSettings>({
    initial: DEFAULT_SETTINGS,
    code: (s) => occasionCode(s, extraFonts),
    ready: (s) => !!cleanMotif(String(s.values.motiv ?? "")),
    buildVolume,
  });
  const { settings, settingsRef, commit } = m;

  // KI-Vorschlag
  const [wish, setWish] = useState("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    void loadMotifFont();
    void customFonts().then((fs) => setExtraFonts(fs.map((f) => f.family)));
  }, []);

  const params = useMemo(() => parseParams(m.code).filter((p) => !HIDDEN.has(p.name)), [m.code]);
  const defaults = useMemo(() => new Map(Object.entries({ ...DEFAULT_VALUES, ...PRODUCT_VALUES[settings.product] })), [settings.product]);

  // Lose Teile der Basis (z. B. Konfetti-Stücke) – würden beim Druck abfallen.
  const loose = useMemo(() => {
    const base = m.out?.parts.find((p) => p.name === "basis" || p.name === "ausstecher");
    return base ? countBodies(base.stl) - 1 : 0;
  }, [m.out]);

  const setValues = (patch: Record<string, unknown>) =>
    commit({ ...settingsRef.current, values: { ...settingsRef.current.values, ...(patch as OccasionSettings["values"]) } });
  const setProduct = (product: Product) => {
    const cur = settingsRef.current;
    if (cur.product !== product) commit({ ...cur, product, values: { ...cur.values, ...PRODUCT_VALUES[product] } });
  };
  const setColors = (colors: OccasionSettings["colors"]) => commit({ ...settingsRef.current, colors });

  const ask = async () => {
    if (wish.trim().length < 3 || asking) return;
    setAsking(true);
    setReason(null);
    try {
      const cur = settingsRef.current;
      const s = await api.occasionSuggestion({
        beschreibung: wish.trim(),
        aktuell: { produkt: cur.product, ...cur.values, farbe_basis: cur.colors.base, farbe_motiv: cur.colors.motif },
        produkte: Object.entries(PRODUCTS).map(([key, p]) => ({ key, label: p.label, hinweis: p.hint })),
        anlaesse: Object.keys(OCCASIONS),
        motive: Object.entries(OCCASIONS).flatMap(([key, o]) => o.motifs.map((x) => ({ zeichen: x.char, name: x.label, anlass: key }))),
        schriften: [...TEXT_FONTS.map((f) => f.family), ...extraFonts],
      });
      const product = (s.produkt as Product | undefined) ?? cur.product;
      const values = { ...cur.values, ...(product !== cur.product ? PRODUCT_VALUES[product] : {}) };
      if (s.motiv) values.motiv = s.motiv;
      if (s.text !== undefined) values.text_inhalt = s.text;
      if (s.schrift) values.schrift = s.schrift;
      if (s.groesse) values.groesse = s.groesse;
      if (s.linien) values.linien = s.linien;
      commit({ product, values, colors: { base: s.farbe_basis ?? cur.colors.base, motif: s.farbe_motiv ?? cur.colors.motif } });
      if (s.anlass && OCCASIONS[s.anlass]) setOccasion(s.anlass);
      setReason(s.begruendung ?? t("Einstellungen übernommen."));
    } catch (e: any) {
      alert(e.message);
    } finally {
      setAsking(false);
    }
  };

  const v = settings.values;
  const motif = cleanMotif(String(v.motiv ?? ""));
  const text = String(v.text_inhalt ?? "").trim();
  const title = `${PRODUCTS[settings.product].label} ${motifLabel(motif)}${text && settings.product !== "ausstecher" ? ` ${text}` : ""}`;

  return (
    <ToolPage
      model={m}
      buildVolume={buildVolume}
      title={title}
      notReady={t("Bitte ein Motiv wählen.")}
      open={open}
      saveInfo={() => ({
        title,
        briefing:
          t(
            "{product} mit dem Motiv {motif} ({motifName}){extra}. Das Motiv ist ein einfarbiges Emoji der Schrift Noto Emoji: fill() ergibt die Silhouette, die Linien sind die Details. Erstellt mit dem Werkzeug „Anlass-Motive“.",
            {
              product: PRODUCTS[settings.product].label,
              motif,
              motifName: motifLabel(motif),
              extra: text && settings.product !== "ausstecher" ? t(" und dem Text „{text}“", { text }) : "",
            },
          ),
        note: "Erstellt mit dem Werkzeug „Anlass-Motive“",
      })}
      headNote={
        loose > 0 && (
          <span className="chip foreign-chip foreign-note" title={t("Diese Teile hängen nicht am Rest und würden beim Druck abfallen.")}>
            {tn(loose, "⚠ {n} loses Teil – Rand erhöhen", "⚠ {n} lose Teile – Rand erhöhen")}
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
          placeholder={t("z. B. Christbaumanhänger für Oma Gerda, rot und gold – oder: Tortenstecker zum 5. Geburtstag von Ben, Dino-Fan")}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), void ask())}
        />
        <div className="tool-row">
          <button className="primary small-btn" disabled={asking || wish.trim().length < 3} onClick={() => void ask()}>
            {asking ? t("Claude überlegt …") : t("Vorschlag holen")}
          </button>
          {asking && <div className="spinner" />}
          <span className="muted small">{t("wählt Produkt, Motiv, Text und Farben")}</span>
        </div>
        {reason && <p className="tool-reason">{reason}</p>}
      </section>

      <section className="tool-section">
        <h4>{t("Produkt")}</h4>
        <div className="seg">
          {(Object.entries(PRODUCTS) as [Product, (typeof PRODUCTS)[Product]][]).map(([key, p]) => (
            <button key={key} className={settings.product === key ? "active" : ""} onClick={() => setProduct(key)} title={p.hint}>
              {p.label}
            </button>
          ))}
        </div>
        <span className="muted small">{PRODUCTS[settings.product].hint}</span>
      </section>

      <section className="tool-section">
        <h4>{t("Motiv")}</h4>
        <MotifPicker occasion={occasion} setOccasion={setOccasion} value={motif} onPick={(motiv) => setValues({ motiv })} />
      </section>

      <section className="tool-section">
        <h4>{t("Farben")}</h4>
        <div className="tool-row wrap">
          {Object.entries(OCCASIONS).map(([key, o]) => (
            <button
              key={key}
              className={`pill-btn ${settings.colors.base === o.colors.base && settings.colors.motif === o.colors.motif ? "active" : ""}`}
              onClick={() => setColors({ ...o.colors })}
              title={t("Farben für {label}", { label: o.label })}
            >
              <span className="swatch" style={{ background: o.colors.base }} />
              <span className="swatch" style={{ background: o.colors.motif }} />
              {o.label}
            </button>
          ))}
        </div>
        <div className="tool-row">
          <label className="color-field">
            <input type="color" value={settings.colors.base} onChange={(e) => setColors({ ...settings.colors, base: e.target.value.toUpperCase() })} />
            {settings.product === "ausstecher" ? t("Ausstecher") : t("Basis")}
          </label>
          <label className="color-field">
            <input type="color" value={settings.colors.motif} onChange={(e) => setColors({ ...settings.colors, motif: e.target.value.toUpperCase() })} />
            {settings.product === "ausstecher" ? t("Stempel") : t("Motivlinien")}
          </label>
        </div>
      </section>

      <ParamPanel
        params={params}
        defaults={defaults}
        live={m.live}
        onChange={m.onParam}
        onResetAll={() => setValues({ ...DEFAULT_VALUES, ...PRODUCT_VALUES[settings.product], motiv: motif })}
        onUndo={m.undo}
        onRedo={m.redo}
        canUndo={m.canUndo}
        canRedo={m.canRedo}
        note={t("Motive aus der freien Schrift Noto Emoji – die Silhouette wird automatisch gefüllt, die Linien werden erhaben (zweifarbig) oder vertieft. „Als Modell speichern“ legt ein Projekt an, in dem Claude weiterbauen kann.")}
      />
    </ToolPage>
  );
}
