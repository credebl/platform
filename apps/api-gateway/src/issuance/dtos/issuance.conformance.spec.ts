import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { VC_CONTEXT_V1, VC_CONTEXT_V2 } from '@credebl/common/vc';
import { IssueCredentialDto } from './multi-connection.dto';
import { OOBCredentialDtoWithEmail } from './issuance.dto';

/**
 * API-boundary conformance tests: what the gateway accepts or rejects for each requested VC version.
 * Only B2 is still a known gap and uses `it.failing` (passes today, fails once fixed; then switch it to `it`).
 * See the PR #1799 review, findings B2, B3 and S1 to S5, S10.
 */

const ISSUER = { id: 'did:example:issuer' };
const SUBJECT = { id: 'did:example:subject' };
const legacyOptions = { proofType: 'Ed25519Signature2018', proofPurpose: 'assertionMethod' };
const dataIntegrityOptions = { proofType: 'DataIntegrityProof', proofPurpose: 'assertionMethod' };
const optionsFor = (version: string | undefined): typeof legacyOptions => ('v2' === version ? dataIntegrityOptions : legacyOptions);

const v11 = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  '@context': [VC_CONTEXT_V1],
  type: ['VerifiableCredential', 'Degree'],
  issuer: ISSUER,
  issuanceDate: '2026-01-01T00:00:00.000Z',
  credentialSubject: SUBJECT,
  ...extra
});
const v2 = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  '@context': [VC_CONTEXT_V2],
  type: ['VerifiableCredential', 'Degree'],
  issuer: ISSUER,
  validFrom: '2026-01-01T00:00:00.000Z',
  credentialSubject: SUBJECT,
  ...extra
});

async function createOffer(version: string | undefined, credential: Record<string, unknown>, options = optionsFor(version)): Promise<ValidationError[]> {
  return validate(
    plainToInstance(IssueCredentialDto, {
      ...(version ? { version } : {}),
      credentialData: [{ connectionId: 'c1', credential, options }]
    })
  );
}

async function bulkEmail(version: string | undefined, credential: Record<string, unknown>): Promise<ValidationError[]> {
  return validate(
    plainToInstance(OOBCredentialDtoWithEmail, {
      ...(version ? { version } : {}),
      credentialOffer: [{ emailId: 'a@example.com', credential, options: optionsFor(version) }]
    })
  );
}

const accepted = (errors: ValidationError[]): boolean => 0 === errors.length;

describe('API boundary: version × credential shape matrix', () => {
  const matrix: [string, string | undefined, Record<string, unknown>, boolean][] = [
    ['v1.1 request, VC 1.1 credential', 'v1.1', v11(), true],
    ['v1 request, VC 1.1 credential', 'v1', v11(), true],
    ['no version (default v1.1), VC 1.1 credential', undefined, v11(), true],
    ['v2 request, VC 2.0 credential', 'v2', v2(), true],
    ['v2 request, VC 1.1 credential', 'v2', v11(), false],
    ['v1.1 request, VC 2.0 credential', 'v1.1', v2(), false],
    ['no version, VC 2.0 credential (default is v1.1)', undefined, v2(), false],
    ['v2 request, issuanceDate present', 'v2', v2({ issuanceDate: '2026-01-01T00:00:00.000Z' }), false],
    ['v2 request, expirationDate present', 'v2', v2({ expirationDate: '2027-01-01T00:00:00.000Z' }), false],
    ['v1.1 request, issuanceDate missing', 'v1.1', v11({ issuanceDate: undefined }), false],
    ['v2 request, validFrom not a date', 'v2', v2({ validFrom: 'tomorrow' }), false],
    ['v2 request, validUntil not a date', 'v2', v2({ validUntil: 'next year' }), false],
    // The base context must come first: the gateway already enforces this through IsCredentialJsonLdContext
    ['v2 request, base context not first', 'v2', v2({ '@context': ['https://example.org/x', VC_CONTEXT_V2] }), false],
    ['v1.1 request, base context not first', 'v1.1', v11({ '@context': ['https://example.org/x', VC_CONTEXT_V1] }), false]
  ];

  it.each(matrix)('create-offer: %s', async (_name, version, credential, ok) => {
    expect(accepted(await createOffer(version, credential))).toBe(ok);
  });

  it.each(matrix)('bulk e-mail offer: %s', async (_name, version, credential, ok) => {
    expect(accepted(await bulkEmail(version, credential))).toBe(ok);
  });

  it('rejects an unknown version', async () => {
    expect(accepted(await createOffer('v3', v2()))).toBe(false);
  });
});

describe('API boundary: remaining known gaps (flip to `it` when fixed)', () => {
  // B2: the agent cannot issue VCDM 2.0 over DIDComm JSON-LD, so fail early instead of at the holder request
  it.failing('B2 rejects v2 create-offer over DIDComm JSON-LD until the agent supports it', async () => {
    expect(accepted(await createOffer('v2', v2(), dataIntegrityOptions))).toBe(false);
  });

  // B3: the VC 2.0 context does not define legacy linked-data suites
  it('B3 rejects a legacy linked-data proofType for a v2 credential', async () => {
    expect(accepted(await createOffer('v2', v2(), legacyOptions))).toBe(false);
  });

  // S10: the Issuer DTO only accepts an object, but VC 1.1 and 2.0 both allow a plain URL string
  it('S10 accepts a string issuer for a v2 credential', async () => {
    expect(accepted(await createOffer('v2', v2({ issuer: 'did:example:issuer' })))).toBe(true);
  });

  // S1
  it('S1 rejects mixed 1.1 and 2.0 contexts', async () => {
    expect(accepted(await createOffer('v2', v2({ '@context': [VC_CONTEXT_V2, VC_CONTEXT_V1] })))).toBe(false);
  });

  // S4
  it('S4 rejects validFrom on a v1.1 credential', async () => {
    expect(accepted(await createOffer('v1.1', v11({ validFrom: '2026-01-01T00:00:00.000Z' })))).toBe(false);
  });

  // S5
  it('S5 rejects a v2 credential without issuer', async () => {
    expect(accepted(await createOffer('v2', v2({ issuer: undefined })))).toBe(false);
  });

  it('S5 rejects a v2 credential whose type lacks VerifiableCredential', async () => {
    expect(accepted(await createOffer('v2', v2({ type: ['Degree'] })))).toBe(false);
  });
});
