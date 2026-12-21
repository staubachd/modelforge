import { useEffect, useState } from "react";
import { api, type ProjectUsage, type RateLimit, type UsageOverview, type UsageTotals } from "../api";

export const fmtTokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 2 })} Mio.` : n >= 1e4 ? `${Math.round(n / 1e3)} k` : n.toLocaleString("de-DE");

export const fmtUsd = (n: number | null | undefined) =>
  n == null ? "–" : `${n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

export const totalTokens = (t: Pick<UsageTotals, "input" | "output" | "cacheRead" | "cacheWrite">) =>
  t.input + t.output + t.cacheRead + t.cacheWrite;

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min` : `${s} s`;
};

const STATUS: Record<string, string> = { ok: "ok", fehler: "Fehler", abgebrochen: "abgebrochen", auth: "Anmeldung" };

const COST_NOTE = (
  <p className="muted small">
    Die Kosten sind der <strong>API-Gegenwert</strong>, den die gleiche Nutzung über die bezahlte Claude-API kosten würde
    (Schätzung des Claude SDK). Über das Abo wird nichts pro Token berechnet – die Zahlen zeigen, wie viel vom
    Abo-Kontingent ein Modell ungefähr beansprucht. „Cache“ sind wiederverwendete Eingaben, die deutlich günstiger zählen.
  </p>
);

function TotalsTable({ rows }: { rows: { label: string; t: UsageTotals }[] }) {
  return (
    <table className="usage-table">
      <thead>
        <tr>
          <th />
          <th>Aufträge</th>
          <th>Eingabe</th>
          <th>Cache lesen</th>
          <th>Cache schreiben</th>
          <th>Ausgabe</th>
          <th>API-Gegenwert</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, t }) => (
          <tr key={label}>
            <td>{label}</td>
            <td>{t.jobs}</td>
            <td>{fmtTokens(t.input)}</td>
            <td>{fmtTokens(t.cacheRead)}</td>
            <td>{fmtTokens(t.cacheWrite)}</td>
            <td>{fmtTokens(t.output)}</td>
            <td>
              <strong>{fmtUsd(t.costUsd)}</strong>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const LIMIT_LABELS: Record<string, string> = {
  five_hour: "5-Stunden-Fenster",
  seven_day: "Woche (alle Modelle)",
  seven_day_opus: "Woche (Opus)",
  seven_day_sonnet: "Woche (Sonnet)",
  overage: "Zusatzkontingent",
};

function RateLimits({ limits }: { limits: RateLimit[] }) {
  if (!limits.length)
    return <p className="muted small">Noch keine Angaben – die Auslastung meldet Claude während eines Auftrags.</p>;
  return (
    <div className="rate-limits">
      {limits.map((l) => {
        const pct = l.utilization == null ? null : l.utilization <= 1 ? l.utilization * 100 : l.utilization;
        const resets = l.resetsAt ? new Date(l.resetsAt < 1e12 ? l.resetsAt * 1000 : l.resetsAt) : null;
        return (
          <div key={l.type} className={`rate-limit status-${l.status}`}>
            <div className="rate-head">
              <span>{LIMIT_LABELS[l.type] ?? l.type}</span>
              <strong>{pct == null ? (l.status === "allowed" ? "im Rahmen" : l.status) : `${Math.round(pct)} %`}</strong>
            </div>
            {pct != null && (
              <div className="bar">
                <div style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            )}
            <div className="muted small">
              {resets && `setzt zurück: ${resets.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · `}
              Stand {fmtDate(l.updatedAt)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Gesamtübersicht (Kopfzeile → „Verbrauch“). */
export function UsageOverviewDialog({ close }: { close: () => void }) {
  const [data, setData] = useState<UsageOverview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => void api.usage().then(setData).catch((e) => setError(e.message)), []);
  const month = new Date().toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>Claude-Verbrauch</h3>
        {error && <div className="form-error">{error}</div>}
        {data && (
          <>
            <h4>Abo-Auslastung</h4>
            <RateLimits limits={data.rateLimits} />
            <h4>Token und API-Gegenwert</h4>
            <TotalsTable
              rows={[
                { label: month, t: data.month },
                ...data.monthPerUser.map((u) => ({ label: `  davon ${u.user ?? "?"}`, t: u })),
                { label: "Gesamt", t: data.all },
              ]}
            />
            {COST_NOTE}
          </>
        )}
        <div className="modal-actions">
          <button onClick={close}>Schließen</button>
        </div>
      </div>
    </div>
  );
}

/** Verbrauch eines Projekts, aufgeschlüsselt nach Aufträgen. */
export function ProjectUsageDialog({ usage, close }: { usage: ProjectUsage; close: () => void }) {
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>Verbrauch dieses Modells</h3>
        <TotalsTable rows={[{ label: "Summe", t: usage.totals }]} />
        <h4>Aufträge</h4>
        {usage.jobs.length === 0 ? (
          <p className="muted">Noch keine Claude-Aufträge.</p>
        ) : (
          <div className="usage-scroll">
            <table className="usage-table">
              <thead>
                <tr>
                  <th>Zeit</th>
                  <th>Von</th>
                  <th>Status</th>
                  <th>Renders</th>
                  <th>Dauer</th>
                  <th>Eingabe (+Cache)</th>
                  <th>Ausgabe</th>
                  <th>API-Gegenwert</th>
                </tr>
              </thead>
              <tbody>
                {[...usage.jobs].reverse().map((j) => (
                  <tr key={j.id} title={j.model ?? ""}>
                    <td>{fmtDate(j.startedAt)}</td>
                    <td>{j.user ?? "–"}</td>
                    <td>{STATUS[j.status] ?? j.status}</td>
                    <td>{j.renders}</td>
                    <td>{fmtDuration(j.durationMs)}</td>
                    <td>{fmtTokens(j.input + j.cacheRead + j.cacheWrite)}</td>
                    <td>{fmtTokens(j.output)}</td>
                    <td>{fmtUsd(j.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {COST_NOTE}
        <div className="modal-actions">
          <button onClick={close}>Schließen</button>
        </div>
      </div>
    </div>
  );
}
