import { useEffect, useRef } from "react";
import type { Message } from "../api";
import { DraftsCard, QuestionCard } from "./ConceptCards";
import { CONCEPT_START } from "./concept";
import { rich, t, tx } from "../i18n";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const LINK = 'target="_blank" rel="noopener noreferrer"';

/** Zeilen-Formatierung: `code`, **fett**, *kursiv*, Links (nur http/https). Alles wird vorher maskiert. */
function inline(s: string) {
  // Code zuerst herausnehmen, damit darin nichts weiter umgewandelt wird.
  const codes: string[] = [];
  const t = esc(s)
    .replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, `<a href="$2" ${LINK}>$1</a>`)
    // nackte Links ohne abschließendes Satzzeichen
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]*[^\s<).,;:!?])/g, `$1<a href="$2" ${LINK}>$2</a>`);
  return t.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[Number(i)]}</code>`);
}

// Kleines Markdown: Absätze, Aufzählungen und nummerierte Listen, Überschriften, Code-Blöcke.
function renderMarkdown(text: string) {
  const out: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  let code: string[] | null = null;
  const flush = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((l) => `<li>${l}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  const flushCode = () => {
    if (code) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
    code = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) {
      if (code) flushCode();
      else {
        flush();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    const li = line.match(/^\s*([-*•]|\d+\.)\s+(.*)$/);
    if (li) {
      const tag = /\d/.test(li[1]) ? "ol" : "ul";
      if (list && list.tag !== tag) flush();
      (list ??= { tag, items: [] }).items.push(inline(li[2]));
      continue;
    }
    flush();
    const h = line.match(/^#{1,4}\s+(.*)$/);
    if (h) out.push(`<p><strong>${inline(h[1])}</strong></p>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  flushCode(); // noch offener Block (Antwort wird gerade geschrieben)
  return { __html: out.join("") };
}

interface Props {
  messages: Message[];
  partialText: string;
  running: boolean;
  status: string | null;
  /** Entwurf liegt beim Aufrufer, damit er einen Tab-Wechsel übersteht. */
  draft: string;
  onDraft: (text: string) => void;
  onSend: (text: string) => Promise<boolean>;
  onAbort: () => void;
  onShowVersion: (versionId: number) => void;
  /** Entwurf wählen: Version öffnen und Claude die Wahl mitteilen. */
  onChooseDraft: (versionId: number, text: string) => void;
  /** Vorhandenes Briefing – dann bietet ein leerer Chat den Start der Konzeptphase an. */
  briefing?: string;
  /** Foto oder 3D-Datei hochladen (Büroklammer oder Einfügen aus der Zwischenablage). */
  onAttach: (file: File) => void;
  onNewSession: () => void;
  /** Im Modell markierte Stellen, die mit der nächsten Nachricht mitgehen. */
  spots?: { nr: number; label: string }[];
  onRemoveSpot?: (nr: number) => void;
}

export default function Chat({
  messages,
  partialText,
  running,
  status,
  draft: text,
  onDraft: setText,
  onSend,
  onAbort,
  onShowVersion,
  onChooseDraft,
  briefing,
  onAttach,
  onNewSession,
  spots = [],
  onRemoveSpot,
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Nur mitscrollen, solange der Nutzer unten ist – wer nach oben liest, wird nicht zurückgerissen.
  const atBottom = useRef(true);
  const lastRole = messages[messages.length - 1]?.role;
  // Rückfragen und Entwürfe sind offen, bis der Nutzer danach etwas schreibt.
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  // Meldungen wie „Foto hochgeladen“ zählen nicht als Gespräch – die Startknöpfe bleiben sichtbar.
  const noConversation = messages.every((m) => m.role === "event");

  useEffect(() => {
    if (atBottom.current || lastRole === "user") endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, partialText, status, lastRole]);

  const send = async () => {
    if (!text.trim() || running) return;
    if (await onSend(text.trim())) setText("");
  };

  return (
    <div className="chat">
      <div
        className="chat-log"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {noConversation && !running && (
          <div className="chat-hint">
            {rich(
              "Beschreibe das Modell – z. B. <em>„Sechseckiger Stifthalter, 80 mm hoch, 2 mm Wand, unten 3 mm Boden, oben leicht abgeschrägt.“</em> Claude baut es in OpenSCAD, prüft das Ergebnis und du siehst jede Fassung rechts.",
            )}
            {briefing?.trim() && (
              <div className="chat-start">
                <button className="claude small-btn" onClick={() => void onSend(CONCEPT_START)}>
                  {t("Mit Rückfragen und Entwürfen starten")}
                </button>
                <button className="small-btn" onClick={() => void onSend(t("Bitte baue das Modell laut Briefing – ohne Rückfragen, triff sinnvolle Annahmen."))}>
                  {t("Direkt nach Briefing bauen")}
                </button>
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "question" ? (
            <QuestionCard key={m.id} content={m.content} open={i > lastUser} running={running} onSend={onSend} />
          ) : m.role === "drafts" ? (
            <DraftsCard
              key={m.id}
              content={m.content}
              open={i > lastUser}
              running={running}
              onShowVersion={onShowVersion}
              onChoose={onChooseDraft}
              onSend={onSend}
            />
          ) : m.role === "usage" ? (
            <div key={m.id} className="msg-usage">
              {tx(m.content)}
            </div>
          ) : m.role === "event" ? (
            <div
              key={m.id}
              className={`msg-event ${m.error || /fehl|Fehler|abgebrochen/i.test(m.content) ? "error" : ""} ${m.versionId ? "link" : ""}`}
              onClick={() => m.versionId && onShowVersion(m.versionId)}
            >
              {tx(m.content)}
            </div>
          ) : (
            <div key={m.id} className={`msg msg-${m.role}`}>
              <div className="msg-who">{m.role === "user" ? m.userName ?? t("Du") : "Claude"}</div>
              {m.role === "assistant" ? (
                <div className="msg-text" dangerouslySetInnerHTML={renderMarkdown(m.content)} />
              ) : (
                <div className="msg-text plain">{m.content}</div>
              )}
            </div>
          ),
        )}
        {partialText && (
          <div className="msg msg-assistant">
            <div className="msg-who">Claude</div>
            <div className="msg-text" dangerouslySetInnerHTML={renderMarkdown(partialText)} />
          </div>
        )}
        {running && (
          <div className="chat-status">
            <div className="spinner" /> {tx(status) ?? t("Claude arbeitet …")}
            <button className="link-btn" onClick={onAbort}>
              {t("Abbrechen")}
            </button>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="chat-foot">
        {messages.length > 0 && (
          <div className="chat-tools">
            <button
              className="pill-btn"
              disabled={running}
              onClick={onNewSession}
              title={t("Claude vergisst den bisherigen Verlauf – schneller und sparsamer bei langen Gesprächen. Der Chat bleibt sichtbar.")}
            >
              {t("Neues Gespräch")}
            </button>
          </div>
        )}
        {spots.length > 0 && (
          <div className="spot-chips" aria-label={t("Markierte Stellen")}>
            {spots.map((s) => (
              <button key={s.nr} className="spot-chip" onClick={() => onRemoveSpot?.(s.nr)} title={t("Markierung {nr} entfernen", { nr: s.nr })}>
                <b>{s.nr}</b> {s.label || t("Stelle")} <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        )}
        <div className="chat-input">
          <label htmlFor="chat-text" className="sr-only">
            {t("Nachricht an Claude")}
          </label>
          <textarea
            id="chat-text"
            rows={3}
            value={text}
            placeholder={
              running
                ? t("Claude arbeitet gerade …")
                : spots.length
                  ? t("Was soll dort anders werden? Z. B. „Bei 1 ein Loch, 5 mm“")
                  : t("Was soll Claude bauen oder ändern?")
            }
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              // Bild aus der Zwischenablage (z. B. Screenshot) → Upload-Dialog
              const img = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
              if (!img) return;
              e.preventDefault();
              onAttach(img);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="chat-input-bar">
            <button
              className="icon-btn"
              onClick={() => fileRef.current?.click()}
              aria-label={t("Foto, SVG oder STL anhängen")}
              title={t("Foto, SVG oder STL/3MF anhängen – Bilder auch per Strg+V ins Textfeld")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" />
              </svg>
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept="image/*,.svg,.stl,.3mf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onAttach(f);
              }}
            />
            <span className="chat-key-hint">{t("Strg+Enter")}</span>
            <button className="claude" disabled={running || !text.trim()} onClick={() => void send()} title={t("Senden (Strg+Enter)")}>
              {t("An Claude senden")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
