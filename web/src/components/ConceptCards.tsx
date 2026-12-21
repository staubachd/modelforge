import { useState } from "react";
import { t } from "../i18n";

// Konzeptphase im Chat: Rückfragen mit Auswahlknöpfen und Entwürfe zur Auswahl.
// Der Inhalt kommt als JSON aus der Nachricht (Werkzeuge rueckfrage / entwuerfe_vorstellen in server/agent.ts).

interface Question {
  frage: string;
  optionen: string[];
  mehrfach?: boolean;
}

interface Draft {
  version: number;
  versionId: number;
  titel: string;
  beschreibung: string;
}

const parse = <T,>(content: string): T | null => {
  try {
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
};

const LETTERS = "ABC";

/** Rückfragen: je Frage Knöpfe (einzeln oder mehrfach), dazu ein freies Feld. `open` = noch nicht beantwortet. */
export function QuestionCard({ content, open, running, onSend }: { content: string; open: boolean; running: boolean; onSend: (text: string) => Promise<boolean> }) {
  const data = parse<{ fragen: Question[] }>(content);
  const [picked, setPicked] = useState<string[][]>(() => (data?.fragen ?? []).map(() => []));
  const [extra, setExtra] = useState("");
  if (!data?.fragen?.length) return null;

  const toggle = (qi: number, opt: string, multi: boolean) =>
    setPicked((p) => p.map((sel, i) => (i !== qi ? sel : sel.includes(opt) ? sel.filter((o) => o !== opt) : multi ? [...sel, opt] : [opt])));
  const answered = picked.some((p) => p.length) || extra.trim();
  const submit = async () => {
    const lines = data.fragen.map((q, i) => `${i + 1}. ${q.frage} → ${picked[i].length ? picked[i].join(", ") : t("egal / du entscheidest")}`);
    const text = `${t("Meine Antworten:")}\n${lines.join("\n")}${extra.trim() ? `\n\n${t("Dazu: {text}", { text: extra.trim() })}` : ""}`;
    await onSend(text);
  };

  return (
    <div className={`concept-card ${open ? "" : "closed"}`}>
      <div className="msg-who">{t("Claude fragt nach")}</div>
      {data.fragen.map((q, qi) => (
        <div key={qi} className="concept-question">
          <div className="concept-q">
            {q.frage}
            {q.mehrfach && <span className="muted small">{" "}{t("(mehrere möglich)")}</span>}
          </div>
          <div className="concept-options">
            {q.optionen.map((o) => (
              <button key={o} className={`pill-btn ${picked[qi]?.includes(o) ? "active" : ""}`} disabled={!open} onClick={() => toggle(qi, o, !!q.mehrfach)}>
                {o}
              </button>
            ))}
          </div>
        </div>
      ))}
      {open && (
        <>
          <input className="concept-extra" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={t("Eigene Antwort oder Ergänzung (optional)")} />
          <div className="tool-row wrap">
            <button className="claude small-btn" disabled={running || !answered} onClick={() => void submit()}>
              {t("Antworten")}
            </button>
            <button className="small-btn" disabled={running} onClick={() => void onSend(t("Einfach machen – triff sinnvolle Annahmen und leg los."))}>
              {t("Ohne Antworten loslegen")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Entwürfe: Vorschaubild je Version, „Ansehen“ öffnet sie, „Diesen nehmen“ öffnet sie und sagt Claude Bescheid. */
export function DraftsCard({
  content,
  open,
  running,
  onShowVersion,
  onChoose,
  onSend,
}: {
  content: string;
  open: boolean;
  running: boolean;
  onShowVersion: (versionId: number) => void;
  onChoose: (versionId: number, text: string) => void;
  onSend: (text: string) => Promise<boolean>;
}) {
  const data = parse<{ entwuerfe: Draft[] }>(content);
  if (!data?.entwuerfe?.length) return null;
  return (
    <div className={`concept-card ${open ? "" : "closed"}`}>
      <div className="msg-who">{t("Entwürfe zur Auswahl")}</div>
      <div className="draft-grid">
        {data.entwuerfe.map((d, i) => (
          <div key={d.versionId} className="draft">
            <button className="draft-thumb" onClick={() => onShowVersion(d.versionId)} title={t("Version {version} ansehen", { version: d.version })}>
              <img src={`/api/versions/${d.versionId}/png`} alt="" loading="lazy" />
              <span className="draft-letter">{LETTERS[i]}</span>
            </button>
            <div className="draft-title">{d.titel}</div>
            <div className="draft-text">{d.beschreibung}</div>
            {open && (
              <button
                className="claude small-btn"
                disabled={running}
                onClick={() => onChoose(d.versionId, t("Ich nehme Entwurf {letter} „{title}“ (Version {nr}). Bitte arbeite diesen aus.", { letter: LETTERS[i], title: d.titel, nr: d.version }))}
              >
                {t("Diesen nehmen")}
              </button>
            )}
          </div>
        ))}
      </div>
      {open && (
        <button className="small-btn" disabled={running} onClick={() => void onSend(t("Keiner der Entwürfe passt. Bitte schlag 2–3 neue, deutlich andere Entwürfe vor."))}>
          {t("Keiner passt – neue Entwürfe")}
        </button>
      )}
    </div>
  );
}
