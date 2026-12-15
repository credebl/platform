import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import * as CryptoJS from 'crypto-js';

/**
 * Authenticated secret encryption using AES-256-GCM with a per-value random
 * salt and IV. The key is derived from CRYPTO_PRIVATE_KEY with scrypt rather
 * than the legacy OpenSSL KDF used by CryptoJS.AES.
 *
 * Payloads are prefixed with `v2:` so decryption can transparently read
 * ciphertext written by the legacy CryptoJS implementation.
 */
const PREFIX = 'v2:';
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

function deriveKey(secret: string, salt: Buffer): Buffer {
  return scryptSync(secret, salt, KEY_BYTES);
}

export function encryptSecret(value: string, secret: string): string {
  if (!secret) {
    throw new Error('Encryption key is not configured');
  }

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${Buffer.concat([salt, iv, tag, encrypted]).toString('base64')}`;
}

export function decryptSecret(payload: string, secret: string): string {
  if (!secret) {
    throw new Error('Decryption key is not configured');
  }

  if (!payload.startsWith(PREFIX)) {
    // Legacy CryptoJS ciphertext (OpenSSL "Salted__" envelope) written before
    // the scrypt/GCM migration. Keep reading it so existing data stays valid.
    return CryptoJS.AES.decrypt(payload, secret).toString(CryptoJS.enc.Utf8);
  }

  const raw = Buffer.from(payload.slice(PREFIX.length), 'base64');
  if (raw.length < SALT_BYTES + IV_BYTES + TAG_BYTES) {
    throw new Error('Invalid encrypted payload');
  }

  const salt = raw.subarray(0, SALT_BYTES);
  const iv = raw.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const tag = raw.subarray(SALT_BYTES + IV_BYTES, SALT_BYTES + IV_BYTES + TAG_BYTES);
  const encrypted = raw.subarray(SALT_BYTES + IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
