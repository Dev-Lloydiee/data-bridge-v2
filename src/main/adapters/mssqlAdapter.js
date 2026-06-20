import sql from 'mssql';
import { BaseDatabaseAdapter } from './baseAdapter.js';

/**
 * MSSQLAdapter implements the BaseDatabaseAdapter for Microsoft SQL Server.
 * Leverages native SQL Server Change Tracking (CT) for stateless-to-source delta tracking.
 */
export class MSSQLAdapter extends BaseDatabaseAdapter {
  constructor() {
    super();
    this.pool = null;
  }

  /**
   * Helper to parse schema and table names from dotted notation.
   * e.g., "dbo.Residents" -> { schema: "dbo", tableName: "Residents" }
   */
  _parseTableName(targetEntity) {
    let schema = 'dbo';
    let tableName = targetEntity;

    if (targetEntity.includes('.')) {
      const parts = targetEntity.split('.');
      schema = parts[0].replace(/[\[\]]/g, '');
      tableName = parts[1].replace(/[\[\]]/g, '');
    } else {
      tableName = tableName.replace(/[\[\]]/g, '');
    }

    return { schema, tableName, fullName: `[${schema}].[${tableName}]` };
  }

  /**
   * Connects to the SQL Server database using connection configurations.
   */
  async connect(connectionConfig) {
    try {
      if (this.pool) {
        await this.disconnect();
      }
      
      console.log(`[MSSQLAdapter] Connecting to server ${connectionConfig.server || connectionConfig.host}...`);
      
      // Support standard config parameters
      const config = {
        server: connectionConfig.server || connectionConfig.host,
        port: Number(connectionConfig.port) || 1433,
        database: connectionConfig.database,
        user: connectionConfig.user || connectionConfig.username,
        password: connectionConfig.password,
        options: {
          encrypt: connectionConfig.encrypt !== false, // Default to encrypt on
          trustServerCertificate: connectionConfig.trustServerCertificate === true,
          enableArithAbort: true,
          ...(connectionConfig.options || {})
        },
        pool: {
          max: 10,
          min: 0,
          idleTimeoutMillis: 30000
        }
      };

      this.pool = new sql.ConnectionPool(config);
      await this.pool.connect();
      console.log(`[MSSQLAdapter] Connected to database: ${config.database}`);
      return true;
    } catch (error) {
      console.error('[MSSQLAdapter] Database connection failed:', error);
      throw error;
    }
  }

  /**
   * Closes the connection pool.
   */
  async disconnect() {
    if (this.pool) {
      try {
        await this.pool.close();
        console.log('[MSSQLAdapter] Connection pool closed.');
      } catch (error) {
        console.error('[MSSQLAdapter] Error closing connection pool:', error);
      } finally {
        this.pool = null;
      }
    }
  }

  /**
   * List all user tables in the database.
   */
  async listEntities() {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');
    try {
      const result = await this.pool.request().query(
        `SELECT TABLE_SCHEMA, TABLE_NAME 
         FROM INFORMATION_SCHEMA.TABLES 
         WHERE TABLE_TYPE = 'BASE TABLE' 
         ORDER BY TABLE_SCHEMA, TABLE_NAME;`
      );
      return result.recordset.map(row => 
        row.TABLE_SCHEMA === 'dbo' ? row.TABLE_NAME : `${row.TABLE_SCHEMA}.${row.TABLE_NAME}`
      );
    } catch (error) {
      console.error('[MSSQLAdapter] Failed to list tables:', error);
      throw error;
    }
  }

