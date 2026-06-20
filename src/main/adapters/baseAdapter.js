/**
 * @interface BaseDatabaseAdapter
 * Base abstract interface class representing the operational contract
 * configuration and structural logic for all target databases.
 * Every source and target database adapter must extend this class.
 */
export class BaseDatabaseAdapter {
  /**
   * Establish functional client database connection pools safely.
   * @param {object} connectionConfig - Connection settings metadata block.
   * @returns {Promise<boolean>} Resolves to true if connection was successful.
   */
  async connect(connectionConfig) {
    throw new Error('Method connect() must be explicitly implemented by subclass.');
  }

  /**
   * Terminate active client engine instance connections.
   * @returns {Promise<void>}
   */
  async disconnect() {
    throw new Error('Method disconnect() must be explicitly implemented by subclass.');
  }

  /**
   * List all entities (tables or collections) within the active database connection.
   * @returns {Promise<Array<string>>} Resolves to list of entity names.
   */
  async listEntities() {
    throw new Error('Method listEntities() must be explicitly implemented by subclass.');
  }

  /**
   * Introspects structural elements (Columns or fields attributes catalog maps).
   * @param {string} targetTargetEntity - Table name context or collection name string.
   * @returns {Promise<Array<object>>} Resolves to list of column/field metadata.
   */
  async inspectSchema(targetTargetEntity) {
    throw new Error('Method inspectSchema() must be explicitly implemented by subclass.');
  }

  /**
   * Fetches internal change delta datasets based strictly on external system checkpoints.
   * @param {string} targetEntity - Target entity target catalog namespace context.
   * @param {string|number|object} checkpointValue - The current tracking state baseline marker.
   * @returns {Promise<{ deltas: Array<object>, nextCheckpointValue: string|number|object }> }
   */
  async fetchChangesSinceCheckpoint(targetEntity, checkpointValue) {
    throw new Error('Method fetchChangesSinceCheckpoint() must be explicitly implemented by subclass.');
  }

  /**
   * Writes incoming batch operation change arrays securely into target locations.
   * @param {string} targetEntity - Context table name or collection destination string.
   * @param {Array<object>} transformedPayloadBatch - Transformed uniform tracking arrays.
   * @param {object} configurationRules - Operational parameters mapping rules array.
   * @returns {Promise<object>} Resolves to write confirmation metadata (records affected, etc).
   */
  async applyIncomingMutations(targetEntity, transformedPayloadBatch, configurationRules) {
    throw new Error('Method applyIncomingMutations() must be explicitly implemented by subclass.');
  }
}
