/* eslint-disable camelcase */
import { credential_templates, SignerOption } from '@prisma/client';
import { CredentialFormat } from '@credebl/enum/enum';
import { createOobJsonldIssuancePayload, validateAndUpdateIssuanceDates } from '../../cast.helper';
import {
  buildCredentialContext,
  getCredentialVersionProblems,
  mapCredentialForVersion,
  VC_CONTEXT_V1,
  VC_CONTEXT_V2,
  VCVersion,
  withRefreshedValidityDates
} from '../vc';
import { buildCredentialOfferPayload } from '../../../../../apps/oid4vc-issuance/libs/helpers/credential-sessions.builder';
import { SignerMethodOption } from '../../../../../apps/oid4vc-issuance/interfaces/oid4vc-issuer-sessions.interfaces';
import {
  buildJwtVcJsonLdCredentialConfig,
  buildLdpVcCredentialConfig
} from '../../../../../apps/oid4vc-issuance/libs/helpers/issuer.metadata';
import { w3cSchemaBuilder } from '../../../../../apps/ledger/libs/helpers/w3c.schema.builder';
import { checkForVersion, checkVcdm11, checkVcdm2, rulesOf } from './vc-conformance.checker';

/**
 * Tier 1 VCDM 2.0 conformance tests: no network, no agent, no database.
 *
 * Part A tests the checker itself, so a passing "golden" test means something.
 * Part B runs the checker over the credentials every platform issuance path produces.
 * Part C documents gaps found in review of PR #1799 as `it.failing`: they pass CI today, and start
 * failing (telling you to switch them to `it`) once the gap is fixed.
 */

const SCHEMA_URL = 'https://schema.credebl.id/schemas/3f1c3c1e-0d1a-4c8e-9a51-7c2c6b8f2a11';
const ORG_DID = 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK';
const VERSIONS: VCVersion[] = ['v1', 'v1.1', 'v2'];
const prettyVc = { certificate: 'c', size: 'A4', orientation: 'landscape' };

// -- Part A: the checker ------------------------------------------------------------------------

describe('A. conformance checker', () => {
  const validV2 = {
    '@context': [VC_CONTEXT_V2, SCHEMA_URL],
    type: ['VerifiableCredential', 'Degree'],
    issuer: { id: ORG_DID },
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2027-01-01T00:00:00Z',
    credentialSubject: { id: 'did:example:alice', name: 'Alice' }
  };
  const validV11 = {
    '@context': [VC_CONTEXT_V1, SCHEMA_URL],
    type: ['VerifiableCredential', 'Degree'],
    issuer: ORG_DID,
    issuanceDate: '2026-01-01T00:00:00.000Z',
    credentialSubject: { id: 'did:example:alice' }
  };

  it('accepts a conformant VC 2.0 credential and a conformant VC 1.1 credential', () => {
    expect(checkVcdm2(validV2)).toEqual([]);
    expect(checkVcdm11(validV11)).toEqual([]);
  });

  it.each([
    ['context not first', { ...validV2, '@context': [SCHEMA_URL, VC_CONTEXT_V2] }, 'context-first'],
    ['VC 1.1 context mixed in', { ...validV2, '@context': [VC_CONTEXT_V2, VC_CONTEXT_V1] }, 'context-no-mixing'],
    ['duplicate context', { ...validV2, '@context': [VC_CONTEXT_V2, SCHEMA_URL, SCHEMA_URL] }, 'context-no-duplicates'],
    ['missing VerifiableCredential type', { ...validV2, type: ['Degree'] }, 'type'],
    ['issuer is not a URL', { ...validV2, issuer: 'acme' }, 'issuer'],
    ['empty subject array', { ...validV2, credentialSubject: [] }, 'credential-subject'],
    ['issuanceDate in VC 2.0', { ...validV2, issuanceDate: '2026-01-01T00:00:00Z' }, 'no-vc11-dates'],
    ['expirationDate in VC 2.0', { ...validV2, expirationDate: '2027-01-01T00:00:00Z' }, 'no-vc11-dates'],
    ['date without time zone', { ...validV2, validFrom: '2026-01-01T00:00:00' }, 'valid-date-format'],
    ['date only', { ...validV2, validFrom: '2026-01-01' }, 'valid-date-format'],
    ['validFrom after validUntil', { ...validV2, validFrom: '2028-01-01T00:00:00Z' }, 'valid-range']
  ])('rejects VC 2.0: %s', (_name, credential, rule) => {
    expect(rulesOf(checkVcdm2(credential))).toContain(rule);
  });

  it.each([
    ['missing issuanceDate', { ...validV11, issuanceDate: undefined }, 'issuance-date'],
    ['validFrom in VC 1.1', { ...validV11, validFrom: '2026-01-01T00:00:00Z' }, 'no-vc20-dates'],
    ['VC 2.0 context', { ...validV11, '@context': [VC_CONTEXT_V2] }, 'context-first']
  ])('rejects VC 1.1: %s', (_name, credential, rule) => {
    const cleaned = JSON.parse(JSON.stringify(credential));
    expect(rulesOf(checkVcdm11(cleaned))).toContain(rule);
  });
});

