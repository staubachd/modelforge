import { useEffect, useState } from "react";
import { api, type ProjectUsage, type RateLimit, type UsageOverview, type UsageTotals } from "../api";
import { locale, rich, t } from "../i18n";

export const fmtTokens = (n: number) =>
  n >= 1e6 ? t("{num} Mio.", { num: (n / 1e6).toLocaleString(locale(), { maximumFractionDigits: 2 }) }) : n >= 1e4 ? `${Math.round(n / 1e3)} k` : n.toLocaleString(locale());

export const fmtUsd = (n: number | null | undefined) =>
  n == null ? "–" : `${n.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

export const totalTokens = (t: Pick<UsageTotals, "input" | "output" | "cacheRead" | "cacheWrite">) =>
  t.input + t.output + t.cacheRead + t.cacheWrite;

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min` : `${s} s`;
};

const STATUS: Record<string, string> = { ok: "ok", fehler: t("Fehler"), abgebrochen: t("abgebrochen"), auth: t("Anmeldung") };

const COST_NOTE = (
  <p className="muted small">
    {rich("Die Kosten sind der <b>API-Gegenwert</b>, den die gleiche Nutzung über die bezahlte Claude-API kosten würde (Schätzung des Claude SDK). Über das Abo wird nichts pro Token berechnet – die Zahlen zeigen, wie viel vom Abo-Kontingent ein Modell ungefähr beansprucht. „Cache“ sind wiederverwendete Eingaben, die deutlich günstiger zählen.")}
  </p>
);

function TotalsTable({ rows }: { rows: { label: string; t: UsageTotals }[] }) {
  return (
    <table className="usage-table">
      <thead>
        <tr>
          <th />
          <th>{t("Aufträge")}</th>
          <th>{t("Eingabe")}</th>
          <th>{t("Cache lesen")}</th>
          <th>{t("Cache schreiben")}</th>
          <th>{t("Ausgabe")}</th>
          <th>{t("API-Gegenwert")}</th>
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
  five_hour: t("5-Stunden-Fenster"),
  seven_day: t("Woche (alle Modelle)"),
  seven_day_opus: t("Woche (Opus)"),
  seven_day_sonnet: t("Woche (Sonnet)"),
  overage: t("Zusatzkontingent"),
};

function RateLimits({ limits }: { limits: RateLimit[] }) {
  if (!limits.length)
    return <p className="muted small">{t("Noch keine Angaben – die Auslastung meldet Claude während eines Auftrags.")}</p>;
  return (
    <div className="rate-limits">
      {limits.map((l) => {
        const pct = l.utilization == null ? null : l.utilization <= 1 ? l.utilization * 100 : l.utilization;
        const resets = l.resetsAt ? new Date(l.resetsAt < 1e12 ? l.resetsAt * 1000 : l.resetsAt) : null;
        return (
          <div key={l.type} className={`rate-limit status-${l.status}`}>
            <div className="rate-head">
              <span>{LIMIT_LABELS[l.type] ?? l.type}</span>
              <strong>{pct == null ? (l.status === "allowed" ? t("im Rahmen") : l.status) : `${Math.round(pct)} %`}</strong>
            </div>
            {pct != null && (
              <div className="bar">
                <div style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            )}
            <div className="muted small">
              {resets && `${t("setzt zurück: {date}", { date: resets.toLocaleString(locale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }) })} · `}
              {t("Stand {date}", { date: fmtDate(l.updatedAt) })}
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
  const month = new Date().toLocaleDateString(locale(), { month: "long", year: "numeric" });
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t("Claude-Verbrauch")}</h3>
        {error && <div className="form-error">{error}</div>}
        {data && (
          <>
            <h4>{t("Abo-Auslastung")}</h4>
            <RateLimits limits={data.rateLimits} />
            <h4>{t("Token und API-Gegenwert")}</h4>
            <TotalsTable
              rows={[
                { label: month, t: data.month },
                ...data.monthPerUser.map((u) => ({ label: `  ${t("davon {name}", { name: u.user ?? "?" })}`, t: u })),
                { label: t("Gesamt"), t: data.all },
              ]}
            />
            {COST_NOTE}
          </>
        )}
        <div className="modal-actions">
          <button onClick={close}>{t("Schließen")}</button>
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
        <h3>{t("Verbrauch dieses Modells")}</h3>
        <TotalsTable rows={[{ label: t("Summe"), t: usage.totals }]} />
        <h4>{t("Aufträge")}</h4>
        {usage.jobs.length === 0 ? (
          <p className="muted">{t("Noch keine Claude-Aufträge.")}</p>
        ) : (
          <div className="usage-scroll">
            <table className="usage-table">
              <thead>
                <tr>
                  <th>{t("Zeit")}</th>
                  <th>{t("Von")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Renders")}</th>
                  <th>{t("Dauer")}</th>
                  <th>{t("Eingabe (+Cache)")}</th>
                  <th>{t("Ausgabe")}</th>
                  <th>{t("API-Gegenwert")}</th>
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
          <button onClick={close}>{t("Schließen")}</button>
        </div>
      </div>
    </div>
  );
}
