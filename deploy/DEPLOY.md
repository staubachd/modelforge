# Installation auf der Synology DS223

Ziel: Die App läuft dauerhaft auf dem NAS und ist von PC und Mac unter
`http://<NAS-IP>:8780` erreichbar. Gerendert wird im Browser des jeweiligen
Rechners; das NAS speichert nur und spricht mit Claude.

## 0. Vorab am PC

1. **Claude-Token erzeugen** (einmalig, läuft über dein Abo):
   ```
   claude setup-token
   ```
   Im Browser bestätigen und den ausgegebenen Token (`sk-ant-oat01-…`) sicher notieren.
   Er ist ein Jahr gültig.
2. **Bauen:**
   ```
   npm install
   npm run build
   ```

## 1. Pakete im Paket-Zentrum

- **Node.js v22** (wenn nicht angeboten: v20 – mindestens 20.12)
- **MariaDB 10** (läuft schon für bambuforge/familien-wiki).
  In den MariaDB-Einstellungen muss **„TCP/IP-Verbindung aktivieren“** angehakt sein.

## 2. Datenbank

`deploy/schema_and_user.sql` öffnen, `BITTE_AENDERN` durch ein Passwort ersetzen
und als root ausführen (phpMyAdmin → SQL, oder per SSH `mysql -u root -p < …`).

## 3. Freigegebener Ordner für die Modelle

Systemsteuerung → Gemeinsamer Ordner → Erstellen: **`3d-modelle`**
(→ `/volume1/3d-modelle`). Leserechte für eure Benutzer vergeben.

Am PC als Netzlaufwerk verbinden (`\\<NAS>\3d-modelle`), am Mac im Finder mit
⌘K → `smb://<NAS>/3d-modelle`. Dort liegt pro Projekt ein Ordner mit allen
Versionen (`v001.scad`, `v001.stl`, `v001.png`, exportierte `.3mf`). Bambu Studio
kann die Dateien direkt öffnen.

## 4. App kopieren

Auf dem NAS den Ordner `/volume1/apps/modelforge` anlegen (File Station) und genau
diese Dateien/Ordner aus `F:\Claude\modelforge` hineinkopieren – Struktur beibehalten:

| Vom PC | Auf dem NAS | Wozu |
|---|---|---|
| `dist\` (ganzer Ordner, entsteht durch `npm run build`) | `/volume1/apps/modelforge/dist/` | das eigentliche Programm (Server + Oberfläche) |
| `deploy\start.sh` | `/volume1/apps/modelforge/deploy/start.sh` | Starter für den Aufgabenplaner |
| `package.json` | `/volume1/apps/modelforge/package.json` | Liste der Abhängigkeiten |
| `package-lock.json` | `/volume1/apps/modelforge/package-lock.json` | exakte Versionen für `npm ci` |
| – (neu anlegen) | `/volume1/apps/modelforge/.env` | Einstellungen fürs NAS, Inhalt siehe unten |

Ergebnis auf dem NAS:

```
/volume1/apps/modelforge/
├── dist/
│   ├── server/   (index.js, agent.js, …)
│   └── web/      (index.html, assets/)
├── deploy/
│   └── start.sh
├── package.json
├── package-lock.json
└── .env
```

**Nicht kopieren:** `node_modules\` (wird in Schritt 5 auf dem NAS passend für ARM installiert),
`server\`, `web\`, `tsconfig*.json`, `vite.config.ts` (nur zum Bauen am PC nötig), `data\` und
die `.env` vom PC (enthält PC-Einstellungen wie SQLite und den lokalen Datenordner).
`deploy/schema_and_user.sql` brauchst du nur für Schritt 2 – dafür genügt es, den Inhalt in
phpMyAdmin einzufügen.

`.env` auf dem NAS (z. B. am PC als Textdatei erstellen, dann hochladen; Dateiname exakt `.env`):

```
PORT=8780
HOST=0.0.0.0
DB_TYPE=mariadb
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=ai3d
DB_PASSWORD=<Passwort aus Schritt 2>
DB_NAME=ai_to_3dprint
DATA_DIR=/volume1/3d-modelle
CLAUDE_CODE_OAUTH_TOKEN=<Token aus Schritt 0>
BUILD_VOLUME=256x256x256
```

Optional: `CLAUDE_MODEL` (leer = `claude-opus-5-6`) und `CLAUDE_EFFORT` (`low` bis `max`, leer = `high`). Eine höhere
Stufe arbeitet gründlicher, dauert aber länger und verbraucht mehr vom Abo-Kontingent.

## 5. Abhängigkeiten auf dem NAS installieren (SSH)

Systemsteuerung → Terminal & SNMP → SSH aktivieren, dann:

```sh
ssh <admin>@<NAS-IP>
sudo -i
cd /volume1/apps/modelforge
export PATH=/var/packages/Node.js_v22/target/usr/local/bin:$PATH   # bzw. Node.js_v20
npm ci --omit=dev
```

Dabei wird automatisch die Linux-ARM64-Version der Claude-CLI installiert.

**Machbarkeitstest** (einmalig, prüft Claude-Anmeldung und CLI auf dem ARM-Prozessor):

```sh
cd /volume1/apps/modelforge
sed -i 's/\r$//' .env                                  # evtl. Windows-Zeilenenden entfernen
export $(grep '^CLAUDE_CODE_OAUTH_TOKEN=' .env)        # Token aus .env für den Test setzen
HOME=/volume1/apps/modelforge/home node -e '
import("@anthropic-ai/claude-agent-sdk").then(async ({ query }) => {
  for await (const m of query({ prompt: "Antworte nur mit OK", options: { tools: [], settingSources: [], maxTurns: 1 } }))
    if (m.type === "result") console.log(m.result);
})'
```

Erwartet: `OK`.
- *Not logged in · Please run /login*: Der Token wurde nicht gefunden. Prüfen mit
  `grep -c '^CLAUDE_CODE_OAUTH_TOKEN=sk-ant-' .env` (muss `1` ergeben; keine Leerzeichen um `=`,
  keine Anführungszeichen).
- *Failed to authenticate*: Der Token ist falsch oder abgelaufen → am PC neu mit `claude setup-token` erzeugen.

(Die App selbst liest die `.env` beim Start automatisch – das `export` ist nur für diesen Test nötig.)

## 6. Starten und Autostart

```sh
sh /volume1/apps/modelforge/deploy/start.sh
tail -f /volume1/apps/modelforge/app.log
```

Dann im **Aufgabenplaner** zwei Aufgaben anlegen (Benutzer *root*), beide mit
`sh /volume1/apps/modelforge/deploy/start.sh`:
1. Ausgelöste Aufgabe → Ereignis **Hochfahren**
2. Geplante Aufgabe → **alle 5 Minuten** (Watchdog, startet nur, wenn nicht läuft)

Ist die Synology-Firewall aktiv, TCP **8780** freigeben.

## 7. Erster Aufruf

`http://<NAS-IP>:8780` öffnen → der erste Benutzer wird direkt im Browser angelegt.
Weitere Benutzer oben rechts unter „Benutzer“.

