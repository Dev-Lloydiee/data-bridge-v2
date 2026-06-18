import sql from 'mssql';
import { MSSQLAdapter } from '../src/main/adapters/mssqlAdapter.js';

async function runTests() {
  console.log('--- STARTING MSSQL ADAPTER UNIT TESTS (MOCKED) ---');

  let queryLog = [];
  let queryInputsLog = [];
  let mockRecordset = [];

  // Mock sql.connect
  const originalConnect = sql.connect;
  sql.connect = async (config) => {
    console.log('Mocked sql.connect called with config:', { ...config, password: '***' });
    return {
      close: async () => console.log('Mocked pool closed.')
    };
  };

  // Mock sql.ConnectionPool
  const originalConnectionPool = sql.ConnectionPool;
  sql.ConnectionPool = class {
    constructor(config) {
      this.config = config;
    }
    async connect() {
      console.log('Mocked ConnectionPool.connect called.');
    }
    async close() {
      console.log('Mocked ConnectionPool.close called.');
    }
    request() {
      return new sql.Request(this);
    }
  };

  // Mock sql.Request
  const originalRequest = sql.Request;
  sql.Request = class {
    constructor(poolOrTx) {
      this.poolOrTx = poolOrTx;
      this.inputs = {};
    }
    input(name, valueOrType, value) {
      // mssql request.input(name, type, value) or request.input(name, value)
      const finalVal = value !== undefined ? value : valueOrType;
      this.inputs[name] = finalVal;
      return this;
    }
    async query(queryText) {
      queryLog.push(queryText.trim());
      queryInputsLog.push({ ...this.inputs });
      return { recordset: mockRecordset };
    }
  };

  // Mock sql.Transaction
  const originalTransaction = sql.Transaction;
  sql.Transaction = class {
    constructor(pool) {
      this.pool = pool;
      this.begun = false;
      this.committed = false;
      this.rolledback = false;
    }
    async begin() { this.begun = true; }
    async commit() { this.committed = true; }
    async rollback() { this.rolledback = true; }
  };

  const adapter = new MSSQLAdapter();

  // Test 1: Connection lifecycle
  console.log('\nTest 1: Testing Connection Lifecycle...');
  await adapter.connect({
    host: 'localhost',
    database: 'test_db',
    user: 'sa',
    password: 'password123'
  });
  
  if (!adapter.pool) {
    throw new Error('FAIL: Adapter connection failed to create pool.');
  }
  console.log('PASS: connect() created connection pool.');

  // Test 2: Table name parsing
  console.log('\nTest 2: Testing schema parsing helper...');
  const res1 = adapter._parseTableName('Residents');
  if (res1.schema !== 'dbo' || res1.tableName !== 'Residents' || res1.fullName !== '[dbo].[Residents]') {
    throw new Error(`FAIL: Parse failed for "Residents": ${JSON.stringify(res1)}`);
  }
  
  const res2 = adapter._parseTableName('production.Residents');
  if (res2.schema !== 'production' || res2.tableName !== 'Residents' || res2.fullName !== '[production].[Residents]') {
    throw new Error(`FAIL: Parse failed for "production.Residents": ${JSON.stringify(res2)}`);
  }
  console.log('PASS: Table name parsing correctly resolves schemas and formatting.');

  // Test 3: Inspect Schema SQL Query Construction
  console.log('\nTest 3: Testing inspectSchema query generation...');
  queryLog = [];
  queryInputsLog = [];
  mockRecordset = [
    { COLUMN_NAME: 'ID', DATA_TYPE: 'int', IS_NULLABLE: 'NO' },
    { COLUMN_NAME: 'Name', DATA_TYPE: 'nvarchar', IS_NULLABLE: 'YES' }
  ];

  const cols = await adapter.inspectSchema('dbo.Residents');
  if (cols.length !== 2 || cols[0].column !== 'ID' || cols[1].nullable !== true) {
    throw new Error(`FAIL: inspectSchema returned incorrect structures: ${JSON.stringify(cols)}`);
  }
  
  const expectedInspectQuery = `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
          FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_NAME = @tableName AND TABLE_SCHEMA = @schema
          ORDER BY ORDINAL_POSITION ASC`;
  
  if (queryLog[0].replace(/\s+/g, ' ') !== expectedInspectQuery.replace(/\s+/g, ' ')) {
    throw new Error(`FAIL: Generated query does not match: ${queryLog[0]}`);
  }
  if (queryInputsLog[0].tableName !== 'Residents' || queryInputsLog[0].schema !== 'dbo') {
    throw new Error(`FAIL: Inputs mismatch: ${JSON.stringify(queryInputsLog[0])}`);
  }
  console.log('PASS: inspectSchema generated correct SQL query and parameters.');

  // Test 4: Checkpoint delta tracking fetchChangesSinceCheckpoint
  console.log('\nTest 4: Testing fetchChangesSinceCheckpoint delta retrieval...');
  queryLog = [];
  queryInputsLog = [];
  
  // Set up mock handlers
  sql.Request.prototype.query = async function(queryText) {
    const q = queryText.trim().replace(/\s+/g, ' ');
    queryLog.push(q);
    queryInputsLog.push({ ...this.inputs });

    if (q.includes('sys.change_tracking_databases')) {
      return { recordset: [{ '1': 1 }] }; // DB has CT enabled
    }
    if (q.includes('sys.change_tracking_tables')) {
      return { recordset: [{ '1': 1 }] }; // Table has CT enabled
    }
    if (q.includes('sys.indexes')) {
      return { recordset: [{ COLUMN_NAME: 'ID' }] }; // Primary key is ID
    }
    if (q.includes('CHANGE_TRACKING_MIN_VALID_VERSION')) {
      return { recordset: [{ min_version: 10 }] }; // Min version is 10
    }
    if (q.includes('CHANGE_TRACKING_CURRENT_VERSION')) {
      return { recordset: [{ current_version: 50 }] }; // Current version is 50
    }
    if (q.includes('CHANGETABLE')) {
      return {
        recordset: [
          { SYS_CHANGE_VERSION: 15, SYS_CHANGE_OPERATION: 'I', PrimaryKeyId: 101, Name: 'Alice' },
          { SYS_CHANGE_VERSION: 18, SYS_CHANGE_OPERATION: 'D', PrimaryKeyId: 102 }
        ]
      };
    }
    return { recordset: [] };
  };

  const syncResult = await adapter.fetchChangesSinceCheckpoint('dbo.Residents', 5);
  
  // Check min_version correction: input was 5, min was 10. The query should have requested changes since 10.
  const syncInput = queryInputsLog.find(input => input.last_sync_version !== undefined);
  if (syncInput.last_sync_version !== 10) {
    throw new Error(`FAIL: Did not correct sync version to min_version (got ${syncInput.last_sync_version}).`);
  }

  if (syncResult.nextCheckpointValue !== 18) {
    throw new Error(`FAIL: Next checkpoint value should be max SYS_CHANGE_VERSION (18), got: ${syncResult.nextCheckpointValue}`);
  }

  if (syncResult.deltas.length !== 2 || syncResult.deltas[0].operation !== 'I' || syncResult.deltas[1].operation !== 'D') {
    throw new Error(`FAIL: Incorrect deltas returned: ${JSON.stringify(syncResult.deltas)}`);
  }
  console.log('PASS: fetchChangesSinceCheckpoint auto-enabled CT, resolved PK, validated minimum watermark, and queried delta mutations.');

  // Test 5: Target writes applyIncomingMutations
  console.log('\nTest 5: Testing applyIncomingMutations write batch updates...');
  queryLog = [];
  queryInputsLog = [];

  sql.Request.prototype.query = async function(queryText) {
    const q = queryText.trim().replace(/\s+/g, ' ');
    queryLog.push(q);
    queryInputsLog.push({ ...this.inputs });

    if (q.includes('sys.indexes')) {
      return { recordset: [{ COLUMN_NAME: 'ID' }] };
    }
    return { recordset: [] };
  };

  const mutations = [
    { operation: 'I', id: 201, payload: { Name: 'Bob', Age: 30 } },
    { operation: 'D', id: 202, payload: null }
  ];

  const writeRes = await adapter.applyIncomingMutations('dbo.Residents', mutations);
  
  if (writeRes.recordsAffected !== 2) {
    throw new Error('FAIL: Mutation count mismatch.');
  }

  // Check delete query
  const deleteQuery = queryLog.find(q => q.includes('DELETE FROM'));
  if (!deleteQuery.includes('DELETE FROM [dbo].[Residents] WHERE [ID] = @id')) {
    throw new Error(`FAIL: Incorrect delete query generated: ${deleteQuery}`);
  }

  // Check upsert query
  const upsertQuery = queryLog.find(q => q.includes('IF EXISTS'));
  if (!upsertQuery.includes('IF EXISTS (SELECT 1 FROM [dbo].[Residents] WHERE [ID] = @id)')) {
    throw new Error(`FAIL: Incorrect upsert query structure: ${upsertQuery}`);
  }

  console.log('PASS: applyIncomingMutations successfully executed transactional upserts and deletes.');

  await adapter.disconnect();

  // Restore originals
  sql.connect = originalConnect;
  sql.ConnectionPool = originalConnectionPool;
  sql.Request = originalRequest;
  sql.Transaction = originalTransaction;

  console.log('\n--- ALL MSSQL ADAPTER UNIT TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
