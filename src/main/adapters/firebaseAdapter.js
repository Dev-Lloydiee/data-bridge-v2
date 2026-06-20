import admin from 'firebase-admin';
import { BaseDatabaseAdapter } from './baseAdapter.js';

/**
 * FirebaseAdapter implements the BaseDatabaseAdapter for Firebase.
 * Supports both Google Cloud Firestore ('firestore') and Firebase Real-time Database ('firebase_rtdb').
 */
export class FirebaseAdapter extends BaseDatabaseAdapter {
  constructor(options = {}) {
    super();
    this.admin = options.firebaseAdmin || admin;
    this.app = null;
    this.db = null;       // Firestore instance
    this.rtdb = null;     // Real-time Database instance
    this.dbType = null;   // 'firestore' | 'firebase_rtdb'
    this.activeListeners = new Map();
    this.queuedDeltas = new Map();
  }

  /**
   * Connects to Firebase using connection configurations.
   */
  async connect(connectionConfig) {
    try {
      if (this.app) {
        await this.disconnect();
      }

      const dbType = connectionConfig.dbType || 'firestore';
      console.log(`[FirebaseAdapter] Connecting to Firebase service: ${dbType}...`);

      const appName = connectionConfig.appName || `firebase_app_${Date.now()}`;
      const credential = this.admin.credential.cert(connectionConfig.serviceAccount);

      this.app = this.admin.initializeApp({
        credential,
        databaseURL: connectionConfig.databaseURL
      }, appName);

      this.dbType = dbType;

      if (dbType === 'firestore') {
        this.db = this.admin.firestore(this.app);
        // Quick connection validation ping
        await this.db.listCollections();
      } else if (dbType === 'firebase_rtdb') {
        this.rtdb = this.admin.database(this.app);
        // Quick connection validation ping
        await this.rtdb.ref('.info/connected').once('value');
      } else {
        throw new Error(`[FirebaseAdapter] Invalid dbType specified: ${dbType}`);
      }

      console.log(`[FirebaseAdapter] Connected successfully.`);
      return true;
    } catch (error) {
      console.error('[FirebaseAdapter] Connection failed:', error);
      throw error;
    }
  }

  /**
   * Cleanly closes connection scopes and active snapshot listeners.
   */
  async disconnect() {
    // 1. Unsubscribe all active listeners
    for (const [entity, unsubscribe] of this.activeListeners.entries()) {
      try {
        if (typeof unsubscribe === 'function') {
          unsubscribe(); // Firestore
        } else if (unsubscribe && typeof unsubscribe.off === 'function') {
          unsubscribe.off(); // Real-time Database
        }
        console.log(`[FirebaseAdapter] Unsubscribed listener for ${entity}.`);
      } catch (error) {
        console.error(`[FirebaseAdapter] Error unsubscribing listener for ${entity}:`, error);
      }
    }
    this.activeListeners.clear();
    this.queuedDeltas.clear();

    // 2. Delete Firebase app instance
    if (this.app) {
      try {
        await this.app.delete();
        console.log('[FirebaseAdapter] Firebase app deleted.');
      } catch (error) {
        console.error('[FirebaseAdapter] Error deleting Firebase app:', error);
      } finally {
        this.app = null;
        this.db = null;
        this.rtdb = null;
        this.dbType = null;
      }
    }
  }