// -- Part B: golden credentials from every issuance path ----------------------------------------

describe('B. platform issuance paths produce conformant credentials', () => {
  describe('mapCredentialForVersion (shared builder)', () => {
    it.each(VERSIONS)('%s with date fields in either spelling', (version) => {
      const credential = mapCredentialForVersion({
        version,
        schemaLedgerId: SCHEMA_URL,
        issuer: { id: ORG_DID },
        type: ['VerifiableCredential', 'Degree'],
        credentialSubject: { name: 'Alice' },
        issuanceDate: '2026-01-01T00:00:00.000Z',
        expirationDate: '2027-01-01T00:00:00.000Z'
      });

      expect(checkForVersion(version, credential)).toEqual([]);
      expect((credential['@context'] as string[])[0]).toBe('v2' === version ? VC_CONTEXT_V2 : VC_CONTEXT_V1);
    });

    it('accepts validFrom/validUntil input and emits them as the version requires', () => {
      const input = {
        schemaLedgerId: SCHEMA_URL,
        issuer: ORG_DID,
        credentialSubject: { a: 'b' },
        validFrom: '2026-01-01T00:00:00Z',
        validUntil: '2027-01-01T00:00:00Z'
      };

      expect(checkVcdm2(mapCredentialForVersion({ ...input, version: 'v2' }))).toEqual([]);
      expect(checkVcdm11(mapCredentialForVersion({ ...input, version: 'v1.1' }))).toEqual([]);
    });

    it('wraps a string issuer into an object for v2 only', () => {
      const base = {
        schemaLedgerId: SCHEMA_URL,
        issuer: ORG_DID,
        credentialSubject: { a: 'b' },
        issuanceDate: '2026-01-01T00:00:00Z'
      };

      expect(mapCredentialForVersion({ ...base, version: 'v2' }).issuer).toEqual({ id: ORG_DID });
      expect(mapCredentialForVersion({ ...base, version: 'v1.1' }).issuer).toBe(ORG_DID);
    });
  });

  describe('createOobJsonldIssuancePayload (OOB / e-mail / bulk JSON-LD)', () => {
    it.each(VERSIONS)('%s', (version) => {
      const payload = createOobJsonldIssuancePayload(
        {
          schemaName: 'Degree',
          schemaLedgerId: SCHEMA_URL,
          orgDid: ORG_DID,
          orgId: 'org-1',
          credentialData: { email_identifier: 'a@example.com', name: 'Alice' }
        },
        prettyVc,
        version
      );
      const credential = { ...(payload.credentialOffer[0].credential as Record<string, unknown>) };
      delete credential.prettyVc;

      expect(checkForVersion(version, credential)).toEqual([]);
      expect(payload.version).toBe(version);
      expect(credential).not.toHaveProperty('version');
    });

    it('defaults to VC 1.1 when no version is given', () => {
      const payload = createOobJsonldIssuancePayload(
        {
          schemaName: 'Degree',
          schemaLedgerId: SCHEMA_URL,
          orgDid: ORG_DID,
          orgId: 'o',
          credentialData: { email_identifier: 'a@b.c' }
        },
        prettyVc
      );
      expect(checkVcdm11(payload.credentialOffer[0].credential as Record<string, unknown>)).toEqual([]);
    });
  });

  describe('validateAndUpdateIssuanceDates (re-used offers)', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    const stale = {
      '@context': [VC_CONTEXT_V1, SCHEMA_URL],
      type: ['VerifiableCredential'],
      issuer: ORG_DID,
      issuanceDate: '2026-01-01T00:00:00.000Z',
      credentialSubject: { a: 'b' }
    };

    it.each(['v1.1', 'v2'] as VCVersion[])('keeps a conformant %s shape after refresh', (version) => {
      const input =
        'v2' === version
          ? {
              ...stale,
              '@context': [VC_CONTEXT_V2, SCHEMA_URL],
              issuanceDate: undefined,
              validFrom: stale.issuanceDate
            }
          : stale;
      const refreshed = withRefreshedValidityDates(JSON.parse(JSON.stringify(input)), version, now);

      expect(checkForVersion(version, refreshed)).toEqual([]);
    });

    it('does not mutate the caller object', () => {
      const original = JSON.parse(JSON.stringify(stale));
      validateAndUpdateIssuanceDates([{ credential: original }], 'v1.1');

      expect(original).toEqual(stale);
    });

    it('keeps a future start date', () => {
      const future = '2099-01-01T00:00:00.000Z';
      const refreshed = withRefreshedValidityDates({ ...stale, issuanceDate: future }, 'v1.1', now);

      expect(refreshed.issuanceDate).toBe(future);
    });
  });

  describe('OID4VC offers (jwt_vc_json-ld and ldp_vc)', () => {
    const template = (format: CredentialFormat, vcVersion?: VCVersion): credential_templates =>
      ({
        id: 'template-1',
        name: 'Employee',
        format,
        signerOption: SignerOption.DID,
        attributes: {
          vct: 'EmployeeCredential',
          attributes: [{ key: 'name', value_type: 'string', mandatory: true }],
          ...(vcVersion ? { vcVersion, context: buildCredentialContext(undefined, vcVersion, SCHEMA_URL) } : {})
        }
      }) as unknown as credential_templates;

    const offer = (t: credential_templates, extra: Record<string, unknown> = {}): Record<string, unknown> =>
      buildCredentialOfferPayload(
        { authorizationType: 'noAuth', credentials: [{ templateId: t.id, payload: { name: 'Alice' }, ...extra }] },
        [t],
        { publicId: 'issuer' },
        [{ method: SignerMethodOption.DID, did: ORG_DID }]
      ).credentials[0].payload as Record<string, unknown>;

    const cases: [CredentialFormat, VCVersion][] = [
      [CredentialFormat.JwtVcJsonLd, 'v1.1'],
      [CredentialFormat.JwtVcJsonLd, 'v2'],
      [CredentialFormat.LdpVc, 'v1.1'],
      [CredentialFormat.LdpVc, 'v2']
    ];

    it.each(cases)('%s / %s', (format, version) => {
      const payload = offer(template(format, version));

      expect(checkForVersion(version, payload, { issuerFilledByAgent: true })).toEqual([]);
    });

    it.each(cases)('%s / %s with validityInfo', (format, version) => {
      const payload = offer(template(format, version), {
        validityInfo: { validFrom: new Date('2026-01-01T00:00:00Z'), validUntil: new Date('2027-01-01T00:00:00Z') }
      });

      expect(checkForVersion(version, payload, { issuerFilledByAgent: true })).toEqual([]);
    });

    it('a template created before vcVersion existed still issues VC 1.1', () => {
      const legacy = template(CredentialFormat.JwtVcJsonLd);

      expect(checkVcdm11(offer(legacy), { issuerFilledByAgent: true })).toEqual([]);
    });
  });

  describe('OID4VC issuer metadata', () => {
    const base = { vct: 'https://example.com/Test', attributes: [] };
    const v2 = { ...base, vcVersion: 'v2' as VCVersion, context: [VC_CONTEXT_V2, SCHEMA_URL] };
    const v11 = { ...base, vcVersion: 'v1.1' as VCVersion, context: [VC_CONTEXT_V1, SCHEMA_URL] };
    const first = <T>(config: Record<string, T>): T => Object.values(config)[0];

    it.each([
      ['jwt_vc_json-ld', buildJwtVcJsonLdCredentialConfig],
      ['ldp_vc', buildLdpVcCredentialConfig]
    ] as const)('%s advertises the template base context', (_format, build) => {
      expect(first(build('T', v2)).credential_definition?.['@context']?.[0]).toBe(VC_CONTEXT_V2);
      expect(first(build('T', v11)).credential_definition?.['@context']?.[0]).toBe(VC_CONTEXT_V1);
    });

    it('advertises only the Data Integrity cryptosuite for ldp_vc v2', () => {
      expect(first(buildLdpVcCredentialConfig('T', v2)).credential_signing_alg_values_supported).toEqual([
        'eddsa-jcs-2022'
      ]);
    });

    it('advertises the Ed25519 signature suites for ldp_vc v1.1', () => {
      expect(first(buildLdpVcCredentialConfig('T', v11)).credential_signing_alg_values_supported).toEqual([
        'Ed25519Signature2018',
        'Ed25519Signature2020'
      ]);
    });
  });

  describe('w3cSchemaBuilder', () => {
    const attributes = [{ attributeName: 'name', schemaDataType: 'string', displayName: 'Name', isRequired: true }];
    type Built = {
      required: string[];
      properties: Record<string, unknown>;
      $defs: { context: { prefixItems: { const: string }[] } };
    };

    it.each([
      ['v1.1', ['@context', 'issuer', 'issuanceDate', 'type', 'credentialSubject'], VC_CONTEXT_V1],
      ['v2', ['@context', 'issuer', 'type', 'credentialSubject'], VC_CONTEXT_V2]
    ] as const)('%s required fields and base context', (version, required, context) => {
      const schema = w3cSchemaBuilder(attributes as never, 'Degree', 'd', version) as Built;

      expect(schema.required).toEqual(required);
      expect(schema.$defs.context.prefixItems[0].const).toBe(context);
    });
  });
});

