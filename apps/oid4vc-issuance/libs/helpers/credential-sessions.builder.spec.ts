/* eslint-disable camelcase */
import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { credential_templates, SignerOption } from '@prisma/client';
import { CredentialFormat, Vcdm2LdpProofType } from '@credebl/enum/enum';
import { ISSUER_DEPENDENT_VOCAB, VC_CONTEXT_V1, VC_CONTEXT_V2, VCVersion } from '@credebl/common/vc';
import { SdJwtTemplate } from '../../interfaces/oid4vc-template.interfaces';
import { ISignerOption, SignerMethodOption } from '../../interfaces/oid4vc-issuer-sessions.interfaces';
import {
  buildCredentialOfferPayload,
  CreateOidcCredentialOfferDtoLike,
  CredentialOfferPayload
} from './credential-sessions.builder';

const SCHEMA_URL = 'https://schema.credebl.id/schemas/3f1c3c1e-0d1a-4c8e-9a51-7c2c6b8f2a11';
const ORG_DID = 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK';

const jsonLdTemplateRecord = (attributes: Partial<SdJwtTemplate>): credential_templates => {
  const record = {
    id: 'template-1',
    name: 'Employee',
    format: CredentialFormat.JwtVcJsonLd,
    signerOption: SignerOption.DID,
    attributes: {
      vct: 'EmployeeCredential',
      attributes: [{ key: 'name', value_type: 'string', mandatory: true }],
      ...attributes
    }
  };
  return record as unknown as credential_templates;
};

const buildPayload = (template: credential_templates, version?: VCVersion): Record<string, unknown> => {
  const offer = buildCredentialOfferPayload(
    {
      authorizationType: 'noAuth',
      credentials: [{ templateId: template.id, payload: { name: 'Alice' }, ...(version ? { version } : {}) }]
    },
    [template],
    { publicId: 'issuer' },
    [{ method: SignerMethodOption.DID, did: ORG_DID }]
  );
  return offer.credentials[0].payload as Record<string, unknown>;
};

describe('buildCredentialOfferPayload JSON-LD version handling', () => {
  const v11Template = jsonLdTemplateRecord({ vcVersion: 'v1.1', context: [VC_CONTEXT_V1, SCHEMA_URL] });
  const v2Template = jsonLdTemplateRecord({ vcVersion: 'v2', context: [VC_CONTEXT_V2, SCHEMA_URL] });

  it('issues a VC 2.0 credential from a v2 template without a version in the request', () => {
    const payload = buildPayload(v2Template);

    expect(payload['@context']).toEqual([VC_CONTEXT_V2, SCHEMA_URL]);
    expect(payload.validFrom).toBeDefined();
    expect(payload).not.toHaveProperty('issuanceDate');
  });

  it('keeps issuing VC 1.1 credentials from v1.1 templates', () => {
    const payload = buildPayload(v11Template);

    expect(payload['@context']).toEqual([VC_CONTEXT_V1, SCHEMA_URL]);
    expect(payload.issuanceDate).toBeDefined();
    expect(payload).not.toHaveProperty('validFrom');
  });

  it('keeps issuing VC 1.1 credentials from templates created before vcVersion existed', () => {
    expect(buildPayload(jsonLdTemplateRecord({ context: [VC_CONTEXT_V1, SCHEMA_URL] }))['@context']).toEqual([
      VC_CONTEXT_V1,
      SCHEMA_URL
    ]);
    expect(buildPayload(jsonLdTemplateRecord({}))['@context']).toEqual([VC_CONTEXT_V1]);
  });

  it('accepts a matching version guard, treating v1 and v1.1 alike', () => {
    expect(() => buildPayload(v2Template, 'v2')).not.toThrow();
    expect(() => buildPayload(v11Template, 'v1.1')).not.toThrow();
    expect(() => buildPayload(v11Template, 'v1')).not.toThrow();
  });

  it('rejects a version guard that does not match the template', () => {
    expect(() => buildPayload(v2Template, 'v1.1')).toThrow(UnprocessableEntityException);
    expect(() => buildPayload(v11Template, 'v2')).toThrow(UnprocessableEntityException);
  });
});

const SIGNERS: ISignerOption[] = [{ method: SignerMethodOption.DID, did: ORG_DID }];

function template(format: CredentialFormat, proofType?: string, vcVersion?: VCVersion): credential_templates {
  return {
    id: `template-${format}`,
    name: 'Person',
    description: null,
    format,
    canBeRevoked: false,
    attributes: {
      vct: 'Person',
      attributes: [{ key: 'full_name', mandatory: true, value_type: 'string' }],
      ...(proofType ? { proofType } : {}),
      ...(vcVersion ? { vcVersion } : {})
    },
    appearance: {},
    issuerId: 'issuer-1',
    noticeUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    signerOption: SignerOption.DID
  } as credential_templates;
}

function offer(
  templateRecord: credential_templates,
  credentialVersion?: 'v1.0' | 'v2.0',
  proofType?: Vcdm2LdpProofType
): CreateOidcCredentialOfferDtoLike {
  return {
    credentials: [{ templateId: templateRecord.id, payload: { full_name: 'Alice' }, ...(proofType && { proofType }) }],
    authorizationType: 'preAuthorizedCodeFlow',
    publicIssuerId: 'issuer-public',
    ...(credentialVersion ? { credentialVersion } : {})
  };
}

