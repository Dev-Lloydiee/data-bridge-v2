import Database from 'better-sqlite3';
import { BaseDatabaseAdapter } from '../src/main/adapters/baseAdapter.js';
import { PipelineOrchestrator } from '../src/main/orchestrator/pipelineOrchestrator.js';
import { initCryptography, encryptConfig } from '../src/main/security/cryptoManager.js';
import fs from 'fs';
import path from 'path';

// Setup Mock Adapters
class MockLocalAdapter extends BaseDatabaseAdapter {
  constructor() {
    super();
    this.connected = false;
    this.appliedMutations = [];
    this.changesToReturn = [];
    this.nextCheckpoint = 1;
  }
  async connect(config) {
    this.connected = true;
    return true;
  }
  async disconnect() {
    this.connected = false;
  }
  async getPrimaryKeyColumn(entity) {
    return 'id';
  }
  async fetchChangesSinceCheckpoint(entity, checkpoint) {
    const cp = checkpoint !== null && checkpoint !== undefined ? Number(checkpoint) : 0;
    const filtered = this.changesToReturn.filter(c => c.txId > cp);
    const nextCp = filtered.length > 0 ? Math.max(...filtered.map(f => f.txId)) : cp;
    return {
      deltas: filtered.map(f => ({ operation: f.operation, id: f.id, payload: f.payload })),
      nextCheckpointValue: nextCp
    };
  }
  async applyIncomingMutations(entity, mutations) {
    this.appliedMutations.push(...mutations);
    return { success: true, recordsAffected: mutations.length };
  }
}

class MockCloudAdapter extends BaseDatabaseAdapter {
  constructor() {
    super();
    this.connected = false;
    this.appliedMutations = [];
    this.changesToReturn = [];
    this.nextCheckpoint = 1000;
  }
  async connect(config) {
    this.connected = true;
    return true;
  }
  async disconnect() {
    this.connected = false;
  }
  async fetchChangesSinceCheckpoint(entity, checkpoint) {
    const cp = checkpoint !== null && checkpoint !== undefined ? Number(checkpoint) : 0;
    const filtered = this.changesToReturn.filter(c => c.timestamp > cp);
    const nextCp = filtered.length > 0 ? Math.max(...filtered.map(f => f.timestamp)) : cp;
    return {
      deltas: filtered.map(f => ({ operation: f.operation, id: f.id, payload: f.payload })),
      nextCheckpointValue: nextCp
    };
  }
  async applyIncomingMutations(entity, mutations) {
    this.appliedMutations.push(...mutations);
    return { success: true, recordsAffected: mutations.length };
  }
}

// Subclass Orchestrator to inject Mock Adapters without importing production C++ drivers or starting Electron
class TestOrchestrator extends PipelineOrchestrator {
  constructor(db, localAdapter, cloudAdapter) {
    super(db);
    this.mockLocal = localAdapter;
    this.mockCloud = cloudAdapter;
  }

  async _createAdapter(dbType) {
    if (['mssql', 'postgres'].includes(dbType)) {
      return this.mockLocal;
    }
    if (['mongodb', 'firestore', 'firebase_rtdb'].includes(dbType)) {
      return this.mockCloud;
    }
    throw new Error(`Unsupported adapter: ${dbType}`);
  }
}

