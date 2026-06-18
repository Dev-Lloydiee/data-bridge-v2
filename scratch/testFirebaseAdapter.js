import admin from 'firebase-admin';
import { FirebaseAdapter } from '../src/main/adapters/firebaseAdapter.js';

async function runTests() {
  console.log('--- STARTING UNIFIED FIREBASE ADAPTER UNIT TESTS (MOCKED) ---');

  let firestoreBatchCommitLog = [];
  let rtdbUpdateLog = [];
  let firestoreSnapshotCallbacks = {};
  let rtdbListenerCallbacks = {};

  const mockServiceAccount = {
    type: 'service_account',
    project_id: 'test-project',
    private_key_id: 'abcd1234',
    private_key: '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n',
    client_email: 'firebase-adminsdk@test-project.iam.gserviceaccount.com'
  };

  // Mock firebaseAdmin Object
  const MockFirebaseAdmin = {
    credential: {
      cert: (certObj) => {
        console.log('Mocked credential.cert initialized with email:', certObj.client_email);
        return { cert: true };
      }
    },
    initializeApp: (options, name) => {
      console.log('Mocked initializeApp called with name:', name);
      return {
        delete: async () => console.log(`Mocked delete app instance: ${name}`)
      };
    },
    firestore: (app) => {
      return {
        listCollections: async () => ['residents'],
        collection: (collectionName) => {
          return {
            doc: (docId) => {
              return { id: docId, path: `${collectionName}/${docId}` };
            },
            limit: (num) => {
              return {
                get: async () => {
                  return {
                    empty: false,
                    docs: [
                      {
                        data: () => ({
                          personal: { firstName: 'John', lastName: 'Doe' },
                          active: true,
                          updatedAt: { constructor: { name: 'Timestamp' } }
                        })
                      }
                    ]
                  };
                }
              };
            },
            where: (field, op, value) => {
              return {
                onSnapshot: (successCallback, errorCallback) => {
                  console.log(`Mocked onSnapshot listener set on Firestore field: ${field} ${op}`);
                  firestoreSnapshotCallbacks['change'] = successCallback;
                  return () => console.log('Mocked onSnapshot unsubscribe called.');
                }
              };
            }
          };
        },
        batch: () => {
          return {
            set: (docRef, payload, options) => {
              firestoreBatchCommitLog.push({ op: 'SET', path: docRef.path, payload, options });
            },
            delete: (docRef) => {
              firestoreBatchCommitLog.push({ op: 'DELETE', path: docRef.path });
            },
            commit: async () => {
              console.log('Mocked Firestore WriteBatch committed.');
            }
          };
        }
      };
    },
    database: (app) => {
      return {
        ref: (path) => {
          if (path === '.info/connected') {
            return {
              once: async (event) => {
                return { val: () => true };
              }
            };
          }
          return {
            limitToFirst: (num) => {
              return {
                once: async (event) => {
                  return {
                    exists: () => true,
                    val: () => ({
                      rtdbId101: {
                        name: 'Alice',
                        age: 25,
                        updatedAt: 1770000000000
                      }
                    })
                  };
                }
              };
            },
            orderByChild: (field) => {
              return {
                startAt: (val) => {
                  return {
                    on: (event, callback) => {
                      rtdbListenerCallbacks[event] = callback;
                    },
                    off: (event, callback) => {
                      console.log(`Mocked RTDB Listener off called for event: ${event}`);
                      delete rtdbListenerCallbacks[event];
                    }
                  };
                }
              };
            },
            update: async (updates) => {
              rtdbUpdateLog.push(updates);
              return { success: true };
            }
          };
        }
      };
    }
  };

  // ==================== TEST SUITE ====================

  // --- SUB-TEST BLOCK A: FIRESTORE MODE ---
  console.log('\n--- PART A: FIRESTORE MODE ---');
  const firestoreAdapter = new FirebaseAdapter({ firebaseAdmin: MockFirebaseAdmin });

  // Test A1: Connect
  console.log('Test A1: Testing Firestore Connect Lifecycle...');
  await firestoreAdapter.connect({
    dbType: 'firestore',
    serviceAccount: mockServiceAccount
  });
  if (firestoreAdapter.dbType !== 'firestore' || !firestoreAdapter.db) {
    throw new Error('FAIL: Firestore connect failed.');
  }
  console.log('PASS: connect() successfully instantiated Firestore DB.');

  // Test A2: inspectSchema
  console.log('\nTest A2: Testing Firestore Schema Introspection...');
  const firestoreSchema = await firestoreAdapter.inspectSchema('residents');
  console.log('Firestore Schema:', firestoreSchema);
  if (firestoreSchema.length !== 4 || firestoreSchema[0].column !== 'personal.firstName') {
    throw new Error('FAIL: Firestore schema flattener output incorrect.');
  }
  console.log('PASS: inspectSchema correctly flattened nested variables.');

  // Test A3: fetchChangesSinceCheckpoint
  console.log('\nTest A3: Testing Firestore event-to-pull queue...');
  await firestoreAdapter.fetchChangesSinceCheckpoint('residents', 1000000);

  if (!firestoreSnapshotCallbacks.change) {
    throw new Error('FAIL: Firestore snapshot listener not active.');
  }

  // Push mock mutations
  firestoreSnapshotCallbacks.change({
    docChanges: () => [
      {
        type: 'added',
        doc: {
          id: 'doc101',
          data: () => ({ name: 'John', updatedAt: { toMillis: () => 2000000 } })
        }
      },
      {
        type: 'removed',
        doc: {
          id: 'doc102',
          data: () => ({})
        }
      }
    ]
  });

  const firestoreDeltas = await firestoreAdapter.fetchChangesSinceCheckpoint('residents', 1000000);
  console.log('Firestore deltas:', firestoreDeltas.deltas);
  if (firestoreDeltas.deltas.length !== 2 || firestoreDeltas.deltas[0].operation !== 'I' || firestoreDeltas.deltas[1].operation !== 'D') {
    throw new Error('FAIL: Mapped deltas mismatch.');
  }
  if (firestoreDeltas.nextCheckpointValue !== 2000000) {
    throw new Error(`FAIL: Mismatched checkpoint watermark: ${firestoreDeltas.nextCheckpointValue}`);
  }
  console.log('PASS: fetchChangesSinceCheckpoint mapped Firestore snapshot operations successfully.');

  // Test A4: applyIncomingMutations
  console.log('\nTest A4: Testing Firestore applyIncomingMutations WriteBatch...');
  firestoreBatchCommitLog = [];
  const firestoreMutations = [
    { operation: 'I', id: 'doc201', payload: { name: 'Bob' } },
    { operation: 'D', id: 'doc202', payload: null }
  ];
  await firestoreAdapter.applyIncomingMutations('residents', firestoreMutations);
  
  if (firestoreBatchCommitLog.length !== 2) {
    throw new Error('FAIL: WriteBatch operation count mismatch.');
  }
  if (firestoreBatchCommitLog[0].op !== 'SET' || firestoreBatchCommitLog[1].op !== 'DELETE') {
    throw new Error('FAIL: WriteBatch operations incorrect.');
  }
  console.log('PASS: applyIncomingMutations successfully executed Firestore transactional batch commits.');
  await firestoreAdapter.disconnect();


  // --- SUB-TEST BLOCK B: FIREBASE RTDB MODE ---
  console.log('\n--- PART B: FIREBASE RTDB MODE ---');
  const rtdbAdapter = new FirebaseAdapter({ firebaseAdmin: MockFirebaseAdmin });

  // Test B1: Connect
  console.log('Test B1: Testing RTDB Connect Lifecycle...');
  await rtdbAdapter.connect({
    dbType: 'firebase_rtdb',
    serviceAccount: mockServiceAccount,
    databaseURL: 'https://test-project.firebaseio.com'
  });
  if (rtdbAdapter.dbType !== 'firebase_rtdb' || !rtdbAdapter.rtdb) {
    throw new Error('FAIL: RTDB connect failed.');
  }
  console.log('PASS: connect() successfully instantiated RTDB.');

  // Test B2: inspectSchema
  console.log('\nTest B2: Testing RTDB Schema Introspection...');
  const rtdbSchema = await rtdbAdapter.inspectSchema('residents');
  console.log('RTDB Schema:', rtdbSchema);
  if (rtdbSchema.length !== 3 || rtdbSchema[0].column !== 'name') {
    throw new Error('FAIL: RTDB schema flattener output incorrect.');
  }
  console.log('PASS: inspectSchema correctly flattened child schema data.');

  // Test B3: fetchChangesSinceCheckpoint
  console.log('\nTest B3: Testing RTDB child listeners queue...');
  await rtdbAdapter.fetchChangesSinceCheckpoint('residents', 1770000000000);

  if (!rtdbListenerCallbacks.child_added || !rtdbListenerCallbacks.child_removed) {
    throw new Error('FAIL: RTDB child listeners not registered.');
  }

  // Push mock RTDB updates
  rtdbListenerCallbacks.child_added({
    key: 'rtdb101',
    val: () => ({ name: 'Alice', updatedAt: 1770000005000 })
  });
  rtdbListenerCallbacks.child_removed({
    key: 'rtdb102',
    val: () => ({})
  });

  const rtdbDeltas = await rtdbAdapter.fetchChangesSinceCheckpoint('residents', 1770000000000);
  console.log('RTDB Deltas:', rtdbDeltas.deltas);
  if (rtdbDeltas.deltas.length !== 2 || rtdbDeltas.deltas[0].operation !== 'I' || rtdbDeltas.deltas[1].operation !== 'D') {
    throw new Error('FAIL: Mapped RTDB deltas mismatch.');
  }
  if (rtdbDeltas.nextCheckpointValue !== 1770000005000) {
    throw new Error('FAIL: Mismatched RTDB next checkpoint watermark.');
  }
  console.log('PASS: fetchChangesSinceCheckpoint successfully processed RTDB child events.');

  // Test B4: applyIncomingMutations
  console.log('\nTest B4: Testing RTDB applyIncomingMutations multi-path update...');
  rtdbUpdateLog = [];
  const rtdbMutations = [
    { operation: 'I', id: 'rtdb201', payload: { name: 'Bob' } },
    { operation: 'D', id: 'rtdb202', payload: null }
  ];
  await rtdbAdapter.applyIncomingMutations('residents', rtdbMutations);

  const updates = rtdbUpdateLog[0];
  console.log('RTDB update payload:', updates);
  if (updates['/residents/rtdb201'].name !== 'Bob' || updates['/residents/rtdb202'] !== null) {
    throw new Error('FAIL: Generated RTDB update payload is incorrect.');
  }
  console.log('PASS: applyIncomingMutations successfully executed RTDB atomic multi-path updates.');

  await rtdbAdapter.disconnect();

  console.log('\n--- ALL UNIFIED FIREBASE ADAPTER UNIT TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
