import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';

let db = null;

/**
 * Initializes the local SQLite database state engine.
 * Fetches Electron's userData folder to isolate the state.db.
 */
export function initDatabase() {
  const userDataPath = app.getPath('userData');

  // Ensure user data directory exists (Electron creates this by default)
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
  }

  const dbPath = path.join(userDataPath, 'state.db');
  console.log(`[Database] Initializing state store at: ${dbPath}`);

  // Open database connection
  db = new Database(dbPath);

  // Apply performance optimizations (WAL & normal sync modes)
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');

  // Enforce foreign key constraints
  db.pragma('foreign_keys = ON');

  // Execute schema definitions transactionally
  db.transaction(() => {
    // 1. db_connectors: stores external source/target database connection configurations
    db.prepare(`
      CREATE TABLE IF NOT EXISTS db_connectors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        db_type TEXT NOT NULL,
        encrypted_config_json TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 2. sync_pipelines: defines the sync logic between connectors
    db.prepare(`
      CREATE TABLE IF NOT EXISTS sync_pipelines (
        pipeline_id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        sync_direction TEXT NOT NULL CHECK(sync_direction IN ('local-to-cloud', 'cloud-to-local', 'two-way')),
        source_connector_id TEXT NOT NULL,
        target_connector_id TEXT NOT NULL,
        local_entity TEXT NOT NULL,
        cloud_entity TEXT NOT NULL,
        mapping_rules_json TEXT DEFAULT '[]',
        conflict_policy TEXT DEFAULT 'last-write-wins' CHECK(conflict_policy IN ('last-write-wins', 'source-authoritative', 'cloud-authoritative')),
        sync_interval_ms INTEGER DEFAULT 30000,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(source_connector_id) REFERENCES db_connectors(id) ON DELETE RESTRICT,
        FOREIGN KEY(target_connector_id) REFERENCES db_connectors(id) ON DELETE RESTRICT
      )
    `).run();

    // 3. pipeline_checkpoints: tracks the precise synchronization watermark stateless-to-source
    db.prepare(`
      CREATE TABLE IF NOT EXISTS pipeline_checkpoints (
        pipeline_id TEXT PRIMARY KEY,
        last_run_timestamp TEXT,
        checkpoint_value TEXT NOT NULL,
        resume_token_bin BLOB,
        FOREIGN KEY(pipeline_id) REFERENCES sync_pipelines(pipeline_id) ON DELETE CASCADE
      )
    `).run();

    db.prepare(`
      CREATE TABLE IF NOT EXISTS sync_telemetry_logs (
        log_id INTEGER PRIMARY KEY AUTOINCREMENT,
        pipeline_id TEXT,
        direction TEXT CHECK(direction IN ('local-to-cloud', 'cloud-to-local')),
        records_processed INTEGER DEFAULT 0,
        execution_duration_ms INTEGER DEFAULT 0,
        status TEXT CHECK(status IN ('SUCCESS', 'WARNING', 'ERROR')),
        error_message TEXT,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_cleared INTEGER DEFAULT 0,
        FOREIGN KEY(pipeline_id) REFERENCES sync_pipelines(pipeline_id) ON DELETE SET NULL
      )
    `).run();

    // Auto-migration for existing databases
    try {
      db.prepare(`ALTER TABLE sync_telemetry_logs ADD COLUMN is_cleared INTEGER DEFAULT 0`).run();
    } catch (e) {
      // Column already exists, safe to ignore
    }
  })();

  console.log('[Database] Database tables initialized successfully.');
  return db;
}

/**
 * Gets the active database instance.
 */
export function getDatabase() {
  if (!db) {
    throw new Error('Database has not been initialized. Call initDatabase() first.');
  }
  return db;
}
