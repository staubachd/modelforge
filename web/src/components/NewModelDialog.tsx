import { useState } from "react";
import { api } from "../api";
import { OCCASIONS } from "../tools/motifs";
import { CONCEPT_START, startKey } from "./concept";
import { isPhotoFile, readPhoto, suggestName } from "./RefUpload";
import { isSvgFile, readSvg, type SvgRef } from "../tools/svg";
import { t } from "../i18n";

// „Neues Modell“: frei (Titel + Briefing wie bisher) oder geführt – Fragen zum Anklicken, aus denen ein gegliedertes
// Briefing entsteht. Auf Wunsch startet Claude danach gleich mit Rückfragen und Entwürfen.
// In beiden Arten lassen sich Bilder anhängen (Vorbild, Skizze, Einbauort): Sie werden als Fotos ins Projekt geladen und
// im Briefing mit ihrer Bedeutung genannt – Claude sieht sie sich vor dem Bauen an.

const MAX_IMAGES = 4;

interface Attachment {
  key: number;
  fileName: string;
  name: string;
  jpeg: string;
  /** SVG-Grafik: wird als Vektor-Referenz hochgeladen (per import() einbindbar) statt als Foto. */
  svg?: SvgRef;
  /** Wie im normalen Upload: eigenes/neutrales Motiv oder fremdes Design (Modell wird „nur privat“). */
  origin: "" | "eigen" | "fremd";
  /** Was das Bild zeigen soll, z. B. „So soll der Stil sein“. */
  note: string;
}

const USES = [t("Aufhängen"), t("Hinstellen"), t("Verschenken"), t("Benutzen (Funktion)"), t("Fenster / Kühlschrank"), t("Torte / Blumentopf")];
const SIZES = [t("Klein (bis 5 cm)"), t("Mittel (5–12 cm)"), t("Groß (über 12 cm)")];
const STYLES = [t("Verspielt / kindlich"), t("Schlicht / modern"), t("Elegant"), t("Lustig"), t("Natürlich / rustikal"), t("Festlich")];
const COLORS = [t("Einfarbig"), t("2 Farben"), t("3–4 Farben (AMS)")];