  /**
   * Helper to recursively flatten BSON/JSON object branches into dot-notation.
   */
  _flattenObject(obj, prefix = '') {
    return Object.keys(obj).reduce((acc, key) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const value = obj[key];

      if (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        !(value instanceof Date) &&
        !(value.constructor && (value.constructor.name === 'Timestamp' || value.constructor.name === 'DocumentReference'))
      ) {
        Object.assign(acc, this._flattenObject(value, fullKey));
      } else {
        let typeStr = typeof value;
        if (value === null) typeStr = 'null';
        else if (Array.isArray(value)) typeStr = 'array';
        else if (value instanceof Date || (value.constructor && value.constructor.name === 'Timestamp')) typeStr = 'date';
        
        acc[fullKey] = typeStr;
      }
      return acc;
    }, {});
  }

  /**
   * List all entities (collections or root keys) in the Firebase service.
   */
  async listEntities() {
    if (!this.app) throw new Error('[FirebaseAdapter] Not connected.');
    try {
      if (this.dbType === 'firestore') {
        const collections = await this.db.listCollections();
        return collections.map(c => c.id).sort();
      } else if (this.dbType === 'firebase_rtdb') {
        try {
          const snapshot = await this.rtdb.ref('/').limitToFirst(100).once('value');
          const val = snapshot.val();
          return val ? Object.keys(val).sort() : [];
        } catch (e) {
          console.warn('[FirebaseAdapter] RTDB list collections failed (probably too large):', e);
          return [];
        }
      }
      return [];
    } catch (error) {
      console.error('[FirebaseAdapter] Failed to list entities:', error);
      throw error;
    }
  }

  /**
   * Introspects database structures by scanning first available collection node.
   */
  async inspectSchema(targetTargetEntity) {
    if (!this.app) throw new Error('[FirebaseAdapter] Not connected.');

    try {
      let sample = null;

      if (this.dbType === 'firestore') {
        const snapshot = await this.db.collection(targetTargetEntity).limit(1).get();
        if (!snapshot.empty) {
          sample = snapshot.docs[0].data();
        }
      } else if (this.dbType === 'firebase_rtdb') {
        const snapshot = await this.rtdb.ref(targetTargetEntity).limitToFirst(1).once('value');
        if (snapshot.exists()) {
          const val = snapshot.val();
          const firstKey = Object.keys(val)[0];
          sample = val[firstKey];
        }
      }

      if (!sample) return [];

      const flatSchema = this._flattenObject(sample);
      return Object.keys(flatSchema).map(k => ({
        column: k,
        type: flatSchema[k],
        nullable: true
      }));
    } catch (error) {
      console.error(`[FirebaseAdapter] Schema inspection failed for ${targetTargetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Bridges real-time snapshot sockets to pull-based delta synchronization checks.
   */
  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    if (!this.app) throw new Error('[FirebaseAdapter] Not connected.');

    // 1. Setup subscription listeners if not active
    if (!this.activeListeners.has(targetEntity)) {
      const queue = [];
      this.queuedDeltas.set(targetEntity, queue);

      let lastCheckpointTime = checkpointValue !== null && checkpointValue !== undefined ? Number(checkpointValue) : null;

      if (this.dbType === 'firestore') {
        let query = this.db.collection(targetEntity);
        if (lastCheckpointTime) {
          query = query.where('updatedAt', '>', new Date(lastCheckpointTime));
        }

        console.log(`[FirebaseAdapter] Listening to Firestore snapshots for: ${targetEntity}`);
        const unsubscribe = query.onSnapshot((snapshot) => {
          snapshot.docChanges().forEach((change) => {
            const docId = change.doc.id;
            const data = change.doc.data();
            const changeType = change.type; // 'added' | 'modified' | 'removed'

            let op = 'U';
            if (changeType === 'added') op = 'I';
            else if (changeType === 'removed') op = 'D';

            // Resolve watermark timestamp
            let time = lastCheckpointTime || Date.now();
            if (data.updatedAt) {
              time = data.updatedAt.toMillis ? data.updatedAt.toMillis() : new Date(data.updatedAt).getTime();
            }

            queue.push({
              operation: op,
              id: docId,
              payload: op === 'D' ? null : data,
              checkpointTime: time
            });
          });
        }, (error) => {
          console.error(`[FirebaseAdapter] Firestore listener error for ${targetEntity}:`, error);
          this.activeListeners.delete(targetEntity);
        });

        this.activeListeners.set(targetEntity, unsubscribe);

      } else if (this.dbType === 'firebase_rtdb') {
        const ref = this.rtdb.ref(targetEntity);
        let query = ref;
        if (lastCheckpointTime) {
          query = ref.orderByChild('updatedAt').startAt(lastCheckpointTime + 1);
        }

        console.log(`[FirebaseAdapter] Listening to Firebase RTDB child events for: ${targetEntity}`);

        const onChildAdded = (snapshot) => {
          const data = snapshot.val();
          const time = data.updatedAt || Date.now();
          // Skip if query startAt includes equal timestamp
          if (lastCheckpointTime && time <= lastCheckpointTime) return;

          queue.push({
            operation: 'I',
            id: snapshot.key,
            payload: data,
            checkpointTime: time
          });
        };

        const onChildChanged = (snapshot) => {
          const data = snapshot.val();
          const time = data.updatedAt || Date.now();
          queue.push({
            operation: 'U',
            id: snapshot.key,
            payload: data,
            checkpointTime: time
          });
        };

        const onChildRemoved = (snapshot) => {
          queue.push({
            operation: 'D',
            id: snapshot.key,
            payload: null,
            checkpointTime: lastCheckpointTime || Date.now()
          });
        };

        query.on('child_added', onChildAdded);
        query.on('child_changed', onChildChanged);
        query.on('child_removed', onChildRemoved);

        const unsubscribe = {
          off: () => {
            query.off('child_added', onChildAdded);
            query.off('child_changed', onChildChanged);
            query.off('child_removed', onChildRemoved);
          }
        };

        this.activeListeners.set(targetEntity, unsubscribe);
      }
    }

    // 2. Drain and return queued deltas
    const queue = this.queuedDeltas.get(targetEntity) || [];
    const deltas = [...queue];
    queue.length = 0; // Clear the queue buffer

    let nextCheckpoint = checkpointValue !== null && checkpointValue !== undefined ? Number(checkpointValue) : 0;
    for (const d of deltas) {
      if (d.checkpointTime > nextCheckpoint) {
        nextCheckpoint = d.checkpointTime;
      }
    }

    const cleanDeltas = deltas.map(({ checkpointTime, ...rest }) => rest);

    return {
      deltas: cleanDeltas,
      nextCheckpointValue: nextCheckpoint
    };
  }

  /**
   * Integrates mutation batch commits (Firestore batch limits of 500 vs RTDB multi-path ref updates).
   */
  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules = {}) {
    if (!this.app) throw new Error('[FirebaseAdapter] Not connected.');

    let affectedCount = 0;

    if (this.dbType === 'firestore') {
      const batchLimit = 500;
      let batch = this.db.batch();
      let opCount = 0;

      for (const item of transformedPayloadBatch) {
        const docRef = this.db.collection(targetEntity).doc(item.id);

        if (item.operation === 'D') {
          batch.delete(docRef);
        } else {
          batch.set(docRef, item.payload, { merge: true });
        }

        opCount++;
        affectedCount++;

        if (opCount === batchLimit) {
          await batch.commit();
          batch = this.db.batch();
          opCount = 0;
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }

    } else if (this.dbType === 'firebase_rtdb') {
      const updates = {};
      for (const item of transformedPayloadBatch) {
        const path = `/${targetEntity}/${item.id}`;
        if (item.operation === 'D') {
          updates[path] = null;
        } else {
          updates[path] = item.payload;
        }
        affectedCount++;
      }

      if (Object.keys(updates).length > 0) {
        await this.rtdb.ref().update(updates);
      }
    }

    return { success: true, recordsAffected: affectedCount };
  }
}
