import * as CryptoJS from 'crypto-js';

import { decryptSecret, decryptSecretAsync, encryptSecret } from './crypto.helper';

describe('crypto.helper', () => {
  const secret = 'unit-test-secret';

  it('round-trips values with authenticated encryption', () => {
    const value = JSON.stringify({ token: 'sensitive-value' });
    const encrypted = encryptSecret(value, secret);

    expect(encrypted).toMatch(/^v2:/);
    expect(encrypted).not.toContain(value);
    expect(decryptSecret(encrypted, secret)).toBe(value);
  });

  it('uses a fresh salt and IV for each encryption', () => {
    const value = 'same-value';
    expect(encryptSecret(value, secret)).not.toBe(encryptSecret(value, secret));
  });

  it('still reads legacy CryptoJS ciphertext', () => {
    const legacy = CryptoJS.AES.encrypt(JSON.stringify('legacy-token'), secret).toString();

    expect(decryptSecret(legacy, secret)).toBe('"legacy-token"');
  });

  it('rejects a tampered v2 payload', () => {
    const encrypted = encryptSecret('value', secret);
    const raw = Buffer.from(encrypted.slice(3), 'base64');
    raw[raw.length - 1] ^= 0xff;
    const tampered = `v2:${raw.toString('base64')}`;

    expect(() => decryptSecret(tampered, secret)).toThrow();
  });

  it('reads both formats asynchronously and rejects a wrong key', async () => {
    const legacy = CryptoJS.AES.encrypt('legacy-token', secret).toString();

    await expect(decryptSecretAsync(encryptSecret('value', secret), secret)).resolves.toBe('value');
    await expect(decryptSecretAsync(legacy, secret)).resolves.toBe('legacy-token');
    await expect(decryptSecretAsync(encryptSecret('value', secret), 'another-secret')).rejects.toThrow();
  });

  it('requires a configured key', () => {
    expect(() => encryptSecret('value', '')).toThrow('Encryption key is not configured');
    expect(() => decryptSecret('v2:AAAA', '')).toThrow('Decryption key is not configured');
  });
});
