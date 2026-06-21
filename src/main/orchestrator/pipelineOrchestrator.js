import { MappingTransformer } from '../transformer/mappingTransformer.js';

/**
 * PipelineOrchestrator manages the synchronization scheduling, state checkpoints,
 * mapping transformations, bidirectional cycles, conflict resolution, and telemetry logging.
 */
export class PipelineOrchestrator {
  /**
   * @param {object} db - An active instance of better-sqlite3 Database.
   */
  constructor(db) {
    this.db = db;
    this.activePipelines = new Map(); // pipelineId -> state state object
    this.reflectionBlockList = new Map(); // "pipelineId:side:recordId" -> timestamp
    this.engineActive = true; // global engine active status
  }

  /**
   * Helper to check if a database driver type is local relational.
   */
  _isLocalType(dbType) {
    return ['mssql', 'postgres'].includes(dbType);
  }

  /**
   * Safely imports and creates an instance of the corresponding adapter for a database type.
   */
  async _createAdapter(dbType) {
    if (dbType === 'mssql') {
      const { MSSQLAdapter } = await import('../adapters/mssqlAdapter.js');
      return new MSSQLAdapter();
    }
    if (dbType === 'postgres') {
      const { PostgresAdapter } = await import('../adapters/postgresAdapter.js');
      return new PostgresAdapter();
    }
    if (dbType === 'mongodb') {
      const { MongoAdapter } = await import('../adapters/mongoAdapter.js');
      return new MongoAdapter();
    }
    if (dbType === 'firestore' || dbType === 'firebase_rtdb') {
      const { FirebaseAdapter } = await import('../adapters/firebaseAdapter.js');
      return new FirebaseAdapter();
    }
    throw new Error(`Unsupported database type: ${dbType}`);
  }

  /**
   * Queries sync_pipelines table in SQLite.
   */
  _getPipelineConfig(pipelineId) {
    return this.db.prepare(`
      SELECT * FROM sync_pipelines WHERE pipeline_id = ?
    `).get(pipelineId);
  }

  /**
   * Queries db_connectors table in SQLite.
   */
  _getConnectorConfig(connectorId) {
    return this.db.prepare(`
      SELECT * FROM db_connectors WHERE id = ?
    `).get(connectorId);
  }

  /**
   * Starts a synchronization pipeline and schedules its tick execution loop.
   */
  async startPipeline(pipelineId) {
    if (!this.engineActive) {
      console.log(`[Orchestrator] Cannot start pipeline ${pipelineId}: Engine is currently halted.`);
      return;
    }

    if (this.activePipelines.has(pipelineId)) {
      console.log(`[Orchestrator] Pipeline ${pipelineId} is already running.`);
      return;
    }

    console.log(`[Orchestrator] Starting pipeline ${pipelineId}...`);

    const pipeline = this._getPipelineConfig(pipelineId);
    if (!pipeline) {
      throw new Error(`Pipeline ${pipelineId} not found.`);
    }

    if (pipeline.is_active !== 1) {
      console.log(`[Orchestrator] Pipeline ${pipelineId} is configured as inactive.`);
      return;
    }

    const connA = this._getConnectorConfig(pipeline.source_connector_id);
    const connB = this._getConnectorConfig(pipeline.target_connector_id);
    if (!connA || !connB) {
      throw new Error(`Connectors for pipeline ${pipelineId} could not be resolved.`);
    }

    // Identify local vs cloud roles dynamically
    let localConnector, cloudConnector;
    if (this._isLocalType(connA.db_type)) {
      localConnector = connA;
      cloudConnector = connB;
    } else {
      localConnector = connB;
      cloudConnector = connA;
    }

    const localAdapter = await this._createAdapter(localConnector.db_type);
    const cloudAdapter = await this._createAdapter(cloudConnector.db_type);

    const { decryptConfig } = await import('../security/cryptoManager.js');
    const localConfig = JSON.parse(decryptConfig(localConnector.encrypted_config_json));
    const cloudConfig = JSON.parse(decryptConfig(cloudConnector.encrypted_config_json));

    console.log(`[Orchestrator] Connecting adapters for pipeline ${pipelineId}...`);
    try {
      await localAdapter.connect(localConfig);
      await cloudAdapter.connect(cloudConfig);
    } catch (connError) {
      console.error(`[Orchestrator] Connection failed for pipeline ${pipelineId}:`, connError.message);
      // Log error telemetry so the renderer can display "Faulted" status
      this._logTelemetry(pipelineId, pipeline.sync_direction, 0, 0, 'ERROR', connError.message);
      // Clean up any partially connected adapter
      try { await localAdapter.disconnect(); } catch (_) { /* ignore */ }
      try { await cloudAdapter.disconnect(); } catch (_) { /* ignore */ }
      throw connError;
    }

    const state = {
      pipelineId,
      pipeline,
      localAdapter,
      cloudAdapter,
      localEntity: pipeline.local_entity,
      cloudEntity: pipeline.cloud_entity,
      localConnector,
      cloudConnector,
      failureCount: 0,
      skipTicks: 0,
      tickCount: 0,
      isSyncing: false,
      intervalId: null
    };

    // Execute first sync immediately
    await this._runSyncTick(pipelineId, state);

    // Schedule subsequent ticks
    const intervalMs = pipeline.sync_interval_ms || 30000;
    state.intervalId = setInterval(() => {
      this._runSyncTick(pipelineId, state);
    }, intervalMs);

    this.activePipelines.set(pipelineId, state);
    console.log(`[Orchestrator] Pipeline ${pipelineId} started.`);
  }