  /**
   * Introspects table structures from INFORMATION_SCHEMA.
   */
  async inspectSchema(targetTargetEntity) {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');

    const { schema, tableName } = this._parseTableName(targetTargetEntity);

    try {
      const result = await this.pool.request()
        .input('schema', sql.VarChar, schema)
        .input('tableName', sql.VarChar, tableName)
        .query(`
          SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
          FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_NAME = @tableName AND TABLE_SCHEMA = @schema
          ORDER BY ORDINAL_POSITION ASC
        `);

      return result.recordset.map(row => ({
        column: row.COLUMN_NAME,
        type: row.DATA_TYPE,
        nullable: row.IS_NULLABLE === 'YES'
      }));
    } catch (error) {
      console.error(`[MSSQLAdapter] Failed to inspect schema for table ${targetTargetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Checks database and table permissions to automatically enable Change Tracking.
   */
  async ensureChangeTrackingEnabled(targetEntity) {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');

    const { schema, tableName, fullName } = this._parseTableName(targetEntity);

    try {
      // 1. Ensure database level Change Tracking is enabled
      const dbCheck = await this.pool.request().query(`
        SELECT 1 FROM sys.change_tracking_databases WHERE database_id = DB_ID()
      `);

      if (dbCheck.recordset.length === 0) {
        console.log('[MSSQLAdapter] Database-level Change Tracking not enabled. Attempting enablement...');
        await this.pool.request().query(`
          ALTER DATABASE CURRENT SET CHANGE_TRACKING = ON (CHANGE_RETENTION = 7 DAYS, AUTO_CLEANUP = ON)
        `);
        console.log('[MSSQLAdapter] Database-level Change Tracking enabled successfully.');
      }

      // 2. Ensure table-level Change Tracking is enabled
      const tableCheck = await this.pool.request()
        .input('fullName', sql.VarChar, fullName)
        .query(`
          SELECT 1 FROM sys.change_tracking_tables WHERE object_id = OBJECT_ID(@fullName)
        `);

      if (tableCheck.recordset.length === 0) {
        console.log(`[MSSQLAdapter] Table-level Change Tracking not enabled for ${fullName}. Attempting enablement...`);
        await this.pool.request().query(`
          ALTER TABLE ${fullName} ENABLE CHANGE_TRACKING WITH (TRACK_COLUMNS_UPDATED = OFF)
        `);
        console.log(`[MSSQLAdapter] Table-level Change Tracking enabled on ${fullName}.`);
      }
    } catch (error) {
      console.warn(`[MSSQLAdapter] Auto-enablement of Change Tracking failed or bypassed (Insufficient permissions). Verify status manually on server:`, error.message);
    }
  }

  /**
   * Resolves the primary key column name of the target table dynamically.
   */
  async getPrimaryKeyColumn(targetEntity) {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);

    try {
      const result = await this.pool.request()
        .input('fullName', sql.VarChar, fullName)
        .query(`
          SELECT col.name AS COLUMN_NAME
          FROM sys.indexes idx
          INNER JOIN sys.index_columns idxCol ON idx.object_id = idxCol.object_id AND idx.index_id = idxCol.index_id
          INNER JOIN sys.columns col ON idxCol.object_id = col.object_id AND idxCol.column_id = col.column_id
          WHERE idx.is_primary_key = 1 AND idx.object_id = OBJECT_ID(@fullName)
        `);

      if (result.recordset.length === 0) {
        throw new Error(`Primary key not found for table ${fullName}. Table must have a primary key for Change Tracking.`);
      }

      return result.recordset[0].COLUMN_NAME;
    } catch (error) {
      console.error(`[MSSQLAdapter] Error fetching primary key column for ${targetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Retrieves change tracking deltas since the checkpoint value.
   */
  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);

    // Ensure CT is active
    await this.ensureChangeTrackingEnabled(targetEntity);

    // Resolve primary key
    const pkCol = await this.getPrimaryKeyColumn(targetEntity);

    try {
      // 1. Resolve minimum valid version
      const minVersionCheck = await this.pool.request()
        .input('fullName', sql.VarChar, fullName)
        .query(`
          SELECT CHANGE_TRACKING_MIN_VALID_VERSION(OBJECT_ID(@fullName)) AS min_version
        `);
      const minVersion = minVersionCheck.recordset[0].min_version || 0;

      let lastSyncVersion = checkpointValue !== null && checkpointValue !== undefined ? Number(checkpointValue) : 0;
      if (lastSyncVersion < minVersion) {
        console.warn(`[MSSQLAdapter] Checkpoint ${lastSyncVersion} is below minimum valid version ${minVersion}. Resetting to min_version.`);
        lastSyncVersion = minVersion;
      }

      // 2. Fetch current version to use as fallback if no deltas are returned
      const currentVersionCheck = await this.pool.request().query(`
        SELECT CHANGE_TRACKING_CURRENT_VERSION() AS current_version
      `);
      const currentVersion = currentVersionCheck.recordset[0].current_version || lastSyncVersion;

      // 3. Fetch deltas using CHANGETABLE
      const query = `
        SELECT 
          ct.SYS_CHANGE_VERSION,
          ct.SYS_CHANGE_OPERATION,
          ct.[${pkCol}] AS PrimaryKeyId,
          t.*
        FROM CHANGETABLE(CHANGES ${fullName}, @last_sync_version) AS ct
        LEFT JOIN ${fullName} AS t ON t.[${pkCol}] = ct.[${pkCol}]
        ORDER BY ct.SYS_CHANGE_VERSION ASC
      `;

      const result = await this.pool.request()
        .input('last_sync_version', sql.BigInt, lastSyncVersion)
        .query(query);

      let nextCheckpoint = lastSyncVersion;
      const deltas = result.recordset.map(row => {
        const { SYS_CHANGE_VERSION, SYS_CHANGE_OPERATION, PrimaryKeyId, ...payload } = row;
        
        // Track maximum version observed
        if (SYS_CHANGE_VERSION > nextCheckpoint) {
          nextCheckpoint = SYS_CHANGE_VERSION;
        }

        return {
          operation: SYS_CHANGE_OPERATION, // 'I' (Insert), 'U' (Update), 'D' (Delete)
          id: PrimaryKeyId,
          payload: SYS_CHANGE_OPERATION === 'D' ? null : payload
        };
      });

      // If no deltas are returned, sync checkpoint version to database current version
      if (deltas.length === 0) {
        nextCheckpoint = currentVersion;
      }

      return { deltas, nextCheckpointValue: nextCheckpoint };
    } catch (error) {
      console.error(`[MSSQLAdapter] Failed to fetch changes for ${targetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Applies incoming mutation batches (used when SQL Server is the sync destination target).
   */
  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules = {}) {
    if (!this.pool) throw new Error('[MSSQLAdapter] Not connected to database.');

    const { fullName } = this._parseTableName(targetEntity);
    const pkCol = await this.getPrimaryKeyColumn(targetEntity);
    let affectedCount = 0;

    // Use a transaction for bulk consistency
    const transaction = new sql.Transaction(this.pool);
    try {
      await transaction.begin();

      for (const item of transformedPayloadBatch) {
        const request = new sql.Request(transaction);

        if (item.operation === 'D') {
          // Delete operation
          request.input('id', item.id);
          await request.query(`
            DELETE FROM ${fullName} 
            WHERE [${pkCol}] = @id
          `);
          affectedCount++;
        } else {
          // Upsert logic (IF EXISTS UPDATE ELSE INSERT)
          const columns = Object.keys(item.payload);
          request.input('id', item.id);

          const setClause = columns.map((col, idx) => `[${col}] = @val_${idx}`).join(', ');
          const insertCols = `[${pkCol}], ` + columns.map(col => `[${col}]`).join(', ');
          const insertVals = `@id, ` + columns.map((col, idx) => `@val_${idx}`).join(', ');

          columns.forEach((col, idx) => {
            request.input(`val_${idx}`, item.payload[col]);
          });

          const query = `
            IF EXISTS (SELECT 1 FROM ${fullName} WHERE [${pkCol}] = @id)
              UPDATE ${fullName} SET ${setClause} WHERE [${pkCol}] = @id
            ELSE
              INSERT INTO ${fullName} (${insertCols}) VALUES (${insertVals})
          `;
          
          await request.query(query);
          affectedCount++;
        }
      }

      await transaction.commit();
      return { success: true, recordsAffected: affectedCount };
    } catch (error) {
      await transaction.rollback();
      console.error(`[MSSQLAdapter] Failed to apply incoming mutations to ${targetEntity}:`, error);
      throw error;
    }
  }
}
