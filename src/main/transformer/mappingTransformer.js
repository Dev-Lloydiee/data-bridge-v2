/**
 * MappingTransformer handles data transformations between flat relational row formats
 * and nested cloud document schemas, supporting bidirectional mapping profiles.
 */
export class MappingTransformer {
  /**
   * Recursively sets a nested value on an object using a dot-notation path.
   * e.g., setNestedValue({}, "personalInfo.firstName", "John") -> { personalInfo: { firstName: "John" } }
   * 
   * @param {object} targetObj - Object to mutate.
   * @param {string} dotNotationPath - Dotted path to write.
   * @param {any} value - Value to set.
   * @returns {object} The mutated object.
   */
  static setNestedValue(targetObj, dotNotationPath, value) {
    if (value === undefined) return targetObj;
    const keys = dotNotationPath.split('.');
    const finalKey = keys.pop();

    const operationalCursor = keys.reduce((currentLevel, activeKey) => {
      if (!currentLevel[activeKey] || typeof currentLevel[activeKey] !== 'object') {
        currentLevel[activeKey] = {};
      }
      return currentLevel[activeKey];
    }, targetObj);

    operationalCursor[finalKey] = value;
    return targetObj;
  }

  /**
   * Retrieves a nested value from an object using a dot-notation path.
   * e.g., getNestedValue({ personalInfo: { firstName: "John" } }, "personalInfo.firstName") -> "John"
   * 
   * @param {object} sourceObj - Object to read.
   * @param {string} dotNotationPath - Dotted path to read.
   * @returns {any} The resolved value, or undefined if not found.
   */
  static getNestedValue(sourceObj, dotNotationPath) {
    if (!sourceObj || typeof sourceObj !== 'object') return undefined;
    const keys = dotNotationPath.split('.');
    let current = sourceObj;
    for (const key of keys) {
      if (current === null || current === undefined || typeof current !== 'object') {
        return undefined;
      }
      current = current[key];
    }
    return current;
  }

  /**
   * Transforms a change delta using the provided mapping rules.
   * @param {object} delta - Source change delta: { operation, id, payload }
   * @param {Array<object>} mappingRules - List of { localField, cloudField } mapping rules
   * @param {string} direction - 'local-to-cloud' or 'cloud-to-local'
   * @param {string} localPkCol - The local primary key column name (e.g. 'ID')
   * @returns {object} Transformed delta: { operation, id, payload }
   */
  static transformDelta(delta, mappingRules, direction, localPkCol) {
    const { operation, id, payload } = delta;

    if (operation === 'D') {
      // Deletions have no payload to map, pass-through operation and identity
      return {
        operation: 'D',
        id: id,
        payload: null
      };
    }

    if (!payload) {
      return {
        operation,
        id,
        payload: null
      };
    }

    const transformedPayload = {};

    if (direction === 'local-to-cloud') {
      // Source is local flat object, target is cloud nested object
      for (const rule of mappingRules) {
        const value = payload[rule.localField];
        if (value !== undefined) {
          this.setNestedValue(transformedPayload, rule.cloudField, value);
        }
      }

      // Determine the target document ID.
      // Read value from the mapped pk path if mapping rules map local primary key.
      let targetId = id;
      const pkRule = mappingRules.find(r => r.localField === localPkCol);
      if (pkRule) {
        const val = this.getNestedValue(transformedPayload, pkRule.cloudField);
        if (val !== undefined && val !== null) {
          targetId = val;
        }
      }

      return {
        operation,
        id: targetId,
        payload: transformedPayload
      };
    } else if (direction === 'cloud-to-local') {
      // Source is cloud nested object, target is local flat object
      for (const rule of mappingRules) {
        const value = this.getNestedValue(payload, rule.cloudField);
        if (value !== undefined) {
          transformedPayload[rule.localField] = value;
        }
      }

      // Determine the target primary key row ID
      let targetId = id;
      if (localPkCol && transformedPayload[localPkCol] !== undefined) {
        targetId = transformedPayload[localPkCol];
      }

      return {
        operation,
        id: targetId,
        payload: transformedPayload
      };
    } else {
      throw new Error(`Invalid transformation direction: ${direction}`);
    }
  }
}
