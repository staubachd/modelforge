import { useEffect, useRef, useState } from "react";
import { api, type User } from "./api";
import Login from "./components/Login";
import Logo from "./components/Logo";
import Library from "./components/Library";
import ProjectView from "./components/ProjectView";
import { UsageOverviewDialog } from "./components/UsageDialogs";
import { StorageDialog } from "./components/StorageDialog";
import { FontsDialog } from "./components/FontsDialog";
import Tools from "./components/Tools";
import NameSignTool from "./components/NameSignTool";
import Name3DTool from "./components/Name3DTool";
import SortTrayTool from "./components/SortTrayTool";
import GridfinityTool from "./components/GridfinityTool";
import LithophaneTool from "./components/LithophaneTool";
import OccasionTool from "./components/OccasionTool";
import WindlichtTool from "./components/WindlichtTool";
import LightSignTool from "./components/LightSignTool";
import TextIllusionTool from "./components/TextIllusionTool";
import CardInsertTool from "./components/CardInsertTool";
import CommandPalette, { type Command } from "./components/CommandPalette";
import ImportDialog from "./components/ImportDialog";

/** Werkzeuge nach Adresse (#/werkzeuge/<schlüssel>) – Name für die Brotkrumen und die Seite selbst. */
const TOOLS: Record<string, { name: string; page: typeof NameSignTool }> = {
  namensschild: { name: "Namensschild", page: NameSignTool },
  "3d-name": { name: "3D-Name", page: Name3DTool },
  sortierschale: { name: "Sortierschale", page: SortTrayTool },
  gridfinity: { name: "Gridfinity", page: GridfinityTool },
  lithophan: { name: "Lithophan", page: LithophaneTool },
  "anlass-motive": { name: "Anlass-Motive", page: OccasionTool },
  windlicht: { name: "Windlicht", page: WindlichtTool },
  leuchtschild: { name: "Leuchtschild", page: LightSignTool },
  "text-illusion": { name: "Text-Illusion", page: TextIllusionTool },
  spieleinsatz: { name: "Spieleinsatz", page: CardInsertTool },
};

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const m = hash.match(/^#\/p\/(\d+)/);
  const tool = hash.match(/^#\/werkzeuge(?:\/([a-z0-9-]+))?/);
  return { projectId: m ? Number(m[1]) : null, tools: !!tool, tool: tool?.[1] ?? null };
}

function UsersDialog({ close }: { close: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => void api.users().then(setUsers), []);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addUser(name);
      setUsers(await api.users());
      setName("");
      setMsg("Benutzer angelegt.");
    } catch (err: any) {
      setMsg(err.message);
    }
  };
  return (
    <div className="modal-backdrop" onClick={close}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={add}>
        <h3>Benutzer</h3>
        <p>{users.map((u) => u.name).join(", ")}</p>
        <label>
          Neuer Benutzer
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        </label>
        {msg && <div className="muted">{msg}</div>}
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Schließen
          </button>
          <button className="primary" disabled={!name.trim()}>
            Anlegen
          </button>
        </div>
      </form>
    </div>
  );
}

