import {
  isMlDsaKeyType,
  isPqcPreviewEnabled,
  mlDsaAlgorithmForIssuer,
  mlDsaAlgorithmForKeyType,
  mlDsaAlgorithmFromDid,
  mlDsaAlgorithmFromDidDocument
} from './pqc-preview.util';

const multikey = (b0: number): string => `u${Buffer.from([b0, 0x24, 9, 8, 7, 6, 5]).toString('base64url')}`;

describe('pqc-preview.util', () => {
  const original = process.env.PQC_PREVIEW_ENABLED;
  afterEach(() => {
    if (undefined === original) {
      delete process.env.PQC_PREVIEW_ENABLED;
    } else {
      process.env.PQC_PREVIEW_ENABLED = original;
    }
  });

  it('is off unless PQC_PREVIEW_ENABLED is a true value, like agent-controller', () => {
    delete process.env.PQC_PREVIEW_ENABLED;
    expect(isPqcPreviewEnabled()).toBe(false);
    for (const value of ['', 'false', '0', 'no', 'off', 'maybe']) {
      process.env.PQC_PREVIEW_ENABLED = value;
      expect(isPqcPreviewEnabled()).toBe(false);
    }
    for (const value of ['true', 'TRUE', ' 1 ', 'yes', 'on']) {
      process.env.PQC_PREVIEW_ENABLED = value;
      expect(isPqcPreviewEnabled()).toBe(true);
    }
  });

  it('maps the agent keyType values to JOSE algorithms, exact spelling only', () => {
    expect(mlDsaAlgorithmForKeyType('ml-dsa-44')).toBe('ML-DSA-44');
    expect(mlDsaAlgorithmForKeyType('ml-dsa-65')).toBe('ML-DSA-65');
    expect(mlDsaAlgorithmForKeyType('ml-dsa-87')).toBe('ML-DSA-87');
    expect(isMlDsaKeyType('ML-DSA-65')).toBe(false);
    expect(isMlDsaKeyType('ed25519')).toBe(false);
    expect(isMlDsaKeyType(undefined)).toBe(false);
    expect(isMlDsaKeyType('toString')).toBe(false);
    expect(isMlDsaKeyType('constructor')).toBe(false);
  });

  it('reads the algorithm of an ML-DSA did:key from its base64url multibase', () => {
    expect(mlDsaAlgorithmFromDid(`did:key:${multikey(0x90)}`)).toBe('ML-DSA-44');
    expect(mlDsaAlgorithmFromDid(`did:key:${multikey(0x91)}#${multikey(0x91)}`)).toBe('ML-DSA-65');
    expect(mlDsaAlgorithmFromDid(`did:key:${multikey(0x92)}`)).toBe('ML-DSA-87');
    expect(mlDsaAlgorithmFromDid('did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK')).toBeUndefined();
    expect(mlDsaAlgorithmFromDid('did:web:example.com')).toBeUndefined();
  });

  it('reads the algorithm from a JsonWebKey2020 AKP key or an ML-DSA Multikey in a DID document', () => {
    expect(
      mlDsaAlgorithmFromDidDocument({
        verificationMethod: [{ type: 'JsonWebKey2020', publicKeyJwk: { kty: 'AKP', alg: 'ML-DSA-87', pub: 'x' } }]
      })
    ).toBe('ML-DSA-87');
    expect(
      mlDsaAlgorithmFromDidDocument({ verificationMethod: [{ type: 'Multikey', publicKeyMultibase: multikey(0x91) }] })
    ).toBe('ML-DSA-65');
    expect(
      mlDsaAlgorithmFromDidDocument({
        verificationMethod: [
          { type: 'JsonWebKey2020', publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'a', y: 'b' } },
          { type: 'Ed25519VerificationKey2020', publicKeyMultibase: 'z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK' }
        ]
      })
    ).toBeUndefined();
    expect(mlDsaAlgorithmFromDidDocument(null)).toBeUndefined();
    expect(mlDsaAlgorithmFromDidDocument({ verificationMethod: 'nope' })).toBeUndefined();
  });

  it('prefers the stored document and falls back to the did:key itself', () => {
    expect(mlDsaAlgorithmForIssuer('did:web:example.com', undefined)).toBeUndefined();
    expect(mlDsaAlgorithmForIssuer(`did:key:${multikey(0x90)}`, null)).toBe('ML-DSA-44');
  });
});
