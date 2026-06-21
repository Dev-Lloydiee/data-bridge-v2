import { app, BrowserWindow, session, ipcMain, Menu } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase, getDatabase } from './database/dbManager.js';
import { initCryptography, encryptConfig, decryptConfig } from './security/cryptoManager.js';
import { autoMatchSchemas } from './transformer/autoMatcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let orchestrator = null;
let db = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Remove default builder menu bar
  mainWindow.setMenu(null);

  // Load Vite dev server URL if in development, otherwise load compiled production build index.html
  if (!app.isPackaged) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    // If packaged or not running under dev server, load from the output dist/renderer folder
    mainWindow.loadFile(path.join(__dirname, '../../dist/renderer/index.html'));
  }

  // Prevent renderer from navigating to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
  });

  // Prevent renderer from spawning new windows
  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Register IPC handlers
function registerIpcHandlers() {
  // --- Connectors IPC ---
  ipcMain.handle('connectors:list', async () => {
    const rows = db.prepare('SELECT id, name, db_type, encrypted_config_json FROM db_connectors').all();
    return rows.map(r => {
      let config = {};
      try {
        config = JSON.parse(decryptConfig(r.encrypted_config_json));
        // Mask passwords/secrets for security when returning list
        if (config.password) config.password = '********';
      } catch (e) {
        // ignore
      }
      return { id: r.id, name: r.name, db_type: r.db_type, config };
    });
  });

  ipcMain.handle('connectors:save', async (event, connector) => {
    const { id, name, db_type, config } = connector;
    
    // If password is masked, retrieve the existing password from database
    if (config.password === '********') {
      const existing = db.prepare('SELECT encrypted_config_json FROM db_connectors WHERE id = ?').get(id);
      if (existing) {
        try {
          const decrypted = JSON.parse(decryptConfig(existing.encrypted_config_json));
          config.password = decrypted.password;
        } catch (e) {
          // ignore
        }
      }
    }

    const encrypted = encryptConfig(JSON.stringify(config));
    db.prepare(`
      INSERT INTO db_connectors (id, name, db_type, encrypted_config_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        db_type = excluded.db_type,
        encrypted_config_json = excluded.encrypted_config_json
    `).run(id, name, db_type, encrypted);

    return { success: true };
  });

  ipcMain.handle('connectors:delete', async (event, id) => {
    // Check if any pipeline uses this connector
    const used = db.prepare('SELECT pipeline_id FROM sync_pipelines WHERE source_connector_id = ? OR target_connector_id = ?').get(id, id);
    if (used) {
      throw new Error('Connector is currently in use by an active pipeline and cannot be deleted.');
    }
    db.prepare('DELETE FROM db_connectors WHERE id = ?').run(id);
    return true;
  });

  ipcMain.handle('connectors:test', async (event, connector) => {
    const { id, db_type, config } = connector;
    
    // If password is masked, retrieve the existing password from database
    if (config.password === '********' && id) {
      const existing = db.prepare('SELECT encrypted_config_json FROM db_connectors WHERE id = ?').get(id);
      if (existing) {
        try {
          const decrypted = JSON.parse(decryptConfig(existing.encrypted_config_json));
          config.password = decrypted.password;
        } catch (e) {
          // ignore
        }
      }
    }

    try {
      const { PipelineOrchestrator } = await import('./orchestrator/pipelineOrchestrator.js');
      const tempOrch = new PipelineOrchestrator(db);
      const adapter = await tempOrch._createAdapter(db_type);
      await adapter.connect(config);
      await adapter.disconnect();
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // --- Pipelines IPC ---
  ipcMain.handle('pipelines:list', async () => {
    return db.prepare('SELECT * FROM sync_pipelines').all();
  });

  ipcMain.handle('pipelines:save', async (event, pipeline) => {
    const {
      pipeline_id, name, sync_direction, source_connector_id, target_connector_id,
      local_entity, cloud_entity, mapping_rules_json, conflict_policy, sync_interval_ms, is_active
    } = pipeline;

    // Check if pipeline is already running, if so stop it first to apply changes
    if (orchestrator.activePipelines.has(pipeline_id)) {
      await orchestrator.stopPipeline(pipeline_id);
    }

    db.prepare(`
      INSERT INTO sync_pipelines (
        pipeline_id, name, sync_direction, source_connector_id, target_connector_id,
        local_entity, cloud_entity, mapping_rules_json, conflict_policy, sync_interval_ms, is_active
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(pipeline_id) DO UPDATE SET
        name = excluded.name,
        sync_direction = excluded.sync_direction,
        source_connector_id = excluded.source_connector_id,
        target_connector_id = excluded.target_connector_id,
        local_entity = excluded.local_entity,
        cloud_entity = excluded.cloud_entity,
        mapping_rules_json = excluded.mapping_rules_json,
        conflict_policy = excluded.conflict_policy,
        sync_interval_ms = excluded.sync_interval_ms,
        is_active = excluded.is_active
    `).run(
      pipeline_id, name, sync_direction, source_connector_id, target_connector_id,
      local_entity, cloud_entity, mapping_rules_json, conflict_policy, sync_interval_ms || 30000, is_active
    );

    // If active, start it up in the orchestrator
    if (is_active === 1) {
      try {
        await orchestrator.startPipeline(pipeline_id);
      } catch (err) {
        // Connection failed — telemetry ERROR log was already written by the orchestrator.
        console.error(`[Main] Pipeline ${pipeline_id} saved but failed to start:`, err.message);
      }
    }

    return { success: true };
  });

  ipcMain.handle('pipelines:delete', async (event, id) => {
    if (orchestrator.activePipelines.has(id)) {
      await orchestrator.stopPipeline(id);
    }
    db.prepare('DELETE FROM sync_pipelines WHERE pipeline_id = ?').run(id);
    return true;
  });

  ipcMain.handle('pipelines:toggle', async (event, id) => {
    const row = db.prepare('SELECT is_active FROM sync_pipelines WHERE pipeline_id = ?').get(id);
    if (!row) throw new Error('Pipeline not found.');

    const newActive = row.is_active === 1 ? 0 : 1;
    db.prepare('UPDATE sync_pipelines SET is_active = ? WHERE pipeline_id = ?').run(newActive, id);

    if (newActive === 1) {
      try {
        await orchestrator.startPipeline(id);
      } catch (err) {
        // Connection failed — telemetry ERROR log was already written by the orchestrator.
        // The pipeline stays is_active=1 in DB; the renderer will show "Faulted" from telemetry.
        console.error(`[Main] Pipeline ${id} enabled but failed to start:`, err.message);
      }
    } else {
      await orchestrator.stopPipeline(id);
    }

    return newActive === 1;
  });

  ipcMain.handle('pipelines:inspect-schema', async (event, connectorId, entity) => {
    const connector = db.prepare('SELECT db_type, encrypted_config_json FROM db_connectors WHERE id = ?').get(connectorId);
    if (!connector) throw new Error('Connector not found.');

    const config = JSON.parse(decryptConfig(connector.encrypted_config_json));
    const adapter = await orchestrator._createAdapter(connector.db_type);
    
    await adapter.connect(config);
    try {
      const schema = await adapter.inspectSchema(entity);
      return schema;
    } finally {
      await adapter.disconnect();
    }
  });

  ipcMain.handle('pipelines:list-entities', async (event, connectorId) => {
    const connector = db.prepare('SELECT db_type, encrypted_config_json FROM db_connectors WHERE id = ?').get(connectorId);
    if (!connector) throw new Error('Connector not found.');

    const config = JSON.parse(decryptConfig(connector.encrypted_config_json));
    const adapter = await orchestrator._createAdapter(connector.db_type);
    
    await adapter.connect(config);
    try {
      if (typeof adapter.listEntities === 'function') {
        return await adapter.listEntities();
      }
      return [];
    } finally {
      await adapter.disconnect();
    }
  });

  ipcMain.handle('pipelines:auto-match', async (event, localColumns, cloudPaths) => {
    return autoMatchSchemas(localColumns, cloudPaths);
  });

  // --- Telemetry IPC ---
  ipcMain.handle('telemetry:get-logs', async (event, limitOrTimeframe = 50, extraParam) => {
    if (typeof limitOrTimeframe === 'string') {
      let query = '';
      let bindParams = [];

      if (limitOrTimeframe === 'today') {
        const startOfTodayIso = extraParam || new Date(new Date().setHours(0,0,0,0)).toISOString();
        const sqliteDate = startOfTodayIso.replace('T', ' ').substring(0, 19);
        const groupFormat = "strftime('%Y-%m-%d %H:00', executed_at)";

        query = `
          SELECT 
            ${groupFormat} AS bucket_time,
            SUM(records_processed) AS total_records,
            AVG(execution_duration_ms) AS avg_latency,
            MAX(executed_at) AS max_executed_at
          FROM sync_telemetry_logs
          WHERE executed_at >= ?
          GROUP BY bucket_time
          ORDER BY max_executed_at ASC
        `;
        bindParams = [sqliteDate];
      } else {
        let intervalSql = '';
        if (limitOrTimeframe === '30m') {
          intervalSql = "-30 minutes";
        } else if (limitOrTimeframe === '1h') {
          intervalSql = "-1 hour";
        } else if (limitOrTimeframe === '4h') {
          intervalSql = "-4 hours";
        } else if (limitOrTimeframe === '12h') {
          intervalSql = "-12 hours";
        } else if (limitOrTimeframe === '24h') {
          intervalSql = "-24 hours";
        } else {
          intervalSql = "-30 minutes";
        }

        let groupFormat = '';
        if (limitOrTimeframe === '30m' || limitOrTimeframe === '1h') {
          groupFormat = "strftime('%Y-%m-%d %H:%M', executed_at)";
        } else if (limitOrTimeframe === '4h') {
          groupFormat = "strftime('%Y-%m-%d %H:', executed_at) || (strftime('%M', executed_at) / 10) || '0'";
        } else if (limitOrTimeframe === '12h') {
          groupFormat = "strftime('%Y-%m-%d %H:', executed_at) || (strftime('%M', executed_at) / 30 * 3) || '0'";
        } else {
          groupFormat = "strftime('%Y-%m-%d %H:00', executed_at)";
        }

        query = `
          SELECT 
            ${groupFormat} AS bucket_time,
            SUM(records_processed) AS total_records,
            AVG(execution_duration_ms) AS avg_latency,
            MAX(executed_at) AS max_executed_at
          FROM sync_telemetry_logs
          WHERE executed_at >= datetime('now', ?)
          GROUP BY bucket_time
          ORDER BY max_executed_at ASC
        `;
        bindParams = [intervalSql];
      }

      try {
        const rows = db.prepare(query).all(bindParams);
        return rows.map(r => {
          const localTimeStr = new Date(r.max_executed_at + ' Z').toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            ...(limitOrTimeframe === '12h' || limitOrTimeframe === '24h' || limitOrTimeframe === 'today' ? { month: '2-digit', day: '2-digit' } : {})
          });
          return {
            time: localTimeStr,
            records: r.total_records,
            latency: Math.round(r.avg_latency || 0)
          };
        });
      } catch (err) {
        console.error('Failed to get aggregated telemetry logs:', err);
        return [];
      }
    } else {
      const rows = db.prepare(`
        SELECT * FROM sync_telemetry_logs 
        WHERE is_cleared = 0
        ORDER BY log_id DESC 
        LIMIT ?
      `).all(limitOrTimeframe);
      return rows.map(r => ({
        ...r,
        executed_at: r.executed_at ? new Date(r.executed_at + ' Z').toISOString() : null
      }));
    }
  });

  ipcMain.handle('telemetry:get-today-stats', async (event, startOfTodayIso) => {
    const sqliteDate = startOfTodayIso.replace('T', ' ').substring(0, 19);
    try {
      const stats = db.prepare(`
        SELECT 
          COALESCE(SUM(records_processed), 0) AS total_processed,
          COALESCE(AVG(execution_duration_ms), 0) AS avg_duration,
          COUNT(CASE WHEN status = 'ERROR' THEN 1 END) AS error_count
        FROM sync_telemetry_logs
        WHERE executed_at >= ?
      `).get(sqliteDate);

      return {
        totalProcessed: stats.total_processed,
        avgDuration: Math.round(stats.avg_duration),
        errorCount: stats.error_count
      };
    } catch (err) {
      console.error('Failed to get today stats:', err);
      return { totalProcessed: 0, avgDuration: 0, errorCount: 0 };
    }
  });

  ipcMain.handle('telemetry:clear-logs', async () => {
    try {
      db.prepare(`UPDATE sync_telemetry_logs SET is_cleared = 1 WHERE is_cleared = 0`).run();
      return true;
    } catch (err) {
      console.error('Failed to clear logs persistently:', err);
      return false;
    }
  });

  // --- Engine Status IPC ---
  ipcMain.handle('engine:toggle', async (event, isActive) => {
    if (orchestrator) {
      await orchestrator.toggleEngine(isActive);
    }
    return true;
  });

  ipcMain.handle('engine:status', async () => {
    if (orchestrator) {
      return orchestrator.engineActive;
    }
    return true;
  });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  // Initialize Cryptography Engine
  try {
    await initCryptography();
  } catch (error) {
    console.error('[Main] Failed to initialize cryptography manager:', error);
  }

  // Initialize SQLite State Engine
  try {
    db = initDatabase();
    
    // Initialize Orchestrator Loop
    const { PipelineOrchestrator } = await import('./orchestrator/pipelineOrchestrator.js');
    orchestrator = new PipelineOrchestrator(db);

    // Register IPC channels
    registerIpcHandlers();

    // Auto-start active pipelines
    const activePipelines = db.prepare('SELECT pipeline_id FROM sync_pipelines WHERE is_active = 1').all();
    for (const p of activePipelines) {
      try {
        await orchestrator.startPipeline(p.pipeline_id);
      } catch (err) {
        console.error(`[Main] Failed to auto-start pipeline ${p.pipeline_id}:`, err.message);
      }
    }
  } catch (error) {
    console.error('[Main] Failed to initialize state engine:', error);
  }

  // Configure CSP headers
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isDev = !app.isPackaged;
    const cspStr = isDev
      ? "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:5173 http://localhost:5173"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'";

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [cspStr]
      }
    });
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  if (orchestrator) {
    await orchestrator.stopAll();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
