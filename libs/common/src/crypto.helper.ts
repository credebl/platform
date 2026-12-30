import { createCipheriv, createDecipheriv, randomBytes, scrypt, scryptSync } from 'node:crypto';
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

interface ISealedSecret {
  salt: Buffer;
  iv: Buffer;
  tag: Buffer;
  encrypted: Buffer;
}

// Legacy CryptoJS ciphertext (OpenSSL "Salted__" envelope) written before the scrypt/GCM migration.
function decryptLegacy(payload: string, secret: string): string {
  return CryptoJS.AES.decrypt(payload, secret).toString(CryptoJS.enc.Utf8);
}

function parseSealed(payload: string): ISealedSecret {
  const raw = Buffer.from(payload.slice(PREFIX.length), 'base64');
  if (raw.length < SALT_BYTES + IV_BYTES + TAG_BYTES) {
    throw new Error('Invalid encrypted payload');
  }

  return {
    salt: raw.subarray(0, SALT_BYTES),
    iv: raw.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES),
    tag: raw.subarray(SALT_BYTES + IV_BYTES, SALT_BYTES + IV_BYTES + TAG_BYTES),
    encrypted: raw.subarray(SALT_BYTES + IV_BYTES + TAG_BYTES)
  };
}

function openSealed({ iv, tag, encrypted }: ISealedSecret, key: Buffer): string {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function decryptSecret(payload: string, secret: string): string {
  if (!secret) {
    throw new Error('Decryption key is not configured');
  }

  // Keep reading legacy ciphertext so existing data stays valid.
  if (!payload.startsWith(PREFIX)) {
    return decryptLegacy(payload, secret);
  }

  const sealed = parseSealed(payload);
  return openSealed(sealed, deriveKey(secret, sealed.salt));
}

/** Same as decryptSecret, with the key derived off the event loop. Use it when decrypting many values. */
export async function decryptSecretAsync(payload: string, secret: string): Promise<string> {
  if (!secret) {
    throw new Error('Decryption key is not configured');
  }

  if (!payload.startsWith(PREFIX)) {
    return decryptLegacy(payload, secret);
  }

  const sealed = parseSealed(payload);
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(secret, sealed.salt, KEY_BYTES, (error, derivedKey) => (error ? reject(error) : resolve(derivedKey)));
  });
  return openSealed(sealed, key);
}
