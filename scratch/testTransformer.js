import { MappingTransformer } from '../src/main/transformer/mappingTransformer.js';
import { soundex, autoMatchSchemas } from '../src/main/transformer/autoMatcher.js';

async function runTests() {
  console.log('--- STARTING DYNAMIC MAPPING TRANSFORMER & AUTO-MATCHER TESTS ---');

  // Test 1: setNestedValue and getNestedValue basics
  console.log('\nTest 1: Testing nested object manipulation...');
  const obj = {};
  MappingTransformer.setNestedValue(obj, 'personalInfo.firstName', 'John');
  MappingTransformer.setNestedValue(obj, 'personalInfo.lastName', 'Doe');
  MappingTransformer.setNestedValue(obj, 'contact.email', 'john@example.com');
  MappingTransformer.setNestedValue(obj, 'age', 30);

  console.log('Assembled Object:', JSON.stringify(obj, null, 2));

  if (obj.personalInfo.firstName !== 'John' || obj.personalInfo.lastName !== 'Doe') {
    throw new Error('FAIL: setNestedValue failed to set nested path values.');
  }
  if (obj.contact.email !== 'john@example.com' || obj.age !== 30) {
    throw new Error('FAIL: setNestedValue failed on sibling / top-level keys.');
  }

  const resolvedFirstName = MappingTransformer.getNestedValue(obj, 'personalInfo.firstName');
  const resolvedEmail = MappingTransformer.getNestedValue(obj, 'contact.email');
  const resolvedMissing = MappingTransformer.getNestedValue(obj, 'missing.key.deep');

  if (resolvedFirstName !== 'John' || resolvedEmail !== 'john@example.com' || resolvedMissing !== undefined) {
    throw new Error('FAIL: getNestedValue failed to retrieve nested path values.');
  }
  console.log('PASS: setNestedValue and getNestedValue executed perfectly.');

  // Test 2: transformDelta: local-to-cloud (relational to nested JSON)
  console.log('\nTest 2: Testing transformDelta (local-to-cloud)...');
  const localDelta = {
    operation: 'U',
    id: 101,
    payload: {
      ID: 101,
      FirstName: 'Alice',
      LastName: 'Smith',
      Age: 25
    }
  };

  const mappingRules = [
    { localField: 'ID', cloudField: 'memberId' },
    { localField: 'FirstName', cloudField: 'profile.name.first' },
    { localField: 'LastName', cloudField: 'profile.name.last' },
    { localField: 'Age', cloudField: 'profile.age' }
  ];

  const cloudDelta = MappingTransformer.transformDelta(localDelta, mappingRules, 'local-to-cloud', 'ID');
  console.log('Transformed Cloud Delta:', JSON.stringify(cloudDelta, null, 2));

  if (cloudDelta.id !== 101) {
    throw new Error(`FAIL: Mapped target ID mismatch (expected 101, got ${cloudDelta.id}).`);
  }
  if (cloudDelta.payload.memberId !== 101) {
    throw new Error('FAIL: Mapped payload missing top level ID key.');
  }
  if (cloudDelta.payload.profile.name.first !== 'Alice' || cloudDelta.payload.profile.name.last !== 'Smith') {
    throw new Error('FAIL: Mapped payload missing nested name fields.');
  }
  console.log('PASS: Relational flat row transformed to nested cloud document successfully.');

  // Test 3: transformDelta: cloud-to-local (nested JSON to relational flat row)
  console.log('\nTest 3: Testing transformDelta (cloud-to-local)...');
  const cloudSourceDelta = {
    operation: 'I',
    id: 'mongo-id-123',
    payload: {
      memberId: 202,
      profile: {
        name: {
          first: 'Bob',
          last: 'Jones'
        },
        age: 40
      }
    }
  };

  const localTargetDelta = MappingTransformer.transformDelta(cloudSourceDelta, mappingRules, 'cloud-to-local', 'ID');
  console.log('Transformed Local Delta:', JSON.stringify(localTargetDelta, null, 2));

  if (localTargetDelta.id !== 202) {
    throw new Error(`FAIL: Mapped target ID mismatch (expected 202, got ${localTargetDelta.id}).`);
  }
  if (localTargetDelta.payload.ID !== 202 || localTargetDelta.payload.FirstName !== 'Bob' || localTargetDelta.payload.LastName !== 'Jones' || localTargetDelta.payload.Age !== 40) {
    throw new Error('FAIL: Flat local payload structure mismatch.');
  }
  console.log('PASS: Nested cloud document flattened and mapped to relational row successfully.');

  // Test 4: transformDelta: Delete operation handling
  console.log('\nTest 4: Testing transformDelta deletions...');
  const deleteDelta = {
    operation: 'D',
    id: 101,
    payload: null
  };

  const mappedDelete = MappingTransformer.transformDelta(deleteDelta, mappingRules, 'local-to-cloud', 'ID');
  if (mappedDelete.operation !== 'D' || mappedDelete.id !== 101 || mappedDelete.payload !== null) {
    throw new Error('FAIL: Deletion delta mapping failed.');
  }
  console.log('PASS: Deletion mappings bypass payloads correctly.');

  // Test 5: Soundex utility
  console.log('\nTest 5: Testing Soundex phonetic coding...');
  const soundexTests = [
    { word: 'Robert', code: 'R163' },
    { word: 'Rupert', code: 'R163' },
    { word: 'Rubin', code: 'R150' },
    { word: 'Ashcraft', code: 'A261' },
    { word: 'Tymczak', code: 'T522' },
    { word: 'Honeyman', code: 'H555' }
  ];

  for (const t of soundexTests) {
    const res = soundex(t.word);
    if (res !== t.code) {
      throw new Error(`FAIL: Soundex code for "${t.word}" expected "${t.code}", got "${res}".`);
    }
    console.log(`PASS: soundex("${t.word}") -> ${res}`);
  }

  // Test 6: autoMatchSchemas
  console.log('\nTest 6: Testing autoMatchSchemas matching...');
  const localCols = ['ID', 'FirstName', 'LastName', 'Age', 'EmailAddress'];
  const cloudPaths = ['_id', 'personalInfo.firstName', 'personalInfo.lastName', 'details.age', 'contactInfo.emailAddress'];

  const autoMatched = autoMatchSchemas(localCols, cloudPaths);
  console.log('Auto-Matched Schema Rules:', JSON.stringify(autoMatched, null, 2));

  if (autoMatched.length !== 5) {
    throw new Error(`FAIL: Expected 5 auto-matched fields, got ${autoMatched.length}.`);
  }

  const ageMatch = autoMatched.find(m => m.localField === 'Age');
  if (!ageMatch || ageMatch.cloudField !== 'details.age') {
    throw new Error('FAIL: Mapped fields do not match phonetic leaf names.');
  }

  console.log('PASS: autoMatchSchemas mapped all fields correctly.');

  console.log('\n--- ALL TRANSFORMER AND AUTO-MATCHER TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
