import { useRef } from "react";
import type { Ref } from "../api";
import { copyText } from "../clipboard";
import { rich, t } from "../i18n";

interface Props {
  refs: Ref[];
  ghostId: number | null;
  onPick: (file: File) => void;
  onToggleGhost: (ref: Ref) => void;
  onDelete: (ref: Ref) => void;
}

export default function RefsPanel({ refs, ghostId, onPick, onToggleGhost, onDelete }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="refs">
      <div
        className="drop-zone"
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const f = e.dataTransfer.files[0];
          if (f) onPick(f);
        }}
      >
        <strong>{t("STL, 3MF, SVG oder Foto hochladen")}</strong>
        <span className="muted small">{t("Klicken oder Datei hierher ziehen")}</span>
        <input
          ref={input}
          type="file"
          accept=".stl,.3mf,.svg,image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPick(f);
            e.target.value = "";
          }}
        />
      </div>
      <p className="muted small">
        {rich(
          "STL/3MF lassen sich beim Hochladen gleich als eigenes Druckobjekt <em>zum Modell hinzufügen</em> (bei Bedarf auf einer weiteren Platte). Claude sieht hochgeladene Dateien automatisch. Schreib im Chat, ob die Datei nur als <em>Vorlage</em> dienen soll („baue etwas in dieser Form“) oder ob sie <em>direkt abgeändert</em> werden soll („in diese Datei zwei 5-mm-Löcher“). Fotos dienen nur als Vorlage – wichtige Maße am besten dazuschreiben. SVG-Grafiken (Logos, Umrisse) kann Claude direkt als 2D-Form einbinden und z. B. als Relief, Schrift oder Ausstecher extrudieren.",
        )}
      </p>
      {refs.map((r) => (
        <div key={r.id} className={`ref-item ${r.origin}`}>
          {r.kind !== "modell" ? (
            <a href={`/api/refs/${r.id}/1`} target="_blank" rel="noreferrer" title={t("Bild groß öffnen")}>
              <img src={`/api/refs/${r.id}/1`} alt="" loading="lazy" />
            </a>
          ) : (
            <img src={`/api/refs/${r.id}/1`} alt="" loading="lazy" />
          )}
          <div className="ref-info">
            <code>{r.name}</code>
            <div className="muted small ellipsis" title={r.originalName}>
              {r.originalName}
            </div>
            <div className="muted small">
              {r.stats ? `${r.stats.size.map((n) => n.toFixed(0)).join(" × ")} mm` : ""}
              {r.createdBy ? ` · ${r.createdBy}` : ""}
            </div>
            <span className={`chip origin-${r.origin}`}>{r.origin === "fremd" ? t("Fremd – nur privat") : r.kind === "foto" ? t("Eigenes Foto") : t("Eigene Datei")}</span>
          </div>
          <div className="ref-actions">
            {r.kind !== "foto" && (
              <>
                {r.kind === "modell" && (
                  <button className={`small-btn ${ghostId === r.id ? "active-btn" : ""}`} onClick={() => onToggleGhost(r)} title={t("Halbtransparent im 3D-Viewer zeigen")}>
                    {ghostId === r.id ? t("Ausblenden") : t("Einblenden")}
                  </button>
                )}
                <button
                  className="small-btn"
                  title={t("OpenSCAD-Befehl kopieren")}
                  onClick={async () => {
                    const text =
                      r.kind === "vektor" ? `linear_extrude(height = 2) import("${r.name}", center = true);` : `import("${r.name}", convexity = 6);`;
                    if (!(await copyText(text))) prompt(t("Kopieren nicht möglich – bitte hier markieren und mit Strg+C kopieren:"), text);
                  }}
                >
                  {t("import() kopieren")}
                </button>
              </>
            )}
            <a className="small-btn link-like" href={`/api/refs/${r.id}/stl`}>
              {r.kind === "foto" ? "JPG" : r.kind === "vektor" ? "SVG" : "STL"}
            </a>
            <button className="small-btn danger-btn" onClick={() => onDelete(r)}>
              {t("Löschen")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
