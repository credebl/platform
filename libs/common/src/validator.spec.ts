import { BadRequestException } from '@nestjs/common';
import { Validator } from './validator';
import { IDidCreate } from './interfaces/did.interface';
import { PQC_PREVIEW_DISABLED_MESSAGE } from './utils/pqc-preview.util';

const SEED = '000000000000000000000000000Seed1';

function errorsOf(payload: Partial<IDidCreate>): string[] {
  try {
    Validator.validateDid(payload as IDidCreate);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse()['message'] as string[];
  }
  return [];
}

describe('Validator.validateDid with ML-DSA (post-quantum) key types', () => {
  const original = process.env.PQC_PREVIEW_ENABLED;
  afterEach(() => {
    if (undefined === original) {
      delete process.env.PQC_PREVIEW_ENABLED;
    } else {
      process.env.PQC_PREVIEW_ENABLED = original;
    }
  });

  it('refuses ML-DSA while the preview is off', () => {
    delete process.env.PQC_PREVIEW_ENABLED;
    expect(errorsOf({ method: 'key', keyType: 'ml-dsa-65', seed: SEED })).toEqual([PQC_PREVIEW_DISABLED_MESSAGE]);
    expect(errorsOf({ method: 'web', domain: 'issuer.example.com', keyType: 'ml-dsa-44', seed: SEED })).toEqual([
      PQC_PREVIEW_DISABLED_MESSAGE
    ]);
  });

  it('accepts ml-dsa-44, ml-dsa-65 and ml-dsa-87 for did:key and did:web when the preview is on', () => {
    process.env.PQC_PREVIEW_ENABLED = 'true';
    for (const keyType of ['ml-dsa-44', 'ml-dsa-65', 'ml-dsa-87']) {
      expect(errorsOf({ method: 'key', keyType, seed: SEED })).toEqual([]);
      expect(errorsOf({ method: 'web', domain: 'issuer.example.com', keyType, seed: SEED })).toEqual([]);
    }
  });

  it('still requires a seed for did:key and did:web', () => {
    process.env.PQC_PREVIEW_ENABLED = 'true';
    expect(errorsOf({ method: 'key', keyType: 'ml-dsa-65' })).toEqual(['Seed is required']);
  });

  it('refuses ML-DSA for did:indy and did:polygon, preview or not', () => {
    process.env.PQC_PREVIEW_ENABLED = 'true';
    const message = 'ML-DSA key types (ml-dsa-44, ml-dsa-65, ml-dsa-87) are only supported for did:key and did:web';
    expect(errorsOf({ method: 'indy', network: 'bcovrin:testnet', keyType: 'ml-dsa-65', seed: SEED })).toEqual([
      message
    ]);
    expect(errorsOf({ method: 'polygon', network: 'polygon:testnet', keyType: 'ml-dsa-65' })).toEqual([message]);
  });

  it('keeps the classical key types and their errors unchanged', () => {
    delete process.env.PQC_PREVIEW_ENABLED;
    expect(errorsOf({ method: 'key', keyType: 'ed25519', seed: SEED })).toEqual([]);
    expect(errorsOf({ method: 'key', keyType: 'p384', seed: SEED })).toEqual([
      'Only ed25519 and bls12381g2 key type is supported'
    ]);
    expect(errorsOf({ method: 'key', keyType: 'ML-DSA-65', seed: SEED })).toEqual([
      'Only ed25519 and bls12381g2 key type is supported'
    ]);
  });
});
