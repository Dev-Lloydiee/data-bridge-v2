/**
 * Soundex algorithm to generate a 4-character phonetic code for a string.
 * @param {string} str - The string to code.
 * @returns {string} The Soundex code.
 */
export function soundex(str) {
  if (!str) return '';
  const s = str.toUpperCase().replace(/[^A-Z]/g, '');
  if (s.length === 0) return '';

  const firstLetter = s[0];
  const mappings = {
    B: '1', F: '1', P: '1', V: '1',
    C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2',
    D: '3', T: '3',
    L: '4',
    M: '5', N: '5',
    R: '6'
  };

  let code = firstLetter;
  let prevCode = mappings[firstLetter] || '';

  for (let i = 1; i < s.length; i++) {
    const char = s[i];
    const currentCode = mappings[char] || '';
    if (currentCode && currentCode !== prevCode) {
      code += currentCode;
      prevCode = currentCode;
    } else if (!currentCode) {
      // If it's a vowel, reset prevCode so adjacent matching consonants separated by vowels are not merged.
      // (W, H are ignored and do not reset).
      if (['A', 'E', 'I', 'O', 'U', 'Y'].includes(char)) {
        prevCode = '';
      }
    }
  }

  // Pad with trailing zeros or truncate to exactly 4 characters
  return (code + '0000').slice(0, 4);
}

/**
 * Automatically maps relational column names to nested cloud paths by matching leaf attribute Soundex keys.
 * 
 * @param {Array<string>} localColumns - List of local column names (e.g. ['ID', 'LastName'])
 * @param {Array<string>} cloudPaths - List of cloud dot-notation paths (e.g. ['_id', 'personalInfo.lastName'])
 * @returns {Array<object>} List of auto-matched mapping rules: { localField, cloudField }
 */
export function autoMatchSchemas(localColumns, cloudPaths) {
  const mappings = [];
  
  const getLeafName = (path) => {
    const parts = path.split('.');
    return parts[parts.length - 1];
  };

  for (const localCol of localColumns) {
    const localSoundex = soundex(localCol);
    
    // Find a cloud path where the leaf name has the same Soundex code
    const match = cloudPaths.find(cloudPath => {
      const leaf = getLeafName(cloudPath);
      // Skip ID if it does not match base name
      if (localCol.toLowerCase() === 'id' && leaf.toLowerCase() !== 'id' && leaf.toLowerCase() !== '_id') {
        return false;
      }
      return soundex(leaf) === localSoundex;
    });

    if (match) {
      mappings.push({
        localField: localCol,
        cloudField: match
      });
    }
  }

  return mappings;
}
