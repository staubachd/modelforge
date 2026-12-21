import { useState } from "react";
import { api, type User } from "../api";
import Logo from "./Logo";
import { t } from "../i18n";

// Anmeldung ohne Passwort: vorhandenen Benutzer anklicken bzw. bei der Ersteinrichtung einen Namen eingeben.
export default function Login({ setup, users, onLogin }: { setup: boolean; users: User[]; onLogin: (u: User) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async (n: string) => {
    setBusy(true);
    setError("");
    try {
      onLogin(setup ? await api.setup(n) : await api.login(n));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form
        className="login-card"
        onSubmit={(e) => {
          e.preventDefault();
          void go(name);
        }}
      >
        <h1>
          <Logo size={36} />
        </h1>
        <p className="muted">{setup ? t("Ersteinrichtung: Lege den ersten Benutzer an.") : t("Wer bist du?")}</p>
        {setup ? (
          <>
            <label>
              {t("Name")}
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="username" />
            </label>
            {error && <div className="form-error">{error}</div>}
            <button className="primary" disabled={busy || !name.trim()}>
              {t("Benutzer anlegen")}
            </button>
          </>
        ) : (
          <>
            {users.map((u) => (
              <button key={u.id} type="button" className="primary" disabled={busy} onClick={() => void go(u.name)}>
                {u.name}
              </button>
            ))}
            {error && <div className="form-error">{error}</div>}
          </>
        )}
      </form>
    </div>
  );
}
