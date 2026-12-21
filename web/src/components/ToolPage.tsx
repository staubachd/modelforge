import { useState, type CSSProperties, type ReactNode } from "react";
import type { SaveInfo, ToolModel, ToolSettings } from "../tools/useToolModel";
import Splitter, { loadLeftWidth } from "./Splitter";
import Viewer from "./Viewer";
import PrintCheck from "./PrintCheck";
import { t } from "../i18n";

interface Props<S extends ToolSettings> {
  model: ToolModel<S>;
  buildVolume: [number, number, number];
  title: string;
  /** Hinweis in der 3D-Ansicht, solange `model.ready` false ist. */
  notReady: string;
  /** Wird beim Speichern abgefragt; danach öffnet sich das neue Projekt. */
  saveInfo: () => SaveInfo;
  open: (id: number) => void;
  headNote?: ReactNode;
  /** Inhalt der linken Spalte (Abschnitte und Regler). */
  children: ReactNode;
}

/** Seitenrahmen eines Werkzeugs: Regler links, verstellbare Spaltenbreite, 3D-Ansicht mit Export und „Als Modell speichern“. */
export default function ToolPage<S extends ToolSettings>({ model, buildVolume, title, notReady, saveInfo, open, headNote, children }: Props<S>) {
  const [leftWidth, setLeftWidth] = useState(loadLeftWidth);
  const { ready, out, exporting, saving } = model;
  const save = async () => {
    const id = await model.saveAsModel(saveInfo());
    if (id != null) open(id);
  };

  const parts = ready ? (out?.parts ?? []) : [];
  const stats = ready ? out?.stats : undefined;

  return (
    <div className="project-page">
      <section className="model-bar" aria-label={t("Werkzeug")}>
        <div className="model-title">
          <h1 className="tool-title">{title}</h1>
          <div className="model-meta">
            <span>{t("Rechnet im Browser, ohne Claude-Auftrag. Beim Speichern wird daraus ein normales Modell.")}</span>
          </div>
        </div>
        <div className="model-actions">
          <button disabled={!ready || exporting || !out} onClick={() => void model.exportFile("stl", title)} title={t("Alle Teile als eine STL")}>
            {t("STL")}
          </button>
          <button disabled={!ready || exporting || !out} onClick={() => void model.exportFile("3mf", title)} title={t("3MF für Bambu Studio (Teile mit Farben)")}>
            {t("Export 3MF")}
          </button>
          <button className="primary" disabled={!ready || saving || !out} onClick={() => void save()} title={t("Als Projekt mit Versionen und Gespräch speichern")}>
            {saving ? t("Speichere …") : t("Als Modell speichern")}
          </button>
        </div>
      </section>

      <div className="project with-inspector" style={leftWidth ? ({ "--left-w": `${leftWidth}px` } as CSSProperties) : undefined}>
        <aside className="left" aria-label={t("Einstellungen")}>
          <div className="tool-panel">{children}</div>
        </aside>

        <Splitter onChange={setLeftWidth} />

        <Viewer
          parts={parts}
          stats={stats}
          buildVolume={buildVolume}
          busy={model.busy}
          error={ready ? model.error : notReady}
          fitKey={model.fitKey}
          headNote={ready && headNote}
        />

        <aside className="inspector" aria-label={t("Druckprüfung")}>
          <section className="insp-section">
            <h2>{t("Druckprüfung")}</h2>
            <PrintCheck parts={parts} stats={stats} buildVolume={buildVolume} error={ready ? model.error : null} />
          </section>
          <section className="insp-section">
            <p>{t("Nach dem Speichern kannst du das Modell im Gespräch mit Claude weiterbauen, zum Beispiel mit einer Beschriftung.")}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
