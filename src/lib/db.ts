import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export interface Investigation {
  id: string;
  tool: string;
  query: string;
  results: string;
  createdAt: string;
}

function databasePath(): string {
  const configured = process.env.DATABASE_PATH || process.env.DATABASE_URL;
  if (configured?.startsWith("file:")) return resolve(configured.slice(5));
  if (configured) return resolve(configured);
  return resolve(process.cwd(), "data", "osintflow.db");
}

const path = databasePath();
mkdirSync(dirname(path), { recursive: true });
const sqlite = new DatabaseSync(path);
sqlite.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS Investigation (
    id TEXT PRIMARY KEY,
    tool TEXT NOT NULL,
    query TEXT NOT NULL,
    results TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS Investigation_tool_idx ON Investigation(tool);
  CREATE INDEX IF NOT EXISTS Investigation_createdAt_idx ON Investigation(createdAt);
`);

export const db = {
  list(tool: string | null, limit = 200): Investigation[] {
    const sql = tool && tool !== "all"
      ? "SELECT * FROM Investigation WHERE tool = ? ORDER BY createdAt DESC LIMIT ?"
      : "SELECT * FROM Investigation ORDER BY createdAt DESC LIMIT ?";
    const rows = tool && tool !== "all"
      ? sqlite.prepare(sql).all(tool, limit)
      : sqlite.prepare(sql).all(limit);
    return rows as unknown as Investigation[];
  },
  create(tool: string, query: string, results: string): Investigation {
    const item = { id: randomUUID(), tool, query, results, createdAt: new Date().toISOString() };
    sqlite.prepare(
      "INSERT INTO Investigation (id, tool, query, results, createdAt) VALUES (?, ?, ?, ?, ?)",
    ).run(item.id, item.tool, item.query, item.results, item.createdAt);
    sqlite.exec(`
      DELETE FROM Investigation WHERE id IN (
        SELECT id FROM Investigation ORDER BY createdAt DESC LIMIT -1 OFFSET 1000
      )
    `);
    return item;
  },
  delete(id: string): number {
    return Number(sqlite.prepare("DELETE FROM Investigation WHERE id = ?").run(id).changes);
  },
  clear(): number {
    return Number(sqlite.prepare("DELETE FROM Investigation").run().changes);
  },
};
