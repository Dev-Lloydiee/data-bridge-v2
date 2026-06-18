import pg from 'pg';
import { PostgresAdapter } from '../src/main/adapters/postgresAdapter.js';

async function runTests() {
  console.log('--- STARTING POSTGRES ADAPTER UNIT TESTS (MOCKED) ---');

  let queryLog = [];
  let queryParamsLog = [];
  let mockRows = [];

  // Override pg.Pool
  const originalPool = pg.Pool;
  pg.Pool = class {
    constructor(config) {
      this.config = config;
      console.log('Mocked pg.Pool initialized with config:', { ...config, password: '***' });
    }
    async query(queryText, params = []) {
      const q = queryText.trim().replace(/\s+/g, ' ');
      queryLog.push(q);
      queryParamsLog.push(params);
      return { rows: mockRows };
    }
    async connect() {
      console.log('Mocked pg.Pool client connected.');
      return {
        query: async (queryText, params = []) => {
          const q = queryText.trim().replace(/\s+/g, ' ');
          queryLog.push(q);
          queryParamsLog.push(params);
          return { rows: mockRows };
        },
        release: () => console.log('Mocked pg.Pool client released.')
      };
    }
    async end() {
      console.log('Mocked pg.Pool ended.');
    }
  };

  const adapter = new PostgresAdapter();

  // Test 1: Connect lifecycle
  console.log('\nTest 1: Testing Connection Lifecycle...');
  mockRows = [{ '1': 1 }];
  await adapter.connect({
    host: 'localhost',
    database: 'test_pg',
    user: 'postgres',
    password: 'password123'
  });

  if (!adapter.pool) {
    throw new Error('FAIL: Adapter connection failed to create pool.');
  }
  console.log('PASS: connect() created pool and completed ping verification query.');

  // Test 2: Name parsing
  console.log('\nTest 2: Testing schema parsing helper...');
  const res1 = adapter._parseTableName('Residents');
  if (res1.schema !== 'public' || res1.tableName !== 'Residents' || res1.fullName !== '"public"."Residents"') {
    throw new Error(`FAIL: Parse failed for "Residents": ${JSON.stringify(res1)}`);
  }

  const res2 = adapter._parseTableName('custom_schema.Residents');
  if (res2.schema !== 'custom_schema' || res2.tableName !== 'Residents' || res2.fullName !== '"custom_schema"."Residents"') {
    throw new Error(`FAIL: Parse failed for "custom_schema.Residents": ${JSON.stringify(res2)}`);
  }
  console.log('PASS: Table name parsing correctly resolves schemas and formatting.');

  // Test 3: inspectSchema
  console.log('\nTest 3: Testing inspectSchema query generation...');
  queryLog = [];
  queryParamsLog = [];
  mockRows = [
    { column_name: 'id', data_type: 'integer', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', is_nullable: 'YES' }
  ];

  const cols = await adapter.inspectSchema('public.Residents');
  if (cols.length !== 2 || cols[0].column !== 'id' || cols[1].nullable !== true) {
    throw new Error(`FAIL: inspectSchema returned incorrect structures: ${JSON.stringify(cols)}`);
  }

  const expectedInspectQuery = `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = $1 AND table_schema = $2 ORDER BY ordinal_position ASC`;
  if (queryLog[0] !== expectedInspectQuery) {
    throw new Error(`FAIL: Generated query does not match: ${queryLog[0]}`);
  }
  if (queryParamsLog[0][0] !== 'Residents' || queryParamsLog[0][1] !== 'public') {
    throw new Error(`FAIL: Params mismatch: ${JSON.stringify(queryParamsLog[0])}`);
  }
  console.log('PASS: inspectSchema generated correct SQL query and parameters.');

  // Test 4: fetchChangesSinceCheckpoint
  console.log('\nTest 4: Testing fetchChangesSinceCheckpoint delta retrieval...');
  queryLog = [];
  queryParamsLog = [];

  // Setup handler mock queries
  pg.Pool.prototype.query = async function(queryText, params = []) {
    const q = queryText.trim().replace(/\s+/g, ' ');
    queryLog.push(q);
    queryParamsLog.push(params);

    if (q.includes('pg_index')) {
      return { rows: [{ column_name: 'id' }] }; // Primary key is 'id'
    }
    if (q.includes('COALESCE(max(xmin::text::bigint)')) {
      return { rows: [{ max_val: 1000 }] }; // Max xmin is 1000
    }
    if (q.includes('xmin::text::bigint > $1')) {
      return {
        rows: [
          { row_tx_id: '1005', id: 101, name: 'Alice', age: 25 },
          { row_tx_id: '1012', id: 102, name: 'Bob', age: 30 }
        ]
      };
    }
    return { rows: [] };
  };

  // 4a. Checkpoint null initialization
  console.log('4a. Running with null checkpoint (should establish max_val baseline)...');
  const syncResult1 = await adapter.fetchChangesSinceCheckpoint('public.Residents', null);
  
  if (syncResult1.nextCheckpointValue !== 1012) {
    throw new Error(`FAIL: Next checkpoint should be 1012, got ${syncResult1.nextCheckpointValue}`);
  }
  if (syncResult1.deltas.length !== 2 || syncResult1.deltas[0].id !== 101 || syncResult1.deltas[1].payload.name !== 'Bob') {
    throw new Error(`FAIL: Deltas returned incorrectly: ${JSON.stringify(syncResult1.deltas)}`);
  }
  const initQuery = queryLog.find(q => q.includes('COALESCE(max(xmin::text::bigint)'));
  if (!initQuery) {
    throw new Error('FAIL: Initialization baseline query not triggered.');
  }

  // 4b. Checkpoint value tracking
  console.log('4b. Running with active checkpoint...');
  queryLog = [];
  queryParamsLog = [];
  const syncResult2 = await adapter.fetchChangesSinceCheckpoint('public.Residents', 1005);
  
  if (queryParamsLog.find(p => p.includes(1005)) === undefined) {
    throw new Error('FAIL: Active checkpoint value not passed to query filter parameter.');
  }
  console.log('PASS: fetchChangesSinceCheckpoint handles baseline discovery, PK query, and xmin bounds filtering.');

  // Test 5: applyIncomingMutations target writes
  console.log('\nTest 5: Testing applyIncomingMutations transactional upserts...');
  queryLog = [];
  queryParamsLog = [];

  const mutations = [
    { operation: 'I', id: 201, payload: { name: 'Bob', age: 30 } },
    { operation: 'D', id: 202, payload: null }
  ];

  const writeResult = await adapter.applyIncomingMutations('public.Residents', mutations);
  
  if (writeResult.recordsAffected !== 2 || writeResult.success !== true) {
    throw new Error('FAIL: Apply mutations reports write failure.');
  }

  const beginIdx = queryLog.indexOf('BEGIN');
  const commitIdx = queryLog.indexOf('COMMIT');
  if (beginIdx === -1 || commitIdx === -1 || beginIdx > commitIdx) {
    throw new Error('FAIL: Transaction not wrapped with BEGIN/COMMIT sequence.');
  }

  // Check delete query syntax
  const deleteQuery = queryLog.find(q => q.includes('DELETE FROM'));
  if (!deleteQuery.includes('DELETE FROM "public"."Residents" WHERE "id" = $1')) {
    throw new Error(`FAIL: Incorrect delete query generated: ${deleteQuery}`);
  }

  // Check upsert query syntax
  const upsertQuery = queryLog.find(q => q.includes('ON CONFLICT'));
  if (!upsertQuery.includes('INSERT INTO "public"."Residents" ("id", "name", "age") VALUES ($1, $2, $3) ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "age" = EXCLUDED."age"')) {
    throw new Error(`FAIL: Incorrect upsert query generated: ${upsertQuery}`);
  }

  console.log('PASS: applyIncomingMutations correctly executed native ON CONFLICT DO UPDATE upserts and parameterized deletes within transaction blocks.');

  await adapter.disconnect();

  // Restore
  pg.Pool = originalPool;
  console.log('\n--- ALL POSTGRES ADAPTER UNIT TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
