import mongodb from 'mongodb';
import { MongoAdapter } from '../src/main/adapters/mongoAdapter.js';

async function runTests() {
  console.log('--- STARTING MONGO ADAPTER UNIT TESTS (MOCKED) ---');

  let bulkWriteLog = [];
  let changeStreamCallbacks = {};

  // Mock mongodb classes
  const MockMongoClient = class {
    constructor(uri, options) {
      this.uri = uri;
      this.options = options;
      console.log('Mocked MongoClient initialized with URI:', uri);
    }
    async connect() {
      console.log('Mocked MongoClient connected.');
    }
    async close() {
      console.log('Mocked MongoClient disconnected.');
    }
    db(dbName) {
      return {
        databaseName: dbName,
        command: async (cmd) => {
          console.log('Mocked DB command executed:', cmd);
          return { ok: 1 };
        },
        collection: (colName) => {
          return {
            collectionName: colName,
            findOne: async (query) => {
              // Return complex nested document to test flattening schema inspection
              return {
                _id: '507f1f77bcf86cd799439011',
                name: {
                  first: 'John',
                  last: 'Doe'
                },
                tags: ['admin', 'user'],
                metrics: {
                  sessions: 42,
                  active: true
                },
                createdAt: new Date('2026-06-18T12:00:00Z')
              };
            },
            watch: (pipeline, options) => {
              console.log(`Mocked Change Stream watch opened on collection ${colName} with options:`, options);
              return {
                on: (event, callback) => {
                  changeStreamCallbacks[event] = callback;
                },
                close: async () => {
                  console.log('Mocked Change Stream closed.');
                }
              };
            },
            bulkWrite: async (ops, options) => {
              bulkWriteLog.push({ ops, options });
              return {
                insertedCount: ops.filter(o => o.replaceOne && !o.replaceOne.upsert).length,
                upsertedCount: ops.filter(o => o.replaceOne && o.replaceOne.upsert).length,
                modifiedCount: 0,
                deletedCount: ops.filter(o => o.deleteOne).length
              };
            }
          };
        }
      };
    }
  };

  const adapter = new MongoAdapter({ MongoClient: MockMongoClient });

  // Test 1: Connect lifecycle
  console.log('\nTest 1: Testing Connection Lifecycle...');
  await adapter.connect({
    uri: 'mongodb+srv://admin:secret@cluster.mongodb.net',
    database: 'production'
  });
  
  if (!adapter.client || !adapter.db) {
    throw new Error('FAIL: Connection failed to setup client/db.');
  }
  console.log('PASS: connect() successfully connected and pinged database.');

  // Test 2: inspectSchema key-flattening
  console.log('\nTest 2: Testing schema inspection flattening...');
  const schema = await adapter.inspectSchema('residents');
  
  console.log('Extracted Schema Structure:');
  console.log(schema);

  const expectedColumns = [
    { column: '_id', type: 'string' },
    { column: 'name.first', type: 'string' },
    { column: 'name.last', type: 'string' },
    { column: 'tags', type: 'array' },
    { column: 'metrics.sessions', type: 'number' },
    { column: 'metrics.active', type: 'boolean' },
    { column: 'createdAt', type: 'date' }
  ];

  for (const expected of expectedColumns) {
    const col = schema.find(c => c.column === expected.column);
    if (!col || col.type !== expected.type) {
      throw new Error(`FAIL: Schema mismatch on column ${expected.column}. Expected type "${expected.type}", got "${col ? col.type : 'undefined'}".`);
    }
  }
  console.log('PASS: inspectSchema correctly flattened deep nested JSON variables to dot-notation attributes.');

  // Test 3: fetchChangesSinceCheckpoint
  console.log('\nTest 3: Testing event-to-pull bridge queue...');
  
  // Establish watch stream first
  await adapter.fetchChangesSinceCheckpoint('residents', null);

  if (!changeStreamCallbacks.change) {
    throw new Error('FAIL: Change Stream callback hook was not registered.');
  }

  // Push some change events into our mock stream
  const mockResumeToken1 = { _data: 'resumeToken101' };
  const mockResumeToken2 = { _data: 'resumeToken102' };

  console.log('Streaming mock change stream events...');
  changeStreamCallbacks.change({
    operationType: 'insert',
    documentKey: { _id: '507f1f77bcf86cd799439011' },
    fullDocument: { name: { first: 'Alice' } },
    _id: mockResumeToken1
  });

  changeStreamCallbacks.change({
    operationType: 'delete',
    documentKey: { _id: '507f1f77bcf86cd799439012' },
    _id: mockResumeToken2
  });

  // Pull modifications
  const syncResult = await adapter.fetchChangesSinceCheckpoint('residents', null);
  
  console.log('Fetched Deltas:', syncResult.deltas);
  console.log('Next Checkpoint:', syncResult.nextCheckpointValue);

  if (syncResult.deltas.length !== 2) {
    throw new Error(`FAIL: Pulled changes count mismatch (expected 2, got ${syncResult.deltas.length}).`);
  }
  if (syncResult.deltas[0].operation !== 'I' || syncResult.deltas[1].operation !== 'D') {
    throw new Error('FAIL: Mapped operations types are incorrect.');
  }
  if (syncResult.nextCheckpointValue !== JSON.stringify(mockResumeToken2)) {
    throw new Error('FAIL: Resume token failed to serialize to latest observed watermark.');
  }
  console.log('PASS: fetchChangesSinceCheckpoint successfully buffered events, mapped operations, and output watermarks.');

  // Test 4: applyIncomingMutations bulk commits
  console.log('\nTest 4: Testing applyIncomingMutations bulkWrite...');
  bulkWriteLog = [];

  const mutations = [
    { operation: 'I', id: '507f1f77bcf86cd799439099', payload: { name: 'Bob', age: 30 } },
    { operation: 'D', id: '507f1f77bcf86cd7994390aa', payload: null }
  ];

  const writeResult = await adapter.applyIncomingMutations('residents', mutations);
  
  if (writeResult.recordsAffected !== 2 || writeResult.success !== true) {
    throw new Error('FAIL: bulkWrite reported incorrect commit metrics.');
  }

  const bulkOps = bulkWriteLog[0].ops;
  if (bulkOps.length !== 2) {
    throw new Error('FAIL: Operations batch count mismatch.');
  }

  // Check delete operation structure
  const deleteOp = bulkOps.find(o => o.deleteOne);
  if (!deleteOp || deleteOp.deleteOne.filter._id.toString() !== '507f1f77bcf86cd7994390aa') {
    throw new Error('FAIL: deleteOne bulkWrite operation is incorrect.');
  }

  // Check upsert operation structure
  const replaceOp = bulkOps.find(o => o.replaceOne);
  if (!replaceOp || replaceOp.replaceOne.filter._id.toString() !== '507f1f77bcf86cd799439099' || replaceOp.replaceOne.replacement.name !== 'Bob' || replaceOp.replaceOne.upsert !== true) {
    throw new Error('FAIL: replaceOne bulkWrite operation is incorrect.');
  }

  console.log('PASS: applyIncomingMutations correctly assembled and executed bulkWrite operation batches.');

  await adapter.disconnect();

  console.log('\n--- ALL MONGO ADAPTER UNIT TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
