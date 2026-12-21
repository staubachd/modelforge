#!/bin/sh
# ModelForge – Starter für Synology DSM.
# Idempotent: kann beim Hochfahren UND alle 5 Minuten als Watchdog laufen –
# startet die App nur, wenn sie nicht schon läuft.
#
# DSM: Systemsteuerung → Aufgabenplaner
#   1) Ausgelöste Aufgabe → Benutzerdefiniertes Skript → Ereignis: Hochfahren, Benutzer: root
#   2) Geplante Aufgabe   → alle 5 Minuten wiederholen,                      Benutzer: root
#   Beide führen aus:  sh /volume1/apps/modelforge/deploy/start.sh
#
# Neustart nach einem Update (als root, also nach "sudo -i"):
#   sh /volume1/apps/modelforge/deploy/start.sh restart

APP_DIR=/volume1/apps/modelforge
PIDFILE="$APP_DIR/app.pid"
SERVER="$APP_DIR/dist/server/index.js"

# Ohne root lässt sich der (als root laufende) Server nicht beenden – der neue Prozess
# scheitert dann am belegten Port und der alte läuft unbemerkt mit dem alten Stand weiter.
if [ "$(id -u)" != "0" ]; then
    echo "Bitte als root ausführen (vorher: sudo -i)."
    exit 1
fi

# Node.js aus dem Paket-Zentrum finden (v22 bevorzugt, v20 geht auch).
NODE=""
for c in /var/packages/Node.js_v22/target/usr/local/bin/node \
         /var/packages/Node.js_v20/target/usr/local/bin/node \
         /usr/local/bin/node /usr/bin/node; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
done
if [ -z "$NODE" ]; then
    echo "$(date '+%Y-%m-%d %H:%M:%S') Node.js nicht gefunden – im Paket-Zentrum installieren" >> "$APP_DIR/app.log"
    exit 1
fi

# PIDs aller laufenden Instanzen – auch solcher, die nicht (mehr) im pidfile stehen.
pids() {
    ps aux | awk -v s="$SERVER" 'index($0, s) && !/awk/ { print $2 }'
}

if [ "$1" = "restart" ]; then
    OLD=$(pids)
    if [ -n "$OLD" ]; then
        kill $OLD 2>/dev/null
        i=0
        while [ -n "$(pids)" ] && [ $i -lt 15 ]; do
            sleep 1
            i=$((i + 1))
        done
        OLD=$(pids)
        if [ -n "$OLD" ]; then
            kill -9 $OLD 2>/dev/null
            sleep 1
        fi
    fi
    if [ -n "$(pids)" ]; then
        echo "Der laufende Server (PID $(pids | tr '\n' ' ')) ließ sich nicht beenden."
        exit 1
    fi
elif [ -n "$(pids)" ]; then
    exit 0 # läuft schon
fi

cd "$APP_DIR" || exit 1
# Die Claude-CLI legt ihre Sitzungen unter $HOME/.claude ab – fester Ort, damit
# Gespräche nach einem Neustart fortgesetzt werden können.
export HOME="$APP_DIR/home"
mkdir -p "$HOME"
echo "$(date '+%Y-%m-%d %H:%M:%S') starte ModelForge ($NODE)" >> "$APP_DIR/app.log"
nohup "$NODE" "$SERVER" >> "$APP_DIR/app.log" 2>&1 &
NEW=$!
echo $NEW > "$PIDFILE"

# Kurz prüfen, ob der Server wirklich hochkommt (z. B. Port belegt, Datenbank nicht erreichbar).
sleep 5
if kill -0 "$NEW" 2>/dev/null; then
    echo "ModelForge läuft (PID $NEW)."
else
    echo "ModelForge ist beim Start abgebrochen. Ende von app.log:"
    tail -15 "$APP_DIR/app.log"
    exit 1
fi
