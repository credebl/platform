import { BadRequestException } from '@nestjs/common';

/**
 * Post-quantum (ML-DSA, FIPS 204) signatures are a PREVIEW feature, off by default.
 *
 * The platform reads the same variable as agent-controller (`PQC_PREVIEW_ENABLED`). With it unset or false, ML-DSA
 * key types and algorithms are refused and never advertised; ES256 / EdDSA stay the defaults even when it is on.
 * The flag is read on every call so tests can change the environment without reloading modules.
 */
export const PQC_PREVIEW_ENV = 'PQC_PREVIEW_ENABLED';

/** Same wording as agent-controller, so a refusal reads the same whichever side rejects it. */
export const PQC_PREVIEW_DISABLED_MESSAGE = `ML-DSA (post-quantum) signatures are a preview feature. Set ${PQC_PREVIEW_ENV}=true to enable them.`;

export const ML_DSA_ALGORITHMS = ['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87'] as const;
export type MlDsaAlgorithm = (typeof ML_DSA_ALGORITHMS)[number];

/** `keyType` values accepted by `POST /dids/write` for ML-DSA keys. */
export const ML_DSA_KEY_TYPES: Readonly<Record<string, MlDsaAlgorithm>> = Object.freeze({
  'ml-dsa-44': 'ML-DSA-44',
  'ml-dsa-65': 'ML-DSA-65',
  'ml-dsa-87': 'ML-DSA-87'
});

// Own keys only, so inherited names such as `toString` never count as a key type.
const ML_DSA_KEY_TYPE_NAMES: ReadonlySet<string> = new Set(Object.keys(ML_DSA_KEY_TYPES));

// Draft multicodec codes 0x1210-0x1212, varint encoded, that prefix an ML-DSA Multikey / did:key.
const ML_DSA_MULTICODEC_PREFIXES: readonly [number, number, MlDsaAlgorithm][] = [
  [0x90, 0x24, 'ML-DSA-44'],
  [0x91, 0x24, 'ML-DSA-65'],
  [0x92, 0x24, 'ML-DSA-87']
];

export function isPqcPreviewEnabled(): boolean {
  const value = process.env[PQC_PREVIEW_ENV];
  if (value === undefined || '' === value.trim()) {
    return false;
  }
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

export function isMlDsaAlgorithm(alg: unknown): alg is MlDsaAlgorithm {
  return 'string' === typeof alg && (ML_DSA_ALGORITHMS as readonly string[]).includes(alg);
}

export function isMlDsaKeyType(keyType: unknown): boolean {
  // Exact match: agent-controller only accepts the lower-case spelling.
  return 'string' === typeof keyType && ML_DSA_KEY_TYPE_NAMES.has(keyType);
}

export function mlDsaAlgorithmForKeyType(keyType: unknown): MlDsaAlgorithm | undefined {
  return isMlDsaKeyType(keyType) ? ML_DSA_KEY_TYPES[keyType as string] : undefined;
}

/** Throws the preview error when ML-DSA is requested while the preview is off. */
export function assertPqcPreviewEnabled(): void {
  if (!isPqcPreviewEnabled()) {
    throw new BadRequestException(PQC_PREVIEW_DISABLED_MESSAGE);
  }
}

function mlDsaAlgorithmFromMultibase(multibase: unknown): MlDsaAlgorithm | undefined {
  // ML-DSA Multikeys use the base64url ('u') multibase.
  if ('string' !== typeof multibase || !multibase.startsWith('u') || 4 > multibase.length) {
    return undefined;
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(multibase.slice(1, 8), 'base64url');
  } catch {
    return undefined;
  }
  const match = ML_DSA_MULTICODEC_PREFIXES.find(([b0, b1]) => bytes[0] === b0 && bytes[1] === b1);
  return match?.[2];
}

/** The ML-DSA algorithm of a `did:key`, read from its multibase, or undefined for any other key. */
export function mlDsaAlgorithmFromDid(did: unknown): MlDsaAlgorithm | undefined {
  if ('string' !== typeof did || !did.startsWith('did:key:')) {
    return undefined;
  }
  return mlDsaAlgorithmFromMultibase(did.slice('did:key:'.length).split('#')[0]);
}

/**
 * The ML-DSA algorithm of the first ML-DSA verification method in a DID document: a `JsonWebKey2020` / `JsonWebKey`
 * with an `AKP` JWK (RFC 9964), or a `Multikey` with an ML-DSA multicodec. Undefined when the document has none.
 */
export function mlDsaAlgorithmFromDidDocument(didDocument: unknown): MlDsaAlgorithm | undefined {
  if (!didDocument || 'object' !== typeof didDocument) {
    return undefined;
  }
  const methods = (didDocument as { verificationMethod?: unknown }).verificationMethod;
  if (!Array.isArray(methods)) {
    return undefined;
  }
  for (const method of methods) {
    if (!method || 'object' !== typeof method) {
      continue;
    }
    const { publicKeyJwk, publicKeyMultibase } = method as { publicKeyJwk?: unknown; publicKeyMultibase?: unknown };
    if (publicKeyJwk && 'object' === typeof publicKeyJwk) {
      const { kty, alg } = publicKeyJwk as { kty?: unknown; alg?: unknown };
      if ('AKP' === kty && isMlDsaAlgorithm(alg)) {
        return alg;
      }
    }
    const fromMultibase = mlDsaAlgorithmFromMultibase(publicKeyMultibase);
    if (fromMultibase) {
      return fromMultibase;
    }
  }
  return undefined;
}

/** The ML-DSA algorithm of an issuer DID: from its document when known, else from a did:key itself. */
export function mlDsaAlgorithmForIssuer(did: unknown, didDocument?: unknown): MlDsaAlgorithm | undefined {
  return mlDsaAlgorithmFromDidDocument(didDocument) ?? mlDsaAlgorithmFromDid(did);
}
