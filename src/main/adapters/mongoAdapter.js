import mongodb from 'mongodb';
import { BaseDatabaseAdapter } from './baseAdapter.js';

/**
 * MongoAdapter implements the BaseDatabaseAdapter for MongoDB.
 * Utilizes MongoDB Change Streams for real-time delta tracking and bulkWrite for writes.
 */
export class MongoAdapter extends BaseDatabaseAdapter {
  constructor(options = {}) {
    super();
    this.client = null;
    this.db = null;
    this.activeStreams = new Map();
    this.queuedDeltas = new Map();
    this.MongoClientClass = options.MongoClient || mongodb.MongoClient;
  }

  /**
   * Connects to the MongoDB database using connection configurations.
   */
  async connect(connectionConfig) {
    try {
      if (this.client) {
        await this.disconnect();
      }

      console.log(`[MongoAdapter] Connecting to MongoDB instance...`);

      // connectionConfig.uri holds the full mongodb+srv://... connection string
      const uri = connectionConfig.uri || connectionConfig.connectionString || 'mongodb://localhost:27017';
      const dbName = connectionConfig.dbName || connectionConfig.database;

      this.client = new this.MongoClientClass(uri, {
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        ...(connectionConfig.options || {})
      });

      await this.client.connect();
      this.db = this.client.db(dbName);
      
      // Ping check
      await this.db.command({ ping: 1 });
      console.log(`[MongoAdapter] Connected to database: ${dbName}`);
      return true;
    } catch (error) {
      console.error('[MongoAdapter] Connection failed:', error);
      throw error;
    }
  }

  /**
   * Closes the connection pool and active change stream watchers.
   */
  async disconnect() {
    // 1. Close all active watchers
    for (const [entity, stream] of this.activeStreams.entries()) {
      try {
        await stream.close();
        console.log(`[MongoAdapter] Closed Change Stream for ${entity}.`);
      } catch (error) {
        console.error(`[MongoAdapter] Error closing stream for ${entity}:`, error);
      }
    }
    this.activeStreams.clear();
    this.queuedDeltas.clear();

    // 2. Disconnect MongoClient
    if (this.client) {
      try {
        await this.client.close();
        console.log('[MongoAdapter] MongoClient disconnected.');
      } catch (error) {
        console.error('[MongoAdapter] Error closing MongoClient:', error);
      } finally {
        this.client = null;
        this.db = null;
      }
    }
  }

  /**
   * List all user collections in the database.
   */
  async listEntities() {
    if (!this.db) throw new Error('[MongoAdapter] Not connected to database.');
    try {
      const collections = await this.db.listCollections().toArray();
      return collections
        .map(c => c.name)
        .filter(name => !name.startsWith('system.'))
        .sort();
    } catch (error) {
      console.error('[MongoAdapter] Failed to list collections:', error);
      throw error;
    }
  }

  /**
   * Introspects the collection schema by scanning the first document and flattening keys.
   */
  async inspectSchema(targetTargetEntity) {
    if (!this.db) throw new Error('[MongoAdapter] Not connected to database.');

    try {
      const sample = await this.db.collection(targetTargetEntity).findOne({});
      if (!sample) return [];

      // Helper function to recursively flatten nested documents into dot-notation strings
      const flatten = (obj, prefix = '') => {
        return Object.keys(obj).reduce((acc, key) => {
          const fullKey = prefix ? `${prefix}.${key}` : key;
          const value = obj[key];

          if (
            typeof value === 'object' &&
            value !== null &&
            !Array.isArray(value) &&
            !(value instanceof Date) &&
            !(value instanceof RegExp) &&
            !(value.constructor && value.constructor.name === 'ObjectId')
          ) {
            Object.assign(acc, flatten(value, fullKey));
          } else {
            let typeStr = typeof value;
            if (value === null) typeStr = 'null';
            else if (Array.isArray(value)) typeStr = 'array';
            else if (value instanceof Date) typeStr = 'date';
            else if (value.constructor && value.constructor.name === 'ObjectId') typeStr = 'objectId';
            
            acc[fullKey] = typeStr;
          }
          return acc;
        }, {});
      };

      const flatSchema = flatten(sample);
      return Object.keys(flatSchema).map(k => ({
        column: k,
        type: flatSchema[k],
        nullable: true
      }));
    } catch (error) {
      console.error(`[MongoAdapter] Failed to inspect schema for collection ${targetTargetEntity}:`, error);
      throw error;
    }
  }

