import { useEffect } from "react";
import { loadMotifFont, MOTIF_CSS_FONT } from "../tools/motifFont";
import { t } from "../i18n";

/** Übersicht der Werkzeuge – Generatoren, die ohne Claude-Auftrag ein fertiges Modell erzeugen. */
export default function Tools() {
  useEffect(() => void loadMotifFont(), []);
  return (
    <div className="library">
      <div className="library-head">
        <div>
          <h1>{t("Werkzeuge")}</h1>
          <p className="muted">{t("Fertige Generatoren mit Reglern. Das Ergebnis lässt sich als Modell speichern und mit Claude weiterbauen.")}</p>
        </div>
      </div>
      <div className="cards">
        <a className="card tool-card" href="#/werkzeuge/namensschild">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-letter">E</span>
            <span className="tool-thumb-name">Emma</span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Namensschild")}</div>
            <div className="card-tags">{t("Großer Buchstabe mit Namen in Schreibschrift – mehrfarbig oder als Einleger, mit KI-Vorschlag.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/3d-name">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-3dname">Lilly</span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("3D-Name")}</div>
            <div className="card-tags">{t("Erhabener Schriftzug auf einer Basis, die dem Umriss folgt – mit gerader Standfläche, zweifarbig.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/sortierschale">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-tray">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} />
              ))}
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Sortierschale")}</div>
            <div className="card-tags">{t("Schubladeneinsatz mit Fächern nach Maß – abgerundete Innenkanten, große Schubladen werden automatisch geteilt.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/gridfinity">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-grid">
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i} className={i === 1 || i === 2 ? "bin wide" : i === 6 ? "bin" : ""} />
              ))}
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Gridfinity")}</div>
            <div className="card-tags">{t("Behälter und Grundplatten im 42-mm-Raster – mit Fächern, Stapelrand, Magneten; Platten passend zur Schublade.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/lithophan">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-litho">
              <span className="sun" />
              <span className="hill" />
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Lithophan")}</div>
            <div className="card-tags">{t("Foto als Relief, das gegen das Licht leuchtet – flach mit Standfuß, gebogen oder als Lampenzylinder.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/anlass-motive">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-motifs" style={{ fontFamily: `"${MOTIF_CSS_FONT}"` }}>
              <span>🎄</span>
              <span>🐰</span>
              <span>🎃</span>
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Anlass-Motive")}</div>
            <div className="card-tags">{t("Anhänger, Aufsteller, Tortenstecker und Ausstecher zu Weihnachten, Ostern, Geburtstag & Co. – Claude schlägt Motiv, Text und Farben vor.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/windlicht">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-windlicht">
              <span className="wall" />
              <span className="plug" />
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Windlicht")}</div>
            <div className="card-tags">{t("Viereckiger Schirm für LED-Teelichter mit Steckzapfen fürs Gestell – alle Maße per Regler.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/leuchtschild">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-sign">Emma</span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Leuchtschild")}</div>
            <div className="card-tags">{t("Schriftzug als Leuchtkasten für einen LED-Streifen – Gehäuse nach Umriss oder als Rechteck, Schrift oder Fläche leuchtet.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/text-illusion">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-illusion">
              <span>ANNA</span>
              <span>PAUL</span>
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Text-Illusion")}</div>
            <div className="card-tags">{t("Zwei Wörter in einem Schriftzug – von vorne liest man das eine, von der Seite das andere.")}</div>
          </div>
        </a>
        <a className="card tool-card" href="#/werkzeuge/spieleinsatz">
          <div className="thumb tool-thumb" aria-hidden="true">
            <span className="tool-thumb-insert">
              <span className="token" />
              <span className="token" />
              <span className="token" />
              <span className="deck" />
              <span className="deck" />
            </span>
          </div>
          <div className="card-body">
            <div className="card-title">{t("Spieleinsatz")}</div>
            <div className="card-tags">{t("Fächer für Kartenstapel nach Kartengröße und -zahl, mit Griffmulden, Marker-Fächern und Deckel.")}</div>
          </div>
        </a>
      </div>
    </div>
  );
}
