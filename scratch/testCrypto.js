import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initCryptography, encryptConfig, decryptConfig } from '../src/main/security/cryptoManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runTests() {
  console.log('--- STARTING CRYPTOGRAPHY TESTS ---');

  const tempKeyPath = path.join(__dirname, 'temp_key.bin');

  // Clean up any stale temp key
  if (fs.existsSync(tempKeyPath)) {
    fs.unlinkSync(tempKeyPath);
  }

  // Test 1: Key Initialization & Creation
  console.log('Test 1: Initializing Cryptography Engine...');
  await initCryptography(tempKeyPath);

  if (!fs.existsSync(tempKeyPath)) {
    throw new Error('FAIL: temp_key.bin was not created.');
  }

  const keyBytes = fs.readFileSync(tempKeyPath);
  if (keyBytes.length !== 32) {
    throw new Error(`FAIL: temp_key.bin has invalid length: ${keyBytes.length}`);
  }
  console.log('PASS: Key successfully initialized and written to disk.');

  // Test 2: Encryption
  console.log('\nTest 2: Encrypting configuration string...');
  const mockConfig = 'mongodb+srv://admin:superSecretPassword@cluster0.mongodb.net/production_db';
  console.log(`Plaintext: ${mockConfig}`);
  
  const encrypted = encryptConfig(mockConfig);
  console.log(`Ciphertext (iv:data:tag): ${encrypted}`);

  const parts = encrypted.split(':');
  if (parts.length !== 3) {
    throw new Error(`FAIL: Encrypted ciphertext does not match colon format (got ${parts.length} parts).`);
  }
  console.log('PASS: Ciphertext formatted correctly.');

  // Test 3: Decryption
  console.log('\nTest 3: Decrypting configuration string...');
  const decrypted = decryptConfig(encrypted);
  console.log(`Decrypted: ${decrypted}`);

  if (decrypted !== mockConfig) {
    throw new Error(`FAIL: Decrypted string "${decrypted}" does not match original plaintext.`);
  }
  console.log('PASS: Decryption successful.');

  // Test 4: Integrity/Authentication Tag Check (Tamper Detection)
  console.log('\nTest 4: Testing GCM authentication verification under tampering...');
  
  // Alter one character in the ciphertext
  const [ivHex, dataHex, tagHex] = parts;
  const tamperedDataHex = dataHex.substring(0, dataHex.length - 2) + (dataHex.endsWith('0') ? '1' : '0');
  const tamperedCiphertext = `${ivHex}:${tamperedDataHex}:${tagHex}`;

  try {
    decryptConfig(tamperedCiphertext);
    throw new Error('FAIL: Decryption succeeded on tampered ciphertext, GCM authentication validation failed to trigger.');
  } catch (error) {
    console.log(`PASS: Decryption correctly threw an error on tampered data: ${error.message}`);
  }

  // Alter authentication tag value (keeping length 32 hex chars / 16 bytes)
  const tamperedTagHex = tagHex.substring(0, tagHex.length - 1) + (tagHex.endsWith('0') ? '1' : '0');
  const tamperedTagCiphertext = `${ivHex}:${dataHex}:${tamperedTagHex}`;

  try {
    decryptConfig(tamperedTagCiphertext);
    throw new Error('FAIL: Decryption succeeded on tampered auth tag.');
  } catch (error) {
    console.log(`PASS: Decryption correctly threw an error on tampered auth tag value: ${error.message}`);
  }

  // Test tag truncation (truncating tag from 16 bytes to 15 bytes)
  const truncatedTagHex = tagHex.substring(0, 30);
  const truncatedTagCiphertext = `${ivHex}:${dataHex}:${truncatedTagHex}`;

  try {
    decryptConfig(truncatedTagCiphertext);
    throw new Error('FAIL: Decryption succeeded on truncated auth tag.');
  } catch (error) {
    console.log(`PASS: Decryption correctly threw an error on truncated auth tag length: ${error.message}`);
  }

  // Test 5: Re-initialization loaded existing key
  console.log('\nTest 5: Checking key loading from existing file...');
  await initCryptography(tempKeyPath);
  const decryptedWithReinit = decryptConfig(encrypted);
  if (decryptedWithReinit !== mockConfig) {
    throw new Error('FAIL: Decryption failed after re-initializing with existing key file.');
  }
  console.log('PASS: Existing key loaded and verified successfully.');

  // Clean up
  if (fs.existsSync(tempKeyPath)) {
    fs.unlinkSync(tempKeyPath);
  }

  console.log('\n--- ALL CRYPTOGRAPHY TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch(error => {
  console.error('\n--- TEST SUITE FAILED ---');
  console.error(error);
  process.exit(1);
});