  /**
   * Bridges event-driven change stream watchers to pull-based delta synchronization checks.
   */
  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    if (!this.db) throw new Error('[MongoAdapter] Not connected to database.');

    // 1. Initialize Change Stream watcher if not already active
    if (!this.activeStreams.has(targetEntity)) {
      const queue = [];
      this.queuedDeltas.set(targetEntity, queue);

      let resumeToken = null;
      if (checkpointValue) {
        try {
          resumeToken = typeof checkpointValue === 'string'
            ? JSON.parse(checkpointValue)
            : checkpointValue;
        } catch (e) {
          resumeToken = checkpointValue; // Fallback
        }
      }

      const options = resumeToken
        ? { resumeAfter: resumeToken }
        : { fullDocument: 'updateLookup' };

      try {
        console.log(`[MongoAdapter] Opening Change Stream for collection: ${targetEntity}`);
        const stream = this.db.collection(targetEntity).watch([], options);

        stream.on('change', (changeEvent) => {
          const operation = changeEvent.operationType; // 'insert' | 'update' | 'replace' | 'delete'
          let op = 'U'; // Default to update
          if (operation === 'insert') op = 'I';
          else if (operation === 'delete') op = 'D';

          const docId = changeEvent.documentKey._id.toString();
          const payload = changeEvent.fullDocument || null;

          queue.push({
            operation: op,
            id: docId,
            payload: op === 'D' ? null : payload,
            resumeToken: changeEvent._id
          });
        });

        stream.on('error', (err) => {
          console.error(`[MongoAdapter] Change Stream error for collection ${targetEntity}:`, err);
          this.activeStreams.delete(targetEntity);
        });

        this.activeStreams.set(targetEntity, stream);
      } catch (error) {
        console.error(`[MongoAdapter] Failed to open Change Stream for collection ${targetEntity}:`, error);
        throw error;
      }
    }

    // 2. Drain all queued mutations
    const queue = this.queuedDeltas.get(targetEntity) || [];
    const deltas = [...queue];
    queue.length = 0; // Clear the queue buffer

    let nextCheckpoint = checkpointValue;
    if (deltas.length > 0) {
      nextCheckpoint = deltas[deltas.length - 1].resumeToken;
    }

    // Map output to clean unified schema format
    const cleanDeltas = deltas.map(({ resumeToken, ...rest }) => rest);

    return {
      deltas: cleanDeltas,
      nextCheckpointValue: nextCheckpoint ? JSON.stringify(nextCheckpoint) : checkpointValue
    };
  }

  /**
   * Performs bulk transactional destination commits inside MongoDB using bulkWrite in batches of 500.
   */
  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules = {}) {
    if (!this.db) throw new Error('[MongoAdapter] Not connected to database.');

    const collection = this.db.collection(targetEntity);
    const operations = [];

    for (const item of transformedPayloadBatch) {
      let docId = item.id;

      // Attempt parsing 24-character hexadecimal ObjectId
      if (typeof docId === 'string' && /^[0-9a-fA-F]{24}$/.test(docId)) {
        try {
          const { ObjectId } = await import('mongodb');
          docId = new ObjectId(docId);
        } catch (err) {
          // Fallback to plain string id
        }
      }

      if (item.operation === 'D') {
        operations.push({
          deleteOne: {
            filter: { _id: docId }
          }
        });
      } else {
        operations.push({
          replaceOne: {
            filter: { _id: docId },
            replacement: { ...item.payload },
            upsert: true
          }
        });
      }
    }

    if (operations.length === 0) {
      return { success: true, recordsAffected: 0 };
    }

    const batchSize = 500;
    let affectedCount = 0;

    try {
      for (let i = 0; i < operations.length; i += batchSize) {
        const batch = operations.slice(i, i + batchSize);
        const result = await collection.bulkWrite(batch, { ordered: false });
        affectedCount += (
          (result.insertedCount || 0) +
          (result.upsertedCount || 0) +
          (result.modifiedCount || 0) +
          (result.deletedCount || 0)
        );
      }

      return { success: true, recordsAffected: affectedCount };
    } catch (error) {
      console.error(`[MongoAdapter] Failed to apply bulk mutations to collection ${targetEntity}:`, error);
      throw error;
    }
  }
}