// -- Part C: known gaps (PR #1799 review). `it.failing` passes while the gap exists. -------------

describe('C. known gaps in version validation (flip to `it` when fixed)', () => {
  const v2 = (extra: Record<string, unknown>): Record<string, unknown> => ({
    '@context': [VC_CONTEXT_V2],
    validFrom: '2026-01-01T00:00:00Z',
    ...extra
  });

  // S1: the base context must be the first item and must not be mixed with the other version's
  it('S1 rejects a v2 credential whose base context is not first', () => {
    expect(
      getCredentialVersionProblems(v2({ '@context': ['https://example.org/x', VC_CONTEXT_V2] }), 'v2')
    ).not.toEqual([]);
  });

  it('S1 rejects mixed 1.1 and 2.0 base contexts', () => {
    expect(getCredentialVersionProblems(v2({ '@context': [VC_CONTEXT_V2, VC_CONTEXT_V1] }), 'v2')).not.toEqual([]);
  });

  // S2: inline context objects must survive
  it('S2 keeps inline @context objects when building a context', () => {
    const inline = { ex: 'https://example.org/' };

    expect(buildCredentialContext([VC_CONTEXT_V2, inline as never, SCHEMA_URL], 'v2')).toContainEqual(inline);
  });

  // S3: validFrom is a business date, not an issue time
  it('S3 keeps a past validFrom when refreshing a v2 credential', () => {
    const refreshed = withRefreshedValidityDates(
      { '@context': [VC_CONTEXT_V2], validFrom: '2020-01-01T00:00:00Z' },
      'v2'
    );

    expect(refreshed.validFrom).toBe('2020-01-01T00:00:00Z');
  });

  // S4: VC 1.1 must not carry VC 2.0 validity fields
  it('S4 rejects validFrom and validUntil on a v1.1 credential', () => {
    const problems = getCredentialVersionProblems(
      {
        '@context': [VC_CONTEXT_V1],
        issuanceDate: '2026-01-01T00:00:00Z',
        validFrom: '2026-01-01T00:00:00Z',
        validUntil: '2027-01-01T00:00:00Z'
      },
      'v1.1'
    );

    expect(problems).not.toEqual([]);
  });

  // S5: minimal v2 shape
  it('S5 rejects a v2 credential without type, issuer or credentialSubject', () => {
    expect(getCredentialVersionProblems({ '@context': [VC_CONTEXT_V2] }, 'v2')).not.toEqual([]);
  });
});
