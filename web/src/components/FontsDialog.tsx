import { useEffect, useRef, useState } from "react";
import { api, type CustomFont } from "../api";
import { invalidateFonts } from "../openscad/fonts";
import { toBase64 } from "../openscad/render";
import { fmtBytes } from "./StorageDialog";
import { copyText } from "../clipboard";
import { t } from "../i18n";

// Vorschau im Browser: jede Schrift einmal als Webfont registrieren.
const loaded = new Set<number>();
function usePreviewFont(f: CustomFont) {
  const [ready, setReady] = useState(loaded.has(f.id));
  useEffect(() => {
    if (loaded.has(f.id)) return;
    const face = new FontFace(`ai3d-font-${f.id}`, `url(/api/fonts/${f.id}/file)`);
    face
      .load()
      .then((ff) => {
        document.fonts.add(ff);
        loaded.add(f.id);
        setReady(true);
      })
      .catch(() => undefined); // ohne Vorschau weiter
  }, [f.id]);
  return ready;
}

function FontRow({ f, sample, onDelete }: { f: CustomFont; sample: string; onDelete: () => void }) {
  const ready = usePreviewFont(f);
  const [copied, setCopied] = useState(false);
  return (
    <div className="font-row">
      <div className="font-info">
        <strong>{f.family}</strong> <span className="muted small">{f.style}</span>
        <div className="font-sample" style={ready ? { fontFamily: `"ai3d-font-${f.id}", sans-serif` } : undefined}>
          {sample || f.family}
        </div>
        <div className="muted small">
          {f.originalName} · {fmtBytes(f.size)}
          {f.createdBy ? ` · ${f.createdBy}` : ""}
        </div>
      </div>
      <div className="font-actions">
        <button
          className="small-btn"
          title={t("Angabe für OpenSCAD kopieren")}
          onClick={async () => {
            const text = `font = "${f.spec}"`;
            if (await copyText(text)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } else prompt(t("Kopieren nicht möglich – bitte hier markieren und mit Strg+C kopieren:"), text);
          }}
        >
          {copied ? t("Kopiert") : <code>{f.spec}</code>}
        </button>
        <button className="small-btn danger-text" onClick={onDelete}>
          {t("Löschen")}
        </button>
      </div>
    </div>
  );
}

/** Eigene Schriften (Kopfzeile → „Schriften“): hochladen, ansehen, löschen. Gilt für alle Modelle. */
export function FontsDialog({ close }: { close: () => void }) {
  const [fonts, setFonts] = useState<CustomFont[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState(t("Beispieltext ÄÖÜ äöüß 0123"));
  const fileRef = useRef<HTMLInputElement>(null);
  const load = () =>
    api
      .fonts()
      .then(setFonts)
      .catch((e) => setError(e.message));
  useEffect(() => void load(), []);

  const upload = async (files: File[]) => {
    setBusy(true);
    setError("");
    const failed: string[] = [];
    for (const file of files) {
      try {
        await api.uploadFont(file.name, toBase64(await file.arrayBuffer()));
      } catch (e: any) {
        failed.push(`${file.name}: ${e.message}`);
      }
    }
    invalidateFonts();
    await load();
    setBusy(false);
    if (failed.length) setError(failed.join("\n"));
  };

  const remove = async (f: CustomFont) => {
    if (!confirm(t("Schrift „{spec}“ löschen?\n\nModelle, die sie verwenden, rendern danach mit einer Ersatzschrift.", { spec: f.spec }))) return;
    try {
      await api.deleteFont(f.id);
      invalidateFonts();
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !busy && close()}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t("Eigene Schriften")}</h3>
        <p className="muted small">
          {t(
            "TTF- oder OTF-Dateien hochladen – sie stehen danach in allen Modellen für Beschriftungen bereit. Claude kennt die Liste: Im Chat einfach die Schrift nennen, z. B. „Beschriftung in {font}“. Bitte auf die Lizenz der Schrift achten, wenn die Modelle verkauft werden.",
            { font: fonts?.[0]?.family ?? "Roboto" },
          )}
        </p>
        <div className="font-toolbar">
          <button className="primary" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? t("Lade hoch …") : t("Schrift hochladen")}
          </button>
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept=".ttf,.otf,.ttc"
            onChange={(e) => {
              const list = [...(e.target.files ?? [])];
              e.target.value = "";
              if (list.length) void upload(list);
            }}
          />
          <input className="font-sample-input" value={sample} onChange={(e) => setSample(e.target.value)} placeholder={t("Vorschautext")} />
        </div>
        {error && <div className="form-error">{error}</div>}
        {!fonts && !error && <p className="muted">{t("Lade …")}</p>}
        {fonts && !fonts.length && <p className="muted">{t("Noch keine eigenen Schriften. Mitgeliefert sind die DejaVu-Schriften.")}</p>}
        {fonts && fonts.length > 0 && (
          <div className="font-list">
            {fonts.map((f) => (
              <FontRow key={f.id} f={f} sample={sample} onDelete={() => void remove(f)} />
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button onClick={close} disabled={busy}>
            {t("Schließen")}
          </button>
        </div>
      </div>
    </div>
  );
}