  /**
   * Disconnects and stops a scheduled synchronization pipeline.
   */
  async stopPipeline(pipelineId) {
    const state = this.activePipelines.get(pipelineId);
    if (!state) return;

    console.log(`[Orchestrator] Stopping pipeline ${pipelineId}...`);
    clearInterval(state.intervalId);

    try {
      await state.localAdapter.disconnect();
    } catch (e) {
      console.error(`[Orchestrator] Local adapter disconnect failed for ${pipelineId}:`, e.message);
    }

    try {
      await state.cloudAdapter.disconnect();
    } catch (e) {
      console.error(`[Orchestrator] Cloud adapter disconnect failed for ${pipelineId}:`, e.message);
    }

    this.activePipelines.delete(pipelineId);
    console.log(`[Orchestrator] Pipeline ${pipelineId} stopped.`);
  }

  /**
   * Stops all active pipelines (useful on application exit).
   */
  async stopAll() {
    console.log('[Orchestrator] Stopping all active pipelines...');
    const ids = Array.from(this.activePipelines.keys());
    for (const id of ids) {
      await this.stopPipeline(id);
    }
  }

  /**
   * Toggles the global active status of the engine, halting or resuming all configured pipelines.
   */
  async toggleEngine(isActive) {
    this.engineActive = isActive;
    if (!isActive) {
      console.log('[Orchestrator] Engine Halted. Stopping all running pipelines...');
      await this.stopAll();
    } else {
      console.log('[Orchestrator] Engine Resumed. Restarting active pipelines...');
      const activePipelines = this.db.prepare('SELECT pipeline_id FROM sync_pipelines WHERE is_active = 1').all();
      for (const p of activePipelines) {
        try {
          await this.startPipeline(p.pipeline_id);
        } catch (err) {
          console.error(`[Orchestrator] Failed to start pipeline ${p.pipeline_id} on engine resume:`, err.message);
        }
      }
    }
  }