function Pills({ options, value, multi, onChange }: { options: string[]; value: string[]; multi?: boolean; onChange: (v: string[]) => void }) {
  return (
    <div className="tool-row wrap">
      {options.map((o) => (
        <button
          type="button"
          key={o}
          className={`pill-btn ${value.includes(o) ? "active" : ""}`}
          onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : multi ? [...value, o] : [o])}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

const MODE_KEY = "mf-new-model-mode";
const savedGuided = () => {
  try {
    return localStorage.getItem(MODE_KEY) !== "frei";
  } catch {
    return true;
  }
};

export default function NewModelDialog({ close, open }: { close: () => void; open: (id: number) => void }) {
  const [guided, setGuidedState] = useState(savedGuided);
  const setGuided = (g: boolean) => {
    setGuidedState(g);
    try {
      localStorage.setItem(MODE_KEY, g ? "geführt" : "frei");
    } catch {
      /* nur für diese Sitzung */
    }
  };
  const [title, setTitle] = useState("");
  const [briefing, setBriefing] = useState("");
  // Geführt
  const [occasion, setOccasion] = useState("");
  const [what, setWhat] = useState("");
  const [forWhom, setForWhom] = useState("");
  const [uses, setUses] = useState<string[]>([]);
  const [size, setSize] = useState<string[]>([]);
  const [styles, setStyles] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [colorWish, setColorWish] = useState("");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState("");
  const [concept, setConcept] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  const [dropping, setDropping] = useState(false);

  const addImages = async (files: File[]) => {
    const photos = files.filter((f) => isPhotoFile(f) || isSvgFile(f)).slice(0, Math.max(0, MAX_IMAGES - images.length));
    if (files.length && !photos.length) return setError(t("Nur Bilder (JPG, PNG, WebP, SVG) – höchstens {MAX_IMAGES}.", { MAX_IMAGES }));
    setError("");
    for (const file of photos)
      try {
        const svg = isSvgFile(file) ? await readSvg(file) : undefined;
        const jpeg = svg ? "" : (await readPhoto(file)).jpeg;
        setImages((list) =>
          list.length >= MAX_IMAGES
            ? list
            : [...list, { key: Date.now() + Math.random(), fileName: file.name, name: suggestName(file.name), jpeg, svg, origin: "", note: "" }],
        );
      } catch (e: any) {
        setError(e.message);
      }
  };
  const updateImage = (key: number, patch: Partial<Attachment>) => setImages((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const missingOrigin = images.some((x) => !x.origin);

  const guidedBriefing = () =>
    [
      occasion && t("Anlass: {value}", { value: OCCASIONS[occasion]?.label ?? occasion }),
      what.trim() && t("Was: {value}", { value: what.trim() }),
      forWhom.trim() && t("Für: {value}", { value: forWhom.trim() }),
      uses.length && t("Verwendung: {value}", { value: uses.join(", ") }),
      size.length && t("Größe: {value}", { value: size[0] }),
      styles.length && t("Stil: {value}", { value: styles.join(", ") }),
      (colors.length || colorWish.trim()) && t("Farben: {value}", { value: [colors[0], colorWish.trim() && t("Wunsch: {value}", { value: colorWish.trim() })].filter(Boolean).join(" – ") }),
      text.trim() && t("Text auf dem Modell: „{value}“", { value: text.trim() }),
      notes.trim() && t("Sonstiges: {value}", { value: notes.trim() }),
    ]
      .filter(Boolean)
      .join("\n");

  const finalTitle = title.trim() || (guided ? [what.trim(), forWhom.trim() && t("für {value}", { value: forWhom.trim() })].filter(Boolean).join(" ") : "");
  const canCreate = (guided ? !!(finalTitle && what.trim()) : !!title.trim()) && !missingOrigin;
  const dirty = !!(title.trim() || briefing.trim() || what.trim() || notes.trim() || images.length);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || busy) return;
    setBusy(true);
    try {
      const text = guided ? guidedBriefing() : briefing;
      const { id } = await api.createProject(finalTitle.slice(0, 120), text);
      // Bilder als Fotos ins Projekt laden und mit ihrer Bedeutung im Briefing nennen
      if (images.length) {
        const lines: string[] = [];
        for (const img of images) {
          const ref = await api.uploadRef(
            id,
            img.svg
              ? { name: `${img.name}.svg`, originalName: img.fileName, origin: img.origin, svg: img.svg.svg, stats: img.svg.stats, images: [img.svg.preview, img.svg.topView] }
              : { name: `${img.name}.jpg`, originalName: img.fileName, origin: img.origin, photo: img.jpeg, stats: null },
          );
          lines.push(`- ${ref.name}${img.note.trim() ? ` – ${img.note.trim()}` : ""}${img.origin === "fremd" ? t(" (fremdes Design, nur privat)") : ""}`);
        }
        await api.updateProject(id, { briefing: `${text.trim()}${text.trim() ? "\n\n" : ""}${t("Bilder (bitte mit show_reference ansehen):")}\n${lines.join("\n")}` });
      }
      if (guided && concept)
        try {
          sessionStorage.setItem(startKey(id), CONCEPT_START);
        } catch {
          /* ohne Sitzungsspeicher startet der Nutzer selbst */
        }
      open(id);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  const imagesSection = (
    <div className="field">
      <span>
        {t("Bilder")}{" "}<span className="muted">{t("(optional – Vorbild, Skizze, Einbauort; auch per Strg+V oder Hineinziehen)")}</span>
      </span>
      {images.map((img) => (
        <div key={img.key} className="nm-image">
          <img src={img.svg ? `data:image/png;base64,${img.svg.preview}` : `data:image/jpeg;base64,${img.jpeg}`} alt="" />
          <div className="nm-image-body">
            <input value={img.note} onChange={(e) => updateImage(img.key, { note: e.target.value })} placeholder={t("Was zeigt das Bild? z. B. „So soll der Stil sein“")} />
            <div className="tool-row wrap">
              <button
                type="button"
                className={`pill-btn ${img.origin === "eigen" ? "active" : ""}`}
                title={t("Eigene Skizze, eigenes Teil, Gerät oder Einbauort, für den etwas Passendes gebaut werden soll")}
                onClick={() => updateImage(img.key, { origin: "eigen" })}
              >
                {t("Eigenes / neutrales Motiv")}
              </button>
              <button
                type="button"
                className={`pill-btn ${img.origin === "fremd" ? "active" : ""}`}
                title={t("Das Bild zeigt ein fremdes Produkt oder Modell – das Modell wird als „nur privat“ markiert")}
                onClick={() => updateImage(img.key, { origin: "fremd" })}
              >
                {t("Fremdes Design – nur privat")}
              </button>
              <button type="button" className="link-btn" onClick={() => setImages((l) => l.filter((x) => x.key !== img.key))}>
                {t("Entfernen")}
              </button>
            </div>
          </div>
        </div>
      ))}
      {images.length < MAX_IMAGES && (
        <label className={`nm-drop ${dropping ? "active" : ""}`}>
          <input
            type="file"
            accept="image/*,.svg"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void addImages(files);
            }}
          />
          {t("+ Bild hinzufügen")}
        </label>
      )}
      {missingOrigin && <span className="small nm-warn">{t("Bitte bei jedem Bild angeben, was es zeigt: eigenes Motiv oder fremdes Design.")}</span>}
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={() => !dirty && close()}>
      <form
        className="modal wide new-model"
        onSubmit={create}
        onClick={(e) => e.stopPropagation()}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((f) => isPhotoFile(f) || isSvgFile(f));
          if (!files.length) return;
          e.preventDefault();
          void addImages(files);
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDropping(false);
          void addImages([...e.dataTransfer.files]);
        }}
      >
        <h3>{t("Neues Modell")}</h3>
        <div className="seg">
          <button type="button" className={guided ? "active" : ""} onClick={() => setGuided(true)} title={t("Fragen zum Anklicken – gut für Deko, Geschenke und Anlässe")}>
            {t("Geführt")}
          </button>
          <button type="button" className={guided ? "" : "active"} onClick={() => setGuided(false)} title={t("Titel und Briefing selbst schreiben")}>
            {t("Frei")}
          </button>
        </div>

        {guided ? (
          <div className="new-model-fields">
            <label>
              {t("Anlass")}
              <select value={occasion} onChange={(e) => setOccasion(e.target.value)}>
                <option value="">{t("Kein besonderer Anlass")}</option>
                {Object.entries(OCCASIONS).map(([k, o]) => (
                  <option key={k} value={k}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Was soll es werden?")}
              <input value={what} onChange={(e) => setWhat(e.target.value)} autoFocus placeholder={t("z. B. Osterhase zum Hinstellen, Geschenkanhänger, Kerzenhalter …")} />
            </label>
            <label>
              {t("Für wen?")}{" "}<span className="muted">{t("(optional)")}</span>
              <input value={forWhom} onChange={(e) => setForWhom(e.target.value)} placeholder={t("z. B. Emma, 5 Jahre – oder: Kunden im Hofladen")} />
            </label>
            <div className="field">
              <span>{t("Verwendung")}</span>
              <Pills options={USES} value={uses} multi onChange={setUses} />
            </div>
            <div className="field">
              <span>{t("Größe")}</span>
              <Pills options={SIZES} value={size} onChange={setSize} />
            </div>
            <div className="field">
              <span>{t("Stil")}</span>
              <Pills options={STYLES} value={styles} multi onChange={setStyles} />
            </div>
            <div className="field">
              <span>{t("Farben")}</span>
              <Pills options={COLORS} value={colors} onChange={setColors} />
              <input value={colorWish} onChange={(e) => setColorWish(e.target.value)} placeholder={t("Farbwünsche (optional), z. B. rosa und weiß")} />
            </div>
            <label>
              {t("Text auf dem Modell")}{" "}<span className="muted">{t("(optional)")}</span>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("z. B. Name, Gruß oder Datum")} />
            </label>
            <label>
              {t("Sonstiges")}{" "}<span className="muted">{t("(optional)")}</span>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("Besonderheiten, Vorbilder, was es nicht sein soll …")} />
            </label>
            {imagesSection}
            <label>
              {t("Titel")}{" "}<span className="muted">{t("(optional – sonst aus „Was“ und „Für wen“)")}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={finalTitle || t("z. B. Osterhase Emma")} />
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={concept} onChange={(e) => setConcept(e.target.checked)} />
              {t("Claude startet gleich: erst Rückfragen, dann 2–3 Entwürfe zur Auswahl")}
            </label>
          </div>
        ) : (
          <>
            <label>
              {t("Titel")}
              <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder={t("z. B. Stifthalter Hexagon")} />
            </label>
            <label>
              {t("Briefing")}{" "}<span className="muted">{t("(optional, später änderbar)")}</span>
              <textarea
                rows={7}
                value={briefing}
                onChange={(e) => setBriefing(e.target.value)}
                placeholder={t("Zweck, Zielgruppe, ungefähre Maße, Material/Farben, Stil, Besonderheiten …\nz. B. Schreibtisch-Organizer für Stifte, ca. 80 mm hoch, modern-minimalistisch, PLA matt, zweifarbig möglich.")}
              />
            </label>
            {imagesSection}
          </>
        )}
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" onClick={close}>
            {t("Abbrechen")}
          </button>
          <button className="primary" disabled={!canCreate || busy}>
            {busy ? t("Lege an …") : guided && concept ? t("Anlegen und starten") : t("Anlegen")}
          </button>
        </div>
      </form>
    </div>
  );
}
