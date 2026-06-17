import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

let masterKey = null;

/**
 * Initializes the cryptography manager by loading or generating the master key.
 * Uses dynamic importing for Electron so this file can be unit-tested outside Electron.
 * @param {string|null} keyFilePath - Optional manual path to key file (useful for test suites).
 */
export async function initCryptography(keyFilePath = null) {
  let finalKeyPath = keyFilePath;

  if (!finalKeyPath) {
    const { app } = await import('electron');
    const userDataPath = app.getPath('userData');
    const dbDir = path.join(userDataPath, 'universal-data-bridge');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    finalKeyPath = path.join(dbDir, 'key.bin');
  }

  const dir = path.dirname(finalKeyPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (fs.existsSync(finalKeyPath)) {
    masterKey = fs.readFileSync(finalKeyPath);
    if (masterKey.length !== 32) {
      throw new Error(`[Security] Invalid master key length: ${masterKey.length}. Expected 32 bytes.`);
    }
  } else {
    // Generate new 256-bit cryptographically secure key
    masterKey = crypto.randomBytes(32);
    fs.writeFileSync(finalKeyPath, masterKey);
    console.log(`[Security] Generated new cryptography master key at: ${finalKeyPath}`);
  }
}

/**
 * Encrypts a plaintext configuration string using AES-256-GCM.
 * @param {string} plainText - Raw text to encrypt.
 * @returns {string} Formatted string "iv_hex:ciphertext_hex:tag_hex".
 */
export function encryptConfig(plainText) {
  if (!masterKey) {
    throw new Error('[Security] Cryptography manager not initialized.');
  }

  const iv = crypto.randomBytes(12); // Standard 96-bit IV for GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const tag = cipher.getAuthTag().toString('hex');

  return `${iv.toString('hex')}:${encrypted}:${tag}`;
}

/**
 * Decrypts an AES-256-GCM cipher string.
 * @param {string} cipherText - Formatted string "iv_hex:ciphertext_hex:tag_hex".
 * @returns {string} Decrypted plaintext config string.
 */
export function decryptConfig(cipherText) {
  if (!masterKey) {
    throw new Error('[Security] Cryptography manager not initialized.');
  }

  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new Error('[Security] Invalid ciphertext format. Expected iv:ciphertext:tag.');
  }

  const [ivHex, encryptedHex, tagHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');

  // Strict length validation to prevent truncation attacks
  if (iv.length !== 12) {
    throw new Error('[Security] Invalid IV length. Expected 12 bytes.');
  }
  if (tag.length !== 16) {
    throw new Error('[Security] Invalid authentication tag length. Expected 16 bytes.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(tag);

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}