## Update

Am PC `npm run build`, dann `dist/` (und bei geänderten Abhängigkeiten
`package.json`/`package-lock.json` + erneut `npm ci --omit=dev`) aufs NAS kopieren und
als root neu starten:

```sh
sudo -i
sh /volume1/apps/modelforge/deploy/start.sh restart
```

Erwartet: `ModelForge läuft (PID …)`. Bricht der Start ab, zeigt das Skript das Ende von
`app.log`. Ist `deploy/start.sh` selbst geändert, auch diese Datei mitkopieren.

## Umzug vom alten Ordner `ai-to-3dprint`

Einmalig, falls die App noch unter `/volume1/apps/ai-to-3dprint` liegt. Die Claude-CLI legt
ihre Sitzungen nach dem Arbeitsordner ab – deshalb den Sitzungsordner mit umbenennen, sonst
beginnt Claude bei jedem Projekt ohne den bisherigen Gesprächsverlauf.

```sh
sudo -i
kill $(cat /volume1/apps/ai-to-3dprint/app.pid)
mv /volume1/apps/ai-to-3dprint /volume1/apps/modelforge
cd /volume1/apps/modelforge/home/.claude/projects
mv -- -volume1-apps-ai-to-3dprint-agent-workspace -volume1-apps-modelforge-agent-workspace
```

Dann das neue `deploy/start.sh` nach `/volume1/apps/modelforge/deploy/` kopieren,
`sh /volume1/apps/modelforge/deploy/start.sh` ausführen und im Aufgabenplaner **beide**
Aufgaben (Hochfahren + Watchdog) auf den neuen Pfad umstellen. Datenbankname
(`ai_to_3dprint`) und `.env` bleiben unverändert.

## Hinweise

- **Optional: Reverse Proxy** (z. B. `https://3d.<nas>`): Systemsteuerung → Anmeldeportal →
  Erweitert → Reverse Proxy, Ziel `localhost:8780`. Falls beim Speichern großer Modelle
  „413 Request Entity Too Large“ erscheint, direkt über Port 8780 arbeiten.
- **Nicht ins Internet freigeben.** Die App ist für das Heimnetz gedacht.
- **Backup:** MariaDB-Sicherung + Ordner `/volume1/3d-modelle` (Hyper Backup) decken alles ab.
  Die Claude-Gesprächsverläufe liegen unter `/volume1/apps/modelforge/home/.claude` –
  geht der verloren, startet Claude beim nächsten Auftrag einfach mit dem aktuellen Code neu.
- **Speicher:** Die App braucht im Leerlauf ca. 100 MB; während Claude arbeitet, läuft
  zusätzlich die Claude-CLI.