function build(templateRecord: credential_templates, dto: CreateOidcCredentialOfferDtoLike): CredentialOfferPayload {
  return buildCredentialOfferPayload(
    dto,
    [templateRecord],
    { publicId: 'issuer-public', authorizationServerUrl: 'https://auth.example' },
    SIGNERS
  );
}

describe('buildCredentialOfferPayload proofType for VCDM 2.0 ldp_vc', () => {
  it('sends no proofType when neither the template nor the offer has one (agent default eddsa-jcs-2022)', () => {
    const t = template(CredentialFormat.LdpVc);
    const [credential] = build(t, offer(t, 'v2.0')).credentials;
    expect(credential).not.toHaveProperty('proofType');
  });

  it('uses the proofType of the template', () => {
    const t = template(CredentialFormat.LdpVc, Vcdm2LdpProofType.Ed25519Signature2018);
    const built = build(t, offer(t, 'v2.0'));
    expect(built.version).toBe('v2.0');
    expect(built.credentials[0].proofType).toBe(Vcdm2LdpProofType.Ed25519Signature2018);
  });

  it('lets the offered credential override the proofType of the template', () => {
    const t = template(CredentialFormat.LdpVc, Vcdm2LdpProofType.Ed25519Signature2018);
    const [credential] = build(t, offer(t, 'v2.0', Vcdm2LdpProofType.Ed25519Signature2020)).credentials;
    expect(credential.proofType).toBe(Vcdm2LdpProofType.Ed25519Signature2020);
  });

  it.each([undefined, 'v1.0' as const])(
    'ignores the proofType of the template for a VCDM 1.1 offer (credentialVersion %s)',
    (version) => {
      const t = template(CredentialFormat.LdpVc, Vcdm2LdpProofType.EddsaJcs2022);
      const [credential] = build(t, offer(t, version)).credentials;
      expect(credential).not.toHaveProperty('proofType');
    }
  );

  it('uses the proofType of a vcVersion v2 template offered without credentialVersion', () => {
    const t = template(CredentialFormat.LdpVc, Vcdm2LdpProofType.Ed25519Signature2018, 'v2');
    const [credential] = build(t, offer(t)).credentials;
    expect(credential.proofType).toBe(Vcdm2LdpProofType.Ed25519Signature2018);
    expect(credential.payload['@context']).toEqual([VC_CONTEXT_V2]);
  });

  it('accepts an offered proofType on a vcVersion v2 template offered without credentialVersion', () => {
    const t = template(CredentialFormat.LdpVc, undefined, 'v2');
    const [credential] = build(t, offer(t, undefined, Vcdm2LdpProofType.EddsaJcs2022)).credentials;
    expect(credential.proofType).toBe(Vcdm2LdpProofType.EddsaJcs2022);
  });

  it('rejects an offered proofType on a VCDM 1.1 offer', () => {
    const t = template(CredentialFormat.LdpVc);
    expect(() => build(t, offer(t, 'v1.0', Vcdm2LdpProofType.EddsaJcs2022))).toThrow(BadRequestException);
  });

  it.each([CredentialFormat.JwtVcJsonLd, CredentialFormat.SdJwtVc])(
    'rejects an offered proofType on a %s template',
    (format) => {
      const t = template(format);
      expect(() => build(t, offer(t, 'v2.0', Vcdm2LdpProofType.EddsaJcs2022))).toThrow(
        'proofType is only supported for VCDM 2.0 ldp_vc credentials'
      );
    }
  );

  it('rejects a stored template proofType the agent does not support', () => {
    const t = template(CredentialFormat.LdpVc, 'ecdsa-sd-2023');
    expect(() => build(t, offer(t, 'v2.0'))).toThrow(UnprocessableEntityException);
  });
});

describe('buildCredentialOfferPayload signed claims of VCDM 1.1 ldp_vc', () => {
  const VOCAB = { '@vocab': ISSUER_DEPENDENT_VOCAB };
  const contextOf = (record: credential_templates, credentialVersion?: 'v2.0'): unknown => {
    const [credential] = build(record, offer(record, credentialVersion)).credentials;
    return (credential.payload as Record<string, unknown>)['@context'];
  };

  it('defines the claims for templates stored without a version or context', () => {
    expect(contextOf(template(CredentialFormat.LdpVc))).toEqual([VC_CONTEXT_V1, VOCAB]);
    expect(contextOf(template(CredentialFormat.LdpVc, undefined, 'v1.1'))).toEqual([VC_CONTEXT_V1, VOCAB]);
  });

  it('lets the context of the template take precedence', () => {
    const record = template(CredentialFormat.LdpVc);
    record.attributes = { ...(record.attributes as object), context: [VC_CONTEXT_V1, SCHEMA_URL] };
    expect(contextOf(record)).toEqual([VC_CONTEXT_V1, VOCAB, SCHEMA_URL]);
  });

  it('leaves VCDM 2.0 ldp_vc and JWT credentials as they are', () => {
    expect(contextOf(template(CredentialFormat.LdpVc, undefined, 'v2'))).toEqual([VC_CONTEXT_V2]);
    expect(contextOf(template(CredentialFormat.LdpVc), 'v2.0')).toEqual([VC_CONTEXT_V1]);
    expect(contextOf(template(CredentialFormat.JwtVcJsonLd))).toEqual([VC_CONTEXT_V1]);
  });

  it('rejects a claim name that would not be signed', () => {
    const record = template(CredentialFormat.LdpVc);
    const dto = offer(record);
    dto.credentials[0].payload = { '@note': 'x' };
    expect(() => build(record, dto)).toThrow(UnprocessableEntityException);
  });
});