/** Ausklappmenü für alles, was nicht zu Modellen oder Werkzeugen gehört (Verbrauch, Speicher, Schriften, Benutzer). */
function OptionsMenu({ items, active }: { items: [string, () => void][]; active: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="nav-menu" ref={ref}>
      <button
        className={active || open ? "active" : ""}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Optionen <span className="caret">▾</span>
      </button>
      {open && (
        <div className="nav-menu-list" role="menu">
          {items.map(([label, go]) => (
            <button
              key={label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                go();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Zurück zur MainForge-Startseite – nur deren Favicon. MainForge liegt auf der Web Station
 *  (Port 80) desselben NAS, egal unter welchem Namen oder welcher IP diese Seite geöffnet wurde. */
function MainForgeLink() {
  const href = `${window.location.protocol}//${window.location.hostname}/mainforge/`;
  return (
    <a className="mf-link" href={href} title="MainForge" aria-label="MainForge – zur Startseite">
      <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="3" fill="#201e1d" />
        <rect x="5" y="5" width="10" height="10" fill="#ec3013" />
        <rect x="17" y="5" width="10" height="10" fill="#f3f2f2" />
        <rect x="5" y="17" width="10" height="10" fill="#f3f2f2" />
        <rect x="17" y="17" width="10" height="10" fill="#f3f2f2" />
      </svg>
    </a>
  );
}

export default function App() {
  const [state, setState] = useState<{
    loading: boolean;
    setupNeeded: boolean;
    user: User | null;
    users: User[];
    buildVolume: [number, number, number];
  }>({
    loading: true,
    setupNeeded: false,
    user: null,
    users: [],
    buildVolume: [256, 256, 256],
  });
  const [usersOpen, setUsersOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [fontsOpen, setFontsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // „Datei importieren“: false = zu, null = Dialog ohne Datei (Auswahl im Dialog), File = schon gewählt/hineingezogen
  const [importing, setImporting] = useState<File | null | false>(false);
  const [crumb, setCrumb] = useState(""); // Titel des geöffneten Modells für den Fenstertitel
  const { projectId, tools, tool } = useHashRoute();

  const refresh = () =>
    api
      .status()
      .then((s: any) => setState({
          loading: false,
          setupNeeded: s.setupNeeded,
          user: s.user,
          users: s.users ?? [],
          buildVolume: s.buildVolume ?? [256, 256, 256],
        }),
      )
      .catch(() => setState((s) => ({ ...s, loading: false })));

  useEffect(() => {
    void refresh();
    const onLogout = () => setState((s) => ({ ...s, user: null }));
    window.addEventListener("ai3d:logout", onLogout);
    return () => window.removeEventListener("ai3d:logout", onLogout);
  }, []);

  // Strg+K / Cmd+K öffnet die Suche – auch aus Textfeldern heraus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.title = crumb ? `${crumb} – ModelForge` : "ModelForge";
  }, [crumb]);

  if (state.loading) return <div className="empty">Lade …</div>;
  if (!state.user) return <Login setup={state.setupNeeded} users={state.users} onLogin={() => void refresh()} />;

  const anyDialog = usageOpen || storageOpen || fontsOpen || usersOpen;
  const nav: [string, boolean, () => void][] = [
    ["Modelle", !anyDialog && !tools, () => (window.location.hash = "#/")],
    ["Werkzeuge", !anyDialog && tools, () => (window.location.hash = "#/werkzeuge")],
  ];
  const commands: Command[] = [
    { label: "Modelle", hint: "Bereich", run: () => (window.location.hash = "#/") },
    { label: "Werkzeuge", hint: "Bereich", run: () => (window.location.hash = "#/werkzeuge") },
    { label: "Datei importieren (STL/3MF)", hint: "Modell", run: () => setImporting(null) },
    ...Object.entries(TOOLS).map(([k, t]) => ({ label: t.name, hint: "Werkzeug", run: () => (window.location.hash = `#/werkzeuge/${k}`) })),
    { label: "Verbrauch", hint: "Optionen", run: () => setUsageOpen(true) },
    { label: "Speicher", hint: "Optionen", run: () => setStorageOpen(true) },
    { label: "Schriften", hint: "Optionen", run: () => setFontsOpen(true) },
    { label: "Benutzer", hint: "Optionen", run: () => setUsersOpen(true) },
  ];
  const options: [string, () => void][] = [
    ["Verbrauch", () => setUsageOpen(true)],
    ["Speicher", () => setStorageOpen(true)],
    ["Schriften", () => setFontsOpen(true)],
    ["Benutzer", () => setUsersOpen(true)],
  ];

  return (
    <div className="app">
      <header className="app-header">
        <a className="brand" href="#/" aria-label="ModelForge – zur Modell-Übersicht">
          <Logo />
        </a>
        <nav className="top-nav" aria-label="Hauptbereiche">
          {nav.map(([label, active, go]) => (
            <button key={label} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={go}>
              {label}
            </button>
          ))}
          <OptionsMenu items={options} active={anyDialog} />
        </nav>
        <button className="search-btn" onClick={() => setPaletteOpen(true)} title="Modell öffnen oder Befehl ausführen (Strg+K)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="search-label">Modell öffnen oder Befehl ausführen</span>
          <kbd>Strg K</kbd>
        </button>
        <span className="spacer" />
        <div className="printer-chip" title="Drucker und Bauraum">
          <span className="printer-dot" aria-hidden="true" />
          Bambu Lab X2D <span>{state.buildVolume.join(" × ")} mm</span>
        </div>
        <div className="user-box">
          <span>{state.user.name}</span>
          <button
            className="link-btn"
            onClick={async () => {
              await api.logout();
              void refresh(); // lädt auch die aktuelle Benutzerliste für die Anmeldeseite
            }}
          >
            Abmelden
          </button>
        </div>
        <MainForgeLink />
      </header>
      {paletteOpen && <CommandPalette close={() => setPaletteOpen(false)} open={(id) => (window.location.hash = `#/p/${id}`)} commands={commands} />}
      {usersOpen && <UsersDialog close={() => setUsersOpen(false)} />}
      {usageOpen && <UsageOverviewDialog close={() => setUsageOpen(false)} />}
      {fontsOpen && <FontsDialog close={() => setFontsOpen(false)} />}
      {importing !== false && (
        <ImportDialog
          initialFile={importing}
          buildVolume={state.buildVolume}
          close={() => setImporting(false)}
          open={(id) => {
            setImporting(false);
            window.location.hash = `#/p/${id}`;
          }}
        />
      )}
      {storageOpen && <StorageDialog close={() => setStorageOpen(false)} open={(id) => (window.location.hash = `#/p/${id}`)} />}
      <main>
        {projectId ? (
          <ProjectView
            key={projectId}
            id={projectId}
            buildVolume={state.buildVolume}
            back={() => (window.location.hash = "#/")}
            onTitle={setCrumb}
          />
        ) : tool && TOOLS[tool] ? (
          (() => {
            const Page = TOOLS[tool].page;
            return <Page key={tool} buildVolume={state.buildVolume} open={(id) => (window.location.hash = `#/p/${id}`)} />;
          })()
        ) : tools ? (
          <Tools />
        ) : (
          <Library open={(id) => (window.location.hash = `#/p/${id}`)} onImport={(f) => setImporting(f ?? null)} />
        )}
      </main>
    </div>
  );
}
