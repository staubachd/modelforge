import { useMemo } from "react";
import type { ModelStats, RenderedPart } from "../openscad/render";
import { grams, INFILL, OVERHANG_DEG, OVERHANG_MIN_MM2, overhangArea, oversized } from "../openscad/printcheck";
import { t, tx } from "../i18n";

interface Props {
  parts: RenderedPart[];
  stats?: ModelStats;
  buildVolume: [number, number, number];
  /** Letzter Render fehlgeschlagen – dann keine Prüfung des alten Stands zeigen. */
  error?: string | null;
  /** Gerendert wird erst per Button (gespeicherte Maße sind bekannt, die Geometrie noch nicht). */
  needsRender?: boolean;
  overhangShown?: boolean;
  onShowOverhang?: (on: boolean) => void;
}

const num = (n: number, d = 1) => n.toFixed(d).replace(".", ",");

/** Druckprüfung im Inspektor: Bauraum, Überhänge, Volumen und geschätztes Gewicht. */
export default function PrintCheck({ parts, stats, buildVolume, error, needsRender, overhangShown, onShowOverhang }: Props) {
  // Einmal je Render: alle Dreiecke prüfen (bei großen Modellen ein paar Millisekunden).
  const overhang = useMemo(() => (parts.length ? overhangArea(parts) : null), [parts]);

  if (!stats) return <p className="check-empty">{t("Sobald ein Modell gerendert ist, steht hier, ob es sich gut drucken lässt.")}</p>;
  if (error) return <p className="check-empty">{t("Der Code rendert gerade nicht – die Prüfung folgt nach dem nächsten gelungenen Render.")}</p>;

  const big = oversized(stats, buildVolume);
  const plates = stats.plates ?? 1;
  const bed = new Set(buildVolume).size === 1 ? `${buildVolume[0]} mm` : `${buildVolume.join(" × ")} mm`;
  const hasOverhang = overhang != null && overhang >= OVERHANG_MIN_MM2;

  return (
    <div className="print-check">
      <ul className="check-list">
        <li className={big.length ? "bad" : "ok"}>
          <span className="check-mark" aria-hidden="true">{big.length ? "!" : "✓"}</span>
          <span>
            {big.length
              ? stats.objects
                ? t("Größer als der Bauraum: {objects}", { objects: big.map((o) => tx(o.label)).join(", ") })
                : t("Größer als der Bauraum ({bed})", { bed })
              : `${t("Passt aufs Bett")}${plates > 1 ? t(", {n} Platten", { n: plates }) : ""}`}
          </span>
        </li>
        <li className={overhang == null ? "info" : hasOverhang ? "bad" : "ok"}>
          <span className="check-mark" aria-hidden="true">{overhang == null ? "i" : hasOverhang ? "!" : "✓"}</span>
          <span>
            {overhang == null
              ? needsRender
                ? t("Überhänge: nach dem Rendern geprüft")
                : t("Überhänge: noch nicht geprüft")
              : hasOverhang
                ? t("ca. {area} cm² Überhang über {deg}°", { area: num(overhang / 100), deg: OVERHANG_DEG })
                : t("Keine Überhänge über {deg}°", { deg: OVERHANG_DEG })}
            {hasOverhang && onShowOverhang && (
              <>
                {" "}
                <button className="link-btn inline" onClick={() => onShowOverhang(!overhangShown)}>
                  {overhangShown ? t("ausblenden") : t("zeigen")}
                </button>
              </>
            )}
          </span>
        </li>
      </ul>
      <dl className="check-facts">
        <dt>{t("Volumen")}</dt>
        <dd>{num(stats.volume / 1000)} cm³</dd>
        <dt title={stats.area != null ? t("Schätzung: 2 Wände, {infill} % Füllung", { infill: INFILL * 100 }) : t("Schätzung: massiv")}>{t("Filament ca.")}</dt>
        <dd>{t("{g} g PLA", { g: Math.round(grams(stats)) })}</dd>
        {parts.length > 1 && (
          <>
            <dt>{t("Teile")}</dt>
            <dd>{parts.length}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