async function runTests() {
  console.log('--- STARTING ORCHESTRATOR & CONFLICT ENGINE INTEGRATION TESTS ---');

  // Initialize secure crypto context in scratch folder
  const testKeyPath = path.join(process.cwd(), 'scratch', 'test_key.bin');
  if (fs.existsSync(testKeyPath)) {
    fs.unlinkSync(testKeyPath);
  }
  await initCryptography(testKeyPath);

  // Initialize in-memory better-sqlite3 database
  const db = new Database(':memory:');
  
  // Set schemas
  db.transaction(() => {
    db.prepare(`
      CREATE TABLE db_connectors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        db_type TEXT NOT NULL,
        encrypted_config_json TEXT NOT NULL
      )
    `).run();

    db.prepare(`
      CREATE TABLE sync_pipelines (
        pipeline_id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        sync_direction TEXT NOT NULL CHECK(sync_direction IN ('local-to-cloud', 'cloud-to-local', 'two-way')),
        source_connector_id TEXT NOT NULL,
        target_connector_id TEXT NOT NULL,
        local_entity TEXT NOT NULL,
        cloud_entity TEXT NOT NULL,
        mapping_rules_json TEXT DEFAULT '[]',
        conflict_policy TEXT DEFAULT 'last-write-wins',
        sync_interval_ms INTEGER DEFAULT 30000,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    db.prepare(`
      CREATE TABLE pipeline_checkpoints (
        pipeline_id TEXT PRIMARY KEY,
        last_run_timestamp TEXT,
        checkpoint_value TEXT NOT NULL
      )
    `).run();

    db.prepare(`
      CREATE TABLE sync_telemetry_logs (
        log_id INTEGER PRIMARY KEY AUTOINCREMENT,
        pipeline_id TEXT,
        direction TEXT,
        records_processed INTEGER DEFAULT 0,
        execution_duration_ms INTEGER DEFAULT 0,
        status TEXT CHECK(status IN ('SUCCESS', 'WARNING', 'ERROR')),
        error_message TEXT,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
  })();

  // Seed test connectors
  const encryptedConfig = encryptConfig(JSON.stringify({ host: 'localhost', database: 'test' }));
  db.prepare(`INSERT INTO db_connectors VALUES (?, ?, ?, ?)`).run('conn_local', 'Local DB', 'postgres', encryptedConfig);
  db.prepare(`INSERT INTO db_connectors VALUES (?, ?, ?, ?)`).run('conn_cloud', 'Cloud DB', 'firestore', encryptedConfig);

  // Create adapters
  const localAdapter = new MockLocalAdapter();
  const cloudAdapter = new MockCloudAdapter();
  const orchestrator = new TestOrchestrator(db, localAdapter, cloudAdapter);

  // --- TEST 1: Local-to-Cloud Sync ---
  console.log('\nTest 1: Testing Local-to-Cloud sync pipeline...');
  const mappingRules = [
    { localField: 'id', cloudField: 'memberId' },
    { localField: 'name', cloudField: 'profile.name' }
  ];

  db.prepare(`
    INSERT INTO sync_pipelines (pipeline_id, name, sync_direction, source_connector_id, target_connector_id, local_entity, cloud_entity, mapping_rules_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run('pipe_l2c', 'Local to Cloud', 'local-to-cloud', 'conn_local', 'conn_cloud', 'dbo.Users', 'users', JSON.stringify(mappingRules));

  // Seed changes on local source
  localAdapter.changesToReturn = [
    { txId: 1, operation: 'I', id: 101, payload: { id: 101, name: 'Alice' } },
    { txId: 2, operation: 'U', id: 102, payload: { id: 102, name: 'Bob' } }
  ];

  // Start pipeline (triggers first sync tick synchronously)
  await orchestrator.startPipeline('pipe_l2c');

  console.log('Applied Cloud Mutations:', cloudAdapter.appliedMutations);
  if (cloudAdapter.appliedMutations.length !== 2) {
    throw new Error('FAIL: Cloud mutations count mismatch.');
  }
  if (cloudAdapter.appliedMutations[0].payload.profile.name !== 'Alice' || cloudAdapter.appliedMutations[0].id !== 101) {
    throw new Error('FAIL: Transformed mapping fields are incorrect.');
  }

  // Check checkpoint in SQLite
  const checkpoint = db.prepare('SELECT checkpoint_value FROM pipeline_checkpoints WHERE pipeline_id = ?').get('pipe_l2c');
  if (checkpoint.checkpoint_value !== '2') {
    throw new Error(`FAIL: Local-to-cloud checkpoint expected "2", got "${checkpoint.checkpoint_value}".`);
  }

  // Check telemetry logs
  const log = db.prepare('SELECT * FROM sync_telemetry_logs WHERE pipeline_id = ?').get('pipe_l2c');
  if (!log || log.status !== 'SUCCESS' || log.records_processed !== 2) {
    throw new Error('FAIL: Telemetry logging is incorrect.');
  }
  console.log('PASS: Local-to-Cloud sync tick completed successfully.');

  // Clean up pipeline
  await orchestrator.stopPipeline('pipe_l2c');

  // --- TEST 2: Bidirectional Two-Way Sync Conflict Resolution ---
  console.log('\nTest 2: Testing Two-Way Sync and Conflict Resolution...');

  db.prepare(`
    INSERT INTO sync_pipelines (pipeline_id, name, sync_direction, source_connector_id, target_connector_id, local_entity, cloud_entity, mapping_rules_json, conflict_policy)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('pipe_2way', 'Two Way Sync', 'two-way', 'conn_local', 'conn_cloud', 'dbo.Users', 'users', JSON.stringify(mappingRules), 'last-write-wins');

  // Set checkpoints
  db.prepare(`INSERT INTO pipeline_checkpoints (pipeline_id, checkpoint_value) VALUES (?, ?)`).run('pipe_2way', JSON.stringify({ local: 10, cloud: 1000 }));

  // Seed conflicting changes
  // Local change has earlier timestamp
  localAdapter.changesToReturn = [
    { txId: 11, operation: 'U', id: 303, payload: { id: 303, name: 'Local Bob', last_modified: '2026-06-18T12:00:00Z' } }
  ];
  // Cloud change has later timestamp
  cloudAdapter.changesToReturn = [
    { timestamp: 1001, operation: 'U', id: '303', payload: { memberId: 303, profile: { name: 'Cloud Bob' }, updatedAt: '2026-06-18T12:05:00Z' } }
  ];

  localAdapter.appliedMutations = [];
  cloudAdapter.appliedMutations = [];

  // Start two-way sync
  await orchestrator.startPipeline('pipe_2way');

  console.log('Resolved Cloud Mutations:', cloudAdapter.appliedMutations);
  console.log('Resolved Local Mutations:', localAdapter.appliedMutations);

  // Cloud wins (later timestamp), so local db should get updated, cloud db should not get local change
  if (localAdapter.appliedMutations.length !== 1 || localAdapter.appliedMutations[0].payload.name !== 'Cloud Bob') {
    throw new Error('FAIL: Cloud-wins conflict did not update local database correctly.');
  }
  if (cloudAdapter.appliedMutations.length !== 0) {
    throw new Error('FAIL: Cloud-wins conflict incorrectly wrote local change to cloud database.');
  }
  console.log('PASS: Last-write-wins conflict resolved correctly (Cloud wins).');

  // Stop two-way
  await orchestrator.stopPipeline('pipe_2way');

  // --- TEST 3: Cycle Reflection Blocker ---
  console.log('\nTest 3: Testing Bidirectional Cycle Reflection Blocker...');

  // Reset checkpoints
  db.prepare(`UPDATE pipeline_checkpoints SET checkpoint_value = ? WHERE pipeline_id = ?`).run(JSON.stringify({ local: 20, cloud: 2000 }), 'pipe_2way');

  // Seed changes
  localAdapter.changesToReturn = [
    { txId: 21, operation: 'U', id: 404, payload: { id: 404, name: 'Local Dave' } }
  ];
  cloudAdapter.changesToReturn = [];
  localAdapter.appliedMutations = [];
  cloudAdapter.appliedMutations = [];

  // Run Tick 1: Local writes to Cloud
  await orchestrator.startPipeline('pipe_2way');

  // Local sync to Cloud is executed, record 404 is written to Cloud
  if (cloudAdapter.appliedMutations.length !== 1 || cloudAdapter.appliedMutations[0].id !== 404) {
    throw new Error('FAIL: Tick 1 failed to sync to Cloud.');
  }

  // Now, Mock Cloud receives a change stream event for record 404 from the write we just did
  // Check if reflection blocker filters it out
  cloudAdapter.changesToReturn = [
    { timestamp: 2001, operation: 'U', id: '404', payload: { memberId: 404, profile: { name: 'Local Dave' } } }
  ];
  localAdapter.changesToReturn = [];
  localAdapter.appliedMutations = [];
  cloudAdapter.appliedMutations = [];

  // Simulate Tick 2 by running sync tick handler directly
  const state = orchestrator.activePipelines.get('pipe_2way');
  await orchestrator._runSyncTick('pipe_2way', state);

  // The local database should NOT get mutation for 404 applied, since it was blocked as a cyclic reflection!
  if (localAdapter.appliedMutations.length !== 0) {
    throw new Error('FAIL: Reflection cycle was not blocked (change synced back to source).');
  }
  console.log('PASS: Bidirectional Cycle Reflection Blocker successfully prevented mutation cycle loop.');

  await orchestrator.stopPipeline('pipe_2way');

  // --- TEST 4: Error Handling & Backoff Scheduler ---
  console.log('\nTest 4: Testing Error Handling & Backoff scheduler...');

  db.prepare(`
    INSERT INTO sync_pipelines (pipeline_id, name, sync_direction, source_connector_id, target_connector_id, local_entity, cloud_entity, mapping_rules_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run('pipe_err', 'Error Pipe', 'local-to-cloud', 'conn_local', 'conn_cloud', 'dbo.Users', 'users', '[]');

  // Force local fetch to fail
  localAdapter.fetchChangesSinceCheckpoint = () => {
    throw new Error('Mock local connection timeout');
  };

  await orchestrator.startPipeline('pipe_err');

  // Telemetry check
  const errLog = db.prepare('SELECT * FROM sync_telemetry_logs WHERE pipeline_id = ? ORDER BY log_id DESC').get('pipe_err');
  if (!errLog || errLog.status !== 'ERROR' || errLog.error_message !== 'Mock local connection timeout') {
    throw new Error('FAIL: Telemetry did not log the exception details.');
  }

  const errState = orchestrator.activePipelines.get('pipe_err');
  if (errState.failureCount !== 1 || errState.skipTicks !== 2) {
    throw new Error(`FAIL: Backoff scheduler state incorrect (failures: ${errState.failureCount}, skipTicks: ${errState.skipTicks}).`);
  }
  console.log('PASS: Connection errors successfully caught, logged to telemetry, and scheduled for backoff.');

  await orchestrator.stopPipeline('pipe_err');

  // Cleanup key file
  if (fs.existsSync(testKeyPath)) {
    fs.unlinkSync(testKeyPath);
  }

  console.log('\n--- ALL INTEGRATION TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
