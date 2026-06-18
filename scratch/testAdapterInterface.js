import { BaseDatabaseAdapter } from '../src/main/adapters/baseAdapter.js';

class MockAdapter extends BaseDatabaseAdapter {
  constructor() {
    super();
    this.connected = false;
  }

  async connect(connectionConfig) {
    this.connected = true;
    return true;
  }

  async disconnect() {
    this.connected = false;
  }

  async inspectSchema(targetTargetEntity) {
    return [{ column: 'id', type: 'INT' }, { column: 'name', type: 'VARCHAR' }];
  }

  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    return {
      deltas: [{ id: 1, name: 'John Doe', SYS_CHANGE_OPERATION: 'I' }],
      nextCheckpointValue: 42
    };
  }

  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules) {
    return { success: true, count: transformedPayloadBatch.length };
  }
}

async function runTests() {
  console.log('--- STARTING BASE ADAPTER INTERFACE TESTS ---');

  // Test 1: Base class throws contract errors
  console.log('Test 1: Verifying base class throws on all contract methods...');
  const base = new BaseDatabaseAdapter();

  const methods = [
    { name: 'connect', call: () => base.connect({}) },
    { name: 'disconnect', call: () => base.disconnect() },
    { name: 'inspectSchema', call: () => base.inspectSchema('test') },
    { name: 'fetchChangesSinceCheckpoint', call: () => base.fetchChangesSinceCheckpoint('test', 0) },
    { name: 'applyIncomingMutations', call: () => base.applyIncomingMutations('test', [], {}) }
  ];

  for (const m of methods) {
    try {
      await m.call();
      throw new Error(`FAIL: Method ${m.name}() did not throw an error when called on base class.`);
    } catch (error) {
      if (error.message.includes('must be explicitly implemented by subclass')) {
        console.log(`PASS: ${m.name}() threw expected interface error: ${error.message}`);
      } else {
        throw error;
      }
    }
  }

  // Test 2: Subclass successfully implements contract methods
  console.log('\nTest 2: Verifying mock subclass inheritance and execution...');
  const mock = new MockAdapter();

  if (!(mock instanceof BaseDatabaseAdapter)) {
    throw new Error('FAIL: MockAdapter is not an instance of BaseDatabaseAdapter.');
  }

  const connectResult = await mock.connect({});
  if (connectResult !== true || mock.connected !== true) {
    throw new Error('FAIL: connect() did not run successfully on mock subclass.');
  }
  console.log('PASS: connect() successfully overridden and executed.');

  const schema = await mock.inspectSchema('test');
  if (schema.length !== 2 || schema[0].column !== 'id') {
    throw new Error('FAIL: inspectSchema() returned invalid metadata.');
  }
  console.log('PASS: inspectSchema() successfully overridden and executed.');

  const changes = await mock.fetchChangesSinceCheckpoint('test', 12);
  if (changes.nextCheckpointValue !== 42 || changes.deltas.length !== 1) {
    throw new Error('FAIL: fetchChangesSinceCheckpoint() returned invalid change delta payload.');
  }
  console.log('PASS: fetchChangesSinceCheckpoint() successfully overridden and executed.');

  const writeResult = await mock.applyIncomingMutations('test', [{}, {}], {});
  if (writeResult.success !== true || writeResult.count !== 2) {
    throw new Error('FAIL: applyIncomingMutations() returned invalid sync verification payload.');
  }
  console.log('PASS: applyIncomingMutations() successfully overridden and executed.');

  await mock.disconnect();
  if (mock.connected !== false) {
    throw new Error('FAIL: disconnect() failed to execute cleanly on mock subclass.');
  }
  console.log('PASS: disconnect() successfully overridden and executed.');

  console.log('\n--- ALL BASE ADAPTER INTERFACE TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
