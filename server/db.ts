import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

type Param = string | number | null;

export interface Db {
  dialect: "sqlite" | "mariadb";
  all<T = any>(sql: string, params?: Param[]): Promise<T[]>;
  get<T = any>(sql: string, params?: Param[]): Promise<T | undefined>;
  run(sql: string, params?: Param[]): Promise<{ insertId: number; changes: number }>;
}

// Zeitstempel werden überall als BIGINT (ms seit 1970) gespeichert – identisch in beiden Dialekten.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id {ID},
    name VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    created_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at BIGINT NOT NULL
  ){ENGINE}`,
  // Persönliche Einstellungen (Sprache), siehe settings.ts.
  `CREATE TABLE IF NOT EXISTS user_settings (
    user_id INT NOT NULL,
    name VARCHAR(50) NOT NULL,
    value VARCHAR(255) NOT NULL,
    PRIMARY KEY (user_id, name)
  ){ENGINE}`,
  `CREATE TABLE IF NOT EXISTS projects (
    id {ID},
    title VARCHAR(200) NOT NULL,
    briefing {BIGTEXT},
    status VARCHAR(20) NOT NULL DEFAULT 'entwurf',
    tags VARCHAR(500) NOT NULL DEFAULT '',
    folder VARCHAR(250) NOT NULL DEFAULT '',
    sdk_session_id VARCHAR(64),
    created_by INT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE TABLE IF NOT EXISTS versions (
    id {ID},
    project_id INT NOT NULL,
    nr INT NOT NULL,
    scad_code {BIGTEXT} NOT NULL,
    stats_json {BIGTEXT},
    parts_json {BIGTEXT},
    source VARCHAR(20) NOT NULL,
    note {BIGTEXT},
    created_by INT,
    created_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE TABLE IF NOT EXISTS messages (
    id {ID},
    project_id INT NOT NULL,
    role VARCHAR(20) NOT NULL,
    content {BIGTEXT} NOT NULL,
    user_id INT,
    version_id INT,
    created_at BIGINT NOT NULL
  ){ENGINE}`,
  // Ein Eintrag pro Claude-Auftrag: Token und geschätzte Kosten (API-Gegenwert).
  `CREATE TABLE IF NOT EXISTS jobs (
    id {ID},
    project_id INT NOT NULL,
    user_id INT,
    session_id VARCHAR(64),
    model VARCHAR(100),
    status VARCHAR(20) NOT NULL,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    cache_read_tokens BIGINT NOT NULL DEFAULT 0,
    cache_write_tokens BIGINT NOT NULL DEFAULT 0,
    cost_usd DOUBLE,
    cum_cost_usd DOUBLE,
    turns INT,
    renders INT NOT NULL DEFAULT 0,
    started_at BIGINT NOT NULL,
    finished_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs (project_id)`,
  // Hochgeladene Referenzdateien (als normalisierte STL gespeichert, in OpenSCAD per import() nutzbar).
  `CREATE TABLE IF NOT EXISTS refs (
    id {ID},
    project_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    origin VARCHAR(10) NOT NULL,
    stats_json {BIGTEXT},
    created_by INT,
    created_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE INDEX IF NOT EXISTS idx_refs_project ON refs (project_id)`,
  // Eigene Schriften (TTF/OTF) für text() – global für alle Modelle. Datei unter DATA_DIR/schriften/.
  `CREATE TABLE IF NOT EXISTS fonts (
    id {ID},
    family VARCHAR(200) NOT NULL,
    style VARCHAR(100) NOT NULL,
    file_name VARCHAR(200) NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    size_bytes INT NOT NULL,
    created_by INT,
    created_at BIGINT NOT NULL
  ){ENGINE}`,
  `CREATE INDEX IF NOT EXISTS idx_versions_project ON versions (project_id)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_project ON messages (project_id)`,
];

function dialectSql(sql: string, dialect: Db["dialect"]): string {
  const sqlite = dialect === "sqlite";
  return sql
    .replace("{ID}", sqlite ? "INTEGER PRIMARY KEY AUTOINCREMENT" : "INT AUTO_INCREMENT PRIMARY KEY")
    .replaceAll("{BIGTEXT}", sqlite ? "TEXT" : "MEDIUMTEXT")
    .replace("{ENGINE}", sqlite ? "" : " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

async function openSqlite(): Promise<Db> {
  const { DatabaseSync } = await import("node:sqlite");
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(config.dataDir, "ai-to-3dprint.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  return {
    dialect: "sqlite",
    async all(sql, params = []) {
      return db.prepare(sql).all(...params) as any[];
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...params) as any;
    },
    async run(sql, params = []) {
      const r = db.prepare(sql).run(...params);
      return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
  };
}

async function openMariaDb(): Promise<Db> {
  const mysql = await import("mysql2/promise");
  const pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    charset: "utf8mb4",
    connectionLimit: 5,
    // Ungenutzte Verbindungen nach 60 s schließen, statt sie ewig zu halten: MariaDB
    // (wait_timeout) trennt sie sonst irgendwann, und die nächste Anfrage scheitert mit ECONNRESET.
    // mysql2 räumt nur auf, wenn maxIdle < connectionLimit; 0 würde jede freie Verbindung sofort schließen.
    maxIdle: 4,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
  });

  /** Verbindung tot → der Pool verwirft sie; ein zweiter Versuch bekommt eine frische. */
  const lost = (e: any) =>
    ["ECONNRESET", "EPIPE", "PROTOCOL_CONNECTION_LOST", "ETIMEDOUT"].includes(e?.code) || /closed state/i.test(String(e?.message));
  // Lesen ist immer wiederholbar; Schreiben nur, wenn die Anfrage nachweislich nicht beim Server ankam.
  const notSent = (e: any) => e?.syscall === "write" || e?.code === "EPIPE" || /closed state/i.test(String(e?.message));
  const query = async (sql: string, params: unknown[], write = false) => {
    try {
      return await pool.query(sql, params);
    } catch (e) {
      if (!lost(e) || (write && !notSent(e))) throw e;
      return await pool.query(sql, params);
    }
  };

  return {
    dialect: "mariadb",
    async all(sql, params = []) {
      const [rows] = await query(sql, params);
      return rows as any[];
    },
    async get(sql, params = []) {
      const [rows] = await query(sql, params);
      return (rows as any[])[0];
    },
    async run(sql, params = []) {
      const [r] = (await query(sql, params, true)) as any;
      return { insertId: Number(r.insertId), changes: Number(r.affectedRows) };
    },
  };
}

export let db: Db;

export async function initDb(): Promise<void> {
  db = config.db.type === "sqlite" ? await openSqlite() : await openMariaDb();
  for (const stmt of SCHEMA) {
    try {
      await db.run(dialectSql(stmt, db.dialect));
    } catch (e: any) {
      // Ältere MariaDB-Versionen kennen kein CREATE INDEX IF NOT EXISTS → doppelten Index ignorieren.
      if (!/Duplicate key name/i.test(String(e?.message))) throw e;
    }
  }
}