  /**
   * Schedules sync execution guarding against overlap and implementing exponential backoff.
   */
  async _runSyncTick(pipelineId, state) {
    if (state.isSyncing) {
      console.log(`[Orchestrator] Skip tick for pipeline ${pipelineId} (sync execution in progress).`);
      return;
    }

    if (state.skipTicks > 0) {
      state.skipTicks--;
      console.log(`[Orchestrator] Skip tick for pipeline ${pipelineId} (backing off, ${state.skipTicks} remaining).`);
      return;
    }

    state.isSyncing = true;
    const startTime = Date.now();

    try {
      const recordsProcessed = await this._executeSync(pipelineId, state);
      const duration = Date.now() - startTime;

      // Reset backoff state on success
      state.failureCount = 0;
      state.skipTicks = 0;

      // Log success telemetry only if records were actually transferred/processed
      if (recordsProcessed > 0) {
        this._logTelemetry(pipelineId, state.pipeline.sync_direction, recordsProcessed, duration, 'SUCCESS', null);
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      state.failureCount++;
      // Exponential backoff: skip 2^failureCount ticks (cap at 8 skips)
      state.skipTicks = Math.min(Math.pow(2, state.failureCount), 8);
      console.error(`[Orchestrator] Error executing pipeline ${pipelineId} (failures: ${state.failureCount}, backing off for ${state.skipTicks} ticks):`, error);

      // Log error telemetry
      this._logTelemetry(pipelineId, state.pipeline.sync_direction, 0, duration, 'ERROR', error.message);
    } finally {
      state.isSyncing = false;
      state.tickCount++;
    }
  }

  /**
   * Main sync workflow dispatcher.
   */
  async _executeSync(pipelineId, state) {
    const { pipeline, localAdapter, cloudAdapter, localEntity, cloudEntity } = state;

    // 1. Resolve mapping rules
    const mappingRules = JSON.parse(pipeline.mapping_rules_json || '[]');

    // 2. Resolve local primary key
    const localPkCol = await localAdapter.getPrimaryKeyColumn(localEntity);

    // 3. Load checkpoint
    const checkpointRow = this.db.prepare(`
      SELECT checkpoint_value FROM pipeline_checkpoints WHERE pipeline_id = ?
    `).get(pipelineId);
    const checkpoint = checkpointRow ? checkpointRow.checkpoint_value : null;

    let recordsProcessed = 0;

    if (pipeline.sync_direction === 'local-to-cloud') {
      const { deltas, nextCheckpointValue } = await localAdapter.fetchChangesSinceCheckpoint(localEntity, checkpoint);
      if (deltas.length > 0) {
        const transformed = deltas.map(d => MappingTransformer.transformDelta(d, mappingRules, 'local-to-cloud', localPkCol));
        const writeResult = await cloudAdapter.applyIncomingMutations(cloudEntity, transformed);
        recordsProcessed = writeResult.recordsAffected || transformed.length;
      }
      this._saveCheckpoint(pipelineId, nextCheckpointValue);

    } else if (pipeline.sync_direction === 'cloud-to-local') {
      const { deltas, nextCheckpointValue } = await cloudAdapter.fetchChangesSinceCheckpoint(cloudEntity, checkpoint);
      if (deltas.length > 0) {
        const transformed = deltas.map(d => MappingTransformer.transformDelta(d, mappingRules, 'cloud-to-local', localPkCol));
        const writeResult = await localAdapter.applyIncomingMutations(localEntity, transformed);
        recordsProcessed = writeResult.recordsAffected || transformed.length;
      }
      this._saveCheckpoint(pipelineId, nextCheckpointValue);

    } else if (pipeline.sync_direction === 'two-way') {
      // Two-way checkpoints are saved as JSON
      const checkInfo = checkpoint ? JSON.parse(checkpoint) : { local: null, cloud: null };

      // Fetch both sides
      const localRes = await localAdapter.fetchChangesSinceCheckpoint(localEntity, checkInfo.local);
      const cloudRes = await cloudAdapter.fetchChangesSinceCheckpoint(cloudEntity, checkInfo.cloud);

      // Filter out cyclic updates initiated by the bridge itself
      const localDeltas = localRes.deltas.filter(d => !this._isReflectedChange(pipelineId, 'local', d.id));
      const cloudDeltas = cloudRes.deltas.filter(d => !this._isReflectedChange(pipelineId, 'cloud', d.id));

      if (localDeltas.length > 0 || cloudDeltas.length > 0) {
        // Map payloads
        const localMapped = localDeltas.map(d => {
          const m = MappingTransformer.transformDelta(d, mappingRules, 'local-to-cloud', localPkCol);
          m._timestamp = this._getModificationTime(d.payload);
          return m;
        });
        const cloudMapped = cloudDeltas.map(d => {
          const m = MappingTransformer.transformDelta(d, mappingRules, 'cloud-to-local', localPkCol);
          m._timestamp = this._getModificationTime(d.payload);
          return m;
        });

        // Detect conflicts and resolve
        const localMap = new Map(localMapped.map(item => [String(item.id), item]));
        const cloudMap = new Map(cloudMapped.map(item => [String(item.id), item]));

        const localOnly = [];
        const cloudOnly = [];
        const resolvedLocalToCloud = [];
        const resolvedCloudToLocal = [];

        const conflictPolicy = pipeline.conflict_policy || 'last-write-wins';

        for (const [id, localItem] of localMap.entries()) {
          if (cloudMap.has(id)) {
            const cloudItem = cloudMap.get(id);
            const winner = this._resolveConflict(localItem, cloudItem, conflictPolicy);
            if (winner === 'local') {
              resolvedLocalToCloud.push(localItem);
            } else {
              resolvedCloudToLocal.push(cloudItem);
            }
          } else {
            localOnly.push(localItem);
          }
        }

        for (const [id, cloudItem] of cloudMap.entries()) {
          if (!localMap.has(id)) {
            cloudOnly.push(cloudItem);
          }
        }

        const toCloudMutations = [...localOnly, ...resolvedLocalToCloud];
        const toLocalMutations = [...cloudOnly, ...resolvedCloudToLocal];

        // Apply mutations
        let cloudWritten = 0;
        let localWritten = 0;

        if (toCloudMutations.length > 0) {
          // Block reflection cycle
          for (const item of toCloudMutations) {
            this._addToReflectionBlockList(pipelineId, 'cloud', item.id);
          }
          const writeRes = await cloudAdapter.applyIncomingMutations(cloudEntity, toCloudMutations);
          cloudWritten = writeRes.recordsAffected || toCloudMutations.length;
        }

        if (toLocalMutations.length > 0) {
          // Block reflection cycle
          for (const item of toLocalMutations) {
            this._addToReflectionBlockList(pipelineId, 'local', item.id);
          }
          const writeRes = await localAdapter.applyIncomingMutations(localEntity, toLocalMutations);
          localWritten = writeRes.recordsAffected || toLocalMutations.length;
        }

        recordsProcessed = cloudWritten + localWritten;
      }

      // Save checkpoints
      this._saveCheckpoint(pipelineId, JSON.stringify({
        local: localRes.nextCheckpointValue,
        cloud: cloudRes.nextCheckpointValue
      }));
    }

    return recordsProcessed;
  }

  /**
   * Implements conflict resolution selection logic.
   */
  _resolveConflict(localItem, cloudItem, policy) {
    if (policy === 'source-authoritative') {
      return 'local'; // local wins
    }
    if (policy === 'cloud-authoritative') {
      return 'cloud'; // cloud wins
    }

    // Default to last-write-wins
    const localTime = localItem._timestamp || this._getModificationTime(localItem.payload);
    const cloudTime = cloudItem._timestamp || this._getModificationTime(cloudItem.payload);

    if (localTime > cloudTime) {
      return 'local';
    } else if (cloudTime > localTime) {
      return 'cloud';
    }

    return 'local'; // Fallback tiebreaker
  }

  /**
   * Helper to search for update timestamps recursively inside objects.
   */
  _getModificationTime(payload) {
    if (!payload || typeof payload !== 'object') return 0;

    const fields = ['updatedat', 'updated_at', 'modifiedat', 'modified_at', 'lastmodified', 'last_modified', 'timestamp'];
    for (const key of Object.keys(payload)) {
      if (fields.includes(key.toLowerCase())) {
        const val = payload[key];
        if (val) {
          if (val instanceof Date) return val.getTime();
          if (typeof val === 'number') return val;
          const parsed = Date.parse(val);
          if (!isNaN(parsed)) return parsed;
        }
      }
    }
    return 0;
  }

  /**
   * Registers a recently committed ID to ignore it during change-stream fetch notifications.
   */
  _addToReflectionBlockList(pipelineId, side, id) {
    const key = `${pipelineId}:${side}:${String(id)}`;
    this.reflectionBlockList.set(key, Date.now());
  }

  /**
   * Checks if a mutation represents a loop reflection from our own write.
   */
  _isReflectedChange(pipelineId, side, id) {
    const key = `${pipelineId}:${side}:${String(id)}`;
    if (this.reflectionBlockList.has(key)) {
      const writeTime = this.reflectionBlockList.get(key);
      const now = Date.now();
      // Skip if reflection occurs within 5 seconds window
      if (now - writeTime < 5000) {
        return true;
      } else {
        // Garbage collect old block items
        this.reflectionBlockList.delete(key);
      }
    }
    return false;
  }

  /**
   * Safely upserts checkpoints to SQLite pipeline_checkpoints.
   */
  _saveCheckpoint(pipelineId, checkpointValue) {
    const strVal = typeof checkpointValue === 'object' && checkpointValue !== null
      ? JSON.stringify(checkpointValue)
      : String(checkpointValue);

    this.db.prepare(`
      INSERT INTO pipeline_checkpoints (pipeline_id, last_run_timestamp, checkpoint_value)
      VALUES (?, datetime('now'), ?)
      ON CONFLICT(pipeline_id) DO UPDATE SET
        last_run_timestamp = datetime('now'),
        checkpoint_value = excluded.checkpoint_value
    `).run(pipelineId, strVal);
  }

  /**
   * Logs execution status and statistics to SQLite sync_telemetry_logs.
   */
  _logTelemetry(pipelineId, syncDirection, recordsProcessed, durationMs, status, errorMessage) {
    let direction = 'local-to-cloud';
    if (syncDirection === 'cloud-to-local') {
      direction = 'cloud-to-local';
    }

    try {
      this.db.prepare(`
        INSERT INTO sync_telemetry_logs (pipeline_id, direction, records_processed, execution_duration_ms, status, error_message)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(pipelineId, direction, recordsProcessed, durationMs, status, errorMessage);
    } catch (e) {
      console.error('[Orchestrator] Failed to log telemetry:', e.message);
    }

    // Broadcast log stream to Electron renderer process(es)
    try {
      import('electron').then(({ BrowserWindow }) => {
        const windows = BrowserWindow.getAllWindows();
        const payload = {
          pipelineId,
          direction,
          recordsProcessed,
          durationMs,
          status,
          errorMessage,
          timestamp: new Date().toISOString()
        };
        for (const win of windows) {
          win.webContents.send('telemetry:log-stream', payload);
        }
      }).catch(() => {
        // standalone test context, ignore
      });
    } catch (err) {
      // ignore
    }
  }
}
