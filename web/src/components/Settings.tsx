import { useState } from "react";
import { api, type User } from "../api";
import { LANGUAGES, lang, switchLang, t, type Lang } from "../i18n";

interface Props {
  user: User;
  buildVolume: [number, number, number];
  openUsers: () => void;
  openFonts: () => void;
  openStorage: () => void;
  openUsage: () => void;
}

/** Einstellungen: Persönliches (Sprache) und der Weg zu allem, was für die ganze App gilt. */
export default function Settings({ user, buildVolume, openUsers, openFonts, openStorage, openUsage }: Props) {
  const [saving, setSaving] = useState<Lang | null>(null);
  const [error, setError] = useState("");

  const choose = async (next: Lang) => {
    if (next === lang() || saving) return;
    setSaving(next);
    setError("");
    try {
      await api.saveSettings(next);
      if (switchLang(next)) return; // Seite lädt neu
    } catch (err: any) {
      setError(err.message);
    }
    setSaving(null);
  };

  const admin: [string, string, () => void][] = [
    [t("Benutzer"), t("Wer sich anmelden kann; neue Benutzer anlegen."), openUsers],
    [t("Schriften"), t("Eigene Schriften für Beschriftungen hochladen und löschen."), openFonts],
    [t("Speicher"), t("Belegter Platz je Modell; alte STL- und 3MF-Dateien aufräumen."), openStorage],
    [t("Verbrauch"), t("Auslastung des Claude-Abos und Token je Monat."), openUsage],
  ];

  return (
    <div className="library settings">
      <div className="library-head">
        <h1>{t("Einstellungen")}</h1>
      </div>

      <section aria-labelledby="settings-personal">
        <h2 id="settings-personal">{t("Persönlich")}</h2>
        <p className="muted">{t("Gilt nur für {name}, auf jedem Gerät.", { name: user.name })}</p>
        <div className="settings-list">
          <div className="settings-row">
            <div>
              <div className="settings-label" id="settings-lang">
                {t("Sprache")}
              </div>
              <div className="muted">
                {t("Oberfläche und Antworten von Claude. Bestehende Gespräche, Titel und Briefings bleiben, wie sie sind.")}
              </div>
              {error && (
                <div className="error-text" role="alert">
                  {error}
                </div>
              )}
            </div>
            <div className="seg" role="group" aria-labelledby="settings-lang">
              {LANGUAGES.map((l) => (
                <button
                  key={l.key}
                  lang={l.key}
                  className={(saving ?? lang()) === l.key ? "active" : ""}
                  aria-pressed={(saving ?? lang()) === l.key}
                  disabled={!!saving}
                  onClick={() => void choose(l.key)}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="settings-app">
        <h2 id="settings-app">{t("Verwaltung")}</h2>
        <p className="muted">{t("Gilt für alle Benutzer.")}</p>
        <div className="settings-list">
          {admin.map(([label, text, open]) => (
            <div className="settings-row" key={label}>
              <div>
                <div className="settings-label">{label}</div>
                <div className="muted">{text}</div>
              </div>
              <button onClick={open} aria-label={t("{name} öffnen", { name: label })}>
                {t("Öffnen")}
              </button>
            </div>
          ))}
          <div className="settings-row">
            <div>
              <div className="settings-label">{t("Drucker und Bauraum")}</div>
              <div className="muted">{t("Der Bauraum wird auf dem Server in der .env festgelegt (BUILD_VOLUME).")}</div>
            </div>
            <div className="settings-value">Bambu Lab X2D · {buildVolume.join(" × ")} mm</div>
          </div>
        </div>
      </section>
    </div>
  );
}
