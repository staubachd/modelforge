import { useState } from "react";
import { MOTIF_CSS_FONT } from "../tools/motifFont";
import { cleanMotif, OCCASIONS } from "../tools/motifs";
import { t } from "../i18n";

/** Motivkatalog nach Anlass (Noto Emoji) mit Eingabe für ein anderes Emoji – Anlass-Motive. */
export default function MotifPicker({
  occasion,
  setOccasion,
  value,
  onPick,
  showOccasions = true,
}: {
  occasion: string;
  setOccasion: (key: string) => void;
  value: string;
  onPick: (motif: string) => void;
  /** Anlass-Knöpfe über dem Raster (aus, wenn die Seite sie schon anderswo zeigt). */
  showOccasions?: boolean;
}) {
  const [custom, setCustom] = useState("");
  return (
    <>
      {showOccasions && (
        <div className="tool-row wrap">
          {Object.entries(OCCASIONS).map(([key, o]) => (
            <button key={key} className={`pill-btn ${occasion === key ? "active" : ""}`} onClick={() => setOccasion(key)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      <div className="motif-grid" style={{ fontFamily: `"${MOTIF_CSS_FONT}"` }}>
        {OCCASIONS[occasion].motifs.map((x) => (
          <button key={x.char} className={value === x.char ? "active" : ""} title={x.label} onClick={() => onPick(x.char)}>
            {x.char}
          </button>
        ))}
      </div>
      <label className="motif-custom">
        <span className="muted small">{t("Anderes Emoji")}</span>
        <input
          type="text"
          value={custom}
          placeholder={t("z. B. {example}", { example: "🦒" })}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && cleanMotif(custom) && onPick(cleanMotif(custom))}
          onBlur={() => cleanMotif(custom) && onPick(cleanMotif(custom))}
        />
      </label>
    </>
  );
}
