import pg from 'pg';
import { BaseDatabaseAdapter } from './baseAdapter.js';

/**
 * PostgresAdapter implements the BaseDatabaseAdapter for PostgreSQL.
 * Tracks structural insertions and updates via Postgres's system hidden row column 'xmin'.
 */
export class PostgresAdapter extends BaseDatabaseAdapter {
  constructor() {
    super();
    this.pool = null;
  }

  /**
   * Helper to parse schema and table names from dotted notation.
   * e.g., "public.Residents" -> { schema: "public", tableName: "Residents", fullName: '"public"."Residents"' }
   */
  _parseTableName(targetEntity) {
    let schema = 'public';
    let tableName = targetEntity;

    if (targetEntity.includes('.')) {
      const parts = targetEntity.split('.');
      schema = parts[0].replace(/['"]/g, '');
      tableName = parts[1].replace(/['"]/g, '');
    } else {
      tableName = tableName.replace(/['"]/g, '');
    }

    return { schema, tableName, fullName: `"${schema}"."${tableName}"` };
  }

  /**
   * Connects to the PostgreSQL database using connection configurations.
   */
  async connect(connectionConfig) {
    try {
      if (this.pool) {
        await this.disconnect();
      }

      let config;

      if (connectionConfig.connectionString) {
        console.log('[PostgresAdapter] Connecting via connection URI...');
        config = {
          connectionString: connectionConfig.connectionString,
          ssl: connectionConfig.ssl === true ? { rejectUnauthorized: false } : false,
          max: 10,
          idleTimeoutMillis: 30000
        };
      } else {
        console.log(`[PostgresAdapter] Connecting to server ${connectionConfig.host || connectionConfig.server}...`);
        config = {
          host: connectionConfig.host || connectionConfig.server,
          port: Number(connectionConfig.port) || 5432,
          database: connectionConfig.database,
          user: connectionConfig.user || connectionConfig.username,
          password: connectionConfig.password,
          ssl: connectionConfig.ssl === true ? { rejectUnauthorized: false } : false,
          max: 10,
          idleTimeoutMillis: 30000
        };
      }

      this.pool = new pg.Pool(config);
      
      // Test connectivity
      await this.pool.query('SELECT 1');
      console.log(`[PostgresAdapter] Connected successfully`);
      return true;
    } catch (error) {
      console.error('[PostgresAdapter] Database connection failed:', error);
      throw error;
    }
  }

  /**
   * Closes the connection pool.
   */
  async disconnect() {
    if (this.pool) {
      try {
        await this.pool.end();
        console.log('[PostgresAdapter] Connection pool closed.');
      } catch (error) {
        console.error('[PostgresAdapter] Error closing connection pool:', error);
      } finally {
        this.pool = null;
      }
    }
  }

  /**
   * List all user tables in the database.
   */
  async listEntities() {
    if (!this.pool) throw new Error('[PostgresAdapter] Not connected to database.');
    try {
      const result = await this.pool.query(
        `SELECT table_schema, table_name 
         FROM information_schema.tables 
         WHERE table_schema NOT IN ('pg_catalog', 'information_schema') 
         ORDER BY table_schema, table_name;`
      );
      return result.rows.map(row => 
        row.table_schema === 'public' ? row.table_name : `${row.table_schema}.${row.table_name}`
      );
    } catch (error) {
      console.error('[PostgresAdapter] Failed to list tables:', error);
      throw error;
    }
  }

  /**
   * Introspects table structures from information_schema.
   */
  async inspectSchema(targetTargetEntity) {
    if (!this.pool) throw new Error('[PostgresAdapter] Not connected to database.');

    const { schema, tableName } = this._parseTableName(targetTargetEntity);

    try {
      const result = await this.pool.query(
        `SELECT column_name, data_type, is_nullable
         FROM information_schema.columns
         WHERE table_name = $1 AND table_schema = $2
         ORDER BY ordinal_position ASC`,
        [tableName, schema]
      );

      return result.rows.map(row => ({
        column: row.column_name,
        type: row.data_type,
        nullable: row.is_nullable === 'YES'
      }));
    } catch (error) {
      console.error(`[PostgresAdapter] Failed to inspect schema for table ${targetTargetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Resolves the primary key column name of the target table dynamically.
   * Leverages Postgres system catalog tables pg_index and pg_attribute.
   */
  async getPrimaryKeyColumn(targetEntity) {
    if (!this.pool) throw new Error('[PostgresAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);

    try {
      const result = await this.pool.query(`
        SELECT a.attname AS column_name
        FROM pg_index i
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
        WHERE i.indrelid = $1::regclass AND i.indisprimary
      `, [fullName]);

      if (result.rows.length === 0) {
        throw new Error(`Primary key not found for table ${fullName}. Table must have a primary key.`);
      }

      return result.rows[0].column_name;
    } catch (error) {
      console.error(`[PostgresAdapter] Error fetching primary key column for ${targetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Retrieves structural changes since the checkpoint using xmin tracking.
   */
  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    if (!this.pool) throw new Error('[PostgresAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);

    // Resolve primary key
    const pkCol = await this.getPrimaryKeyColumn(targetEntity);

    try {
      let lastSyncXmin = checkpointValue !== null && checkpointValue !== undefined ? Number(checkpointValue) : null;

      // If checkpoint is null, discover current maximum xmin from table to set baseline
      if (lastSyncXmin === null) {
        const initCheck = await this.pool.query(`
          SELECT COALESCE(max(xmin::text::bigint), 0) AS max_val FROM ${fullName}
        `);
        lastSyncXmin = Number(initCheck.rows[0].max_val);
      }

      // Query modifications with xmin transaction visibility filter
      const query = `
        SELECT 
          xmin::text::bigint AS row_tx_id,
          *
        FROM ${fullName}
        WHERE xmin::text::bigint > $1
        ORDER BY xmin::text::bigint ASC
      `;

      const result = await this.pool.query(query, [lastSyncXmin]);

      let nextCheckpoint = lastSyncXmin;
      const deltas = result.rows.map(row => {
        const { row_tx_id, ...payload } = row;
        const txId = Number(row_tx_id);

        if (txId > nextCheckpoint) {
          nextCheckpoint = txId;
        }

        return {
          operation: 'U', // 'U' / 'I' is mapped to 'U' (upsert) for xmin transaction streams
          id: row[pkCol],
          payload
        };
      });

      return { deltas, nextCheckpointValue: nextCheckpoint };
    } catch (error) {
      console.error(`[PostgresAdapter] Failed to fetch changes for ${targetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Applies incoming mutation batches (used when Postgres is the sync destination target).
   * Executes atomic upserts using native INSERT ... ON CONFLICT (...) DO UPDATE.
   */
  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules = {}) {
    if (!this.pool) throw new Error('[PostgresAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);
    const pkCol = await this.getPrimaryKeyColumn(targetEntity);
    let affectedCount = 0;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      for (const item of transformedPayloadBatch) {
        if (item.operation === 'D') {
          // Delete operation
          await client.query(`
            DELETE FROM ${fullName} 
            WHERE "${pkCol}" = $1
          `, [item.id]);
          affectedCount++;
        } else {
          // Upsert logic (ON CONFLICT DO UPDATE)
          const columns = Object.keys(item.payload);
          const placeholders = columns.map((_, idx) => `$${idx + 2}`).join(', ');
          const setClause = columns.map(col => `"${col}" = EXCLUDED."${col}"`).join(', ');

          const query = `
            INSERT INTO ${fullName} ("${pkCol}", ${columns.map(c => `"${c}"`).join(', ')})
            VALUES ($1, ${placeholders})
            ON CONFLICT ("${pkCol}") DO UPDATE SET ${setClause}
          `;

          const params = [item.id, ...columns.map(col => item.payload[col])];
          await client.query(query, params);
          affectedCount++;
        }
      }

      await client.query('COMMIT');
      return { success: true, recordsAffected: affectedCount };
    } catch (error) {
      await client.query('ROLLBACK');
      console.error(`[PostgresAdapter] Failed to apply incoming mutations to ${targetEntity}:`, error);
      throw error;
    } finally {
      client.release();
    }
  }
}
