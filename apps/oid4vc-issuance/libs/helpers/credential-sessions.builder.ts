/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/naming-convention, @typescript-eslint/explicit-function-return-type, @typescript-eslint/explicit-module-boundary-types, camelcase */
import { credential_templates, SignerOption } from '@prisma/client';
import {
  AuthenticationType,
  GetAllCredentialOffer,
  ISignerOption
} from '../../interfaces/oid4vc-issuer-sessions.interfaces';
import { CredentialFormat, Vcdm2LdpProofType } from '@credebl/enum/enum';
import {
  CredentialAttribute,
  MdocTemplate,
  SdJwtTemplate
} from 'apps/oid4vc-issuance/interfaces/oid4vc-template.interfaces';
import { BadRequestException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { ResponseMessages } from '@credebl/common/response-messages';
import { X509CertificateRecord } from '@credebl/common/interfaces/x509.interface';
import { dateToSeconds } from '@credebl/common/date-only';
import {
  buildClaimsContext,
  buildCredentialContext,
  CredentialContextEntry,
  getTemplateVcVersion,
  isSameDataModel,
  VCVersion
} from '@credebl/common/vc';
import { checkMdocIssuance } from './mdoc-preflight';

/* ============================================================================
   Domain Types
============================================================================ */

// type ValueType = 'string' | 'date' | 'number' | 'boolean' | 'integer' | string;

// interface TemplateAttribute {
//   display?: { name: string; locale: string }[];
//   mandatory?: boolean;
//   value_type?: ValueType;
// }
// type TemplateAttributes = Record<string, TemplateAttribute>;

export enum SignerMethodOption {
  DID = 'did',
  X5C = 'x5c'
}

export interface DisclosureFrame {
  _sd?: string[];
  [claim: string]: DisclosureFrame | DisclosureFrame[] | string[] | undefined;
}

export interface validityInfo {
  validFrom: Date;
  validUntil: Date;
}

export interface CredentialRequestDtoLike {
  templateId: string;
  payload: Record<string, unknown>;
  validityInfo?: validityInfo;
  version?: VCVersion;
  // disclosureFrame?: DisclosureFrame;
  credentialVersion?: 'v1.0' | 'v2.0';
  proofType?: Vcdm2LdpProofType;
}

export interface CreateOidcCredentialOfferDtoLike {
  credentials: CredentialRequestDtoLike[];
  authorizationType?: string;
  preAuthorizedCodeFlowConfig?: {
    txCode: { description?: string; length: number; input_mode: 'numeric' | 'text' | 'alphanumeric' };
    authorizationServerUrl: string;
  };
  authorizationCodeFlowConfig?: {
    authorizationServerUrl: string;
  };
  publicIssuerId?: string;
  isRevocable?: boolean;
  credentialVersion?: 'v1.0' | 'v2.0';
}

export interface ResolvedSignerOption {
  method: 'did' | 'x5c';
  did?: string;
  x5c?: string[];
}

export interface CredentialTemplateRecord {
  id: string;
  name: string;
  format: string;
  signerOption: SignerOption;
  attributes: any; // Stored as JSON in DB; parsed at runtime as SdJwtTemplate | MdocTemplate
}

/* ============================================================================
   Strong return types
============================================================================ */

export interface BuiltCredential {
  credentialSupportedId: string;
  signerOptions?: ResolvedSignerOption;
  format: CredentialFormat;
  payload: Record<string, unknown>;
  disclosureFrame?: DisclosureFrame;
  /** Proof of a VCDM 2.0 ldp_vc credential; left out, the agent signs eddsa-jcs-2022 */
  proofType?: Vcdm2LdpProofType;
  statusListDetails?: {
    listId: string;
    index: number;
    listSize?: number;
  };
}

export interface BuiltCredentialOfferBase {
  signerOption?: ResolvedSignerOption;
  credentials: BuiltCredential[];
  publicIssuerId?: string;
  isRevocable?: boolean;
  version?: 'v1.1' | 'v2.0';
}

export type CredentialOfferPayload = BuiltCredentialOfferBase &
  (
    | {
        preAuthorizedCodeFlowConfig: {
          txCode?: { description?: string; length: number; input_mode: 'numeric' | 'text' | 'alphanumeric' };
          authorizationServerUrl?: string;
        };
        authorizationCodeFlowConfig?: never;
      }
    | {
        authorizationCodeFlowConfig: {
          authorizationServerUrl: string;
        };
        preAuthorizedCodeFlowConfig?: never;
      }
  );

/* ============================================================================
   Constants
============================================================================ */

/**
 * Default txCode constant requested (used for pre-authorized flow).
 * The user requested this as a constant to be used by the builder.
 */
export const DEFAULT_TXCODE = {
  description: 'test abc',
  length: 4,
  input_mode: 'numeric' as const
};

/* ============================================================================
   Small Utilities
============================================================================ */

// const isNil = (value: unknown): value is null | undefined => null == value;
// const isEmptyString = (value: unknown): boolean => 'string' === typeof value && '' === value.trim();
// const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
//   Boolean(value) && 'object' === typeof value && !Array.isArray(value);

/** Map DB format string -> API enum */
function mapDbFormatToApiFormat(dbFormat: string): CredentialFormat {
  const normalized = (dbFormat ?? '').toLowerCase();
  if (['sd-jwt', 'dc+sd-jwt', 'vc+sd-jwt', 'sdjwt', 'sd+jwt-vc'].includes(normalized)) {
    return CredentialFormat.SdJwtVc;
  }
  if (['jwt_vc_json-ld', 'jwt-vc-json-ld', 'w3c-jwt-json-ld'].includes(normalized)) {
    return CredentialFormat.JwtVcJsonLd;
  }
  if (['ldp_vc', 'ldp-vc'].includes(normalized)) {
    return CredentialFormat.LdpVc;
  }
  if ('mso_mdoc' === normalized || 'mso-mdoc' === normalized || 'mdoc' === normalized) {
    return CredentialFormat.Mdoc;
  }
  throw new UnprocessableEntityException(`Unsupported template format: ${dbFormat}`);
}

function formatSuffix(apiFormat: CredentialFormat): 'sdjwt' | 'mdoc' | 'jwt-vc-json-ld' | 'ldp-vc' {
  if (apiFormat === CredentialFormat.SdJwtVc) {
    return 'sdjwt';
  }
  if (apiFormat === CredentialFormat.JwtVcJsonLd) {
    return 'jwt-vc-json-ld';
  }
  if (apiFormat === CredentialFormat.LdpVc) {
    return 'ldp-vc';
  }
  return 'mdoc';
}

export function buildCredentialOfferUrl(baseUrl: string, getAllCredentialOffer: GetAllCredentialOffer): string {
  const criteriaParams: string[] = [];

  if (getAllCredentialOffer.publicIssuerId) {
    criteriaParams.push(`publicIssuerId=${encodeURIComponent(getAllCredentialOffer.publicIssuerId)}`);
  }

  if (getAllCredentialOffer.preAuthorizedCode) {
    criteriaParams.push(`preAuthorizedCode=${encodeURIComponent(getAllCredentialOffer.preAuthorizedCode)}`);
  }

  if (getAllCredentialOffer.state) {
    criteriaParams.push(`state=${encodeURIComponent(getAllCredentialOffer.state)}`);
  }

  if (getAllCredentialOffer.credentialOfferUri) {
    criteriaParams.push(`credentialOfferUri=${encodeURIComponent(getAllCredentialOffer.credentialOfferUri)}`);
  }

  if (getAllCredentialOffer.authorizationCode) {
    criteriaParams.push(`authorizationCode=${encodeURIComponent(getAllCredentialOffer.authorizationCode)}`);
  }

  // Append query string if any params exist
  return 0 < criteriaParams.length ? `${baseUrl}?${criteriaParams.join('&')}` : baseUrl;
}

export function validatePayloadAgainstTemplate(template: any, payload: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  const validateAttributes = (attributes: CredentialAttribute[], data: any, path = '') => {
    for (const attr of attributes) {
      const currentPath = path ? `${path}.${attr.key}` : attr.key;
      const value = data?.[attr.key];

      // Check for missing mandatory value
      const isEmpty =
        value === undefined ||
        null === value ||
        ('string' === typeof value && '' === value.trim()) ||
        ('object' === typeof value && !Array.isArray(value) && 0 === Object.keys(value).length);

      if (attr.mandatory && isEmpty) {
        errors.push(`Missing mandatory attribute: ${currentPath}`);
      }

      // Recurse for nested attributes
      if (attr.children && 'object' === typeof value && null !== value) {
        validateAttributes(attr.children, value, currentPath);
      }
    }
  };

  if (
    CredentialFormat.SdJwtVc === template.format ||
    CredentialFormat.JwtVcJsonLd === template.format ||
    CredentialFormat.LdpVc === template.format
  ) {
    validateAttributes((template.attributes as SdJwtTemplate).attributes ?? [], payload);
  } else if (CredentialFormat.Mdoc === template.format) {
    const namespaces = payload?.namespaces;
    if (!namespaces) {
      errors.push('Missing namespaces object in mdoc payload.');
    } else {
      const templateNamespaces = (template.attributes as MdocTemplate).namespaces;
      for (const ns of templateNamespaces ?? []) {
        const nsData = namespaces[ns.namespace];
        if (!nsData) {
          errors.push(`Missing namespace: ${ns.namespace}`);
          continue;
        }
        validateAttributes(ns.attributes, nsData, ns.namespace);
      }
    }
  }

  return { valid: 0 === errors.length, errors };
}

function buildDisclosureFrameFromTemplate(
  attributes: CredentialAttribute[],
  payload?: Record<string, any>
): DisclosureFrame {
  const frame: DisclosureFrame = {};
  const sd: string[] = [];

  for (const attr of attributes) {
    const hasChildren = attr.children && 0 < attr.children.length;

    if (hasChildren) {
      const payloadValue = payload?.[attr.key];
      //todo:
      //1) Need to handle the type validation here to ensure payloadValue is in expected format (object or array of objects)
      //2) Need to add add validation based on template definition (e.g. if template defines an array, payload must be an array, etc.)
      if (Array.isArray(payloadValue)) {
        // Array of objects → [{ _sd: [...] }, ...]
        const childFrame = buildDisclosureFrameFromTemplate(attr.children!);
        frame[attr.key] = payloadValue.map(() => ({ ...childFrame }));
      } else {
        // Plain object → { _sd: [...] }
        const childFrame = buildDisclosureFrameFromTemplate(attr.children!, payloadValue as Record<string, any>);
        const hasChildDisclosure = childFrame._sd?.length || Object.keys(childFrame).some((k) => '_sd' !== k);
        if (hasChildDisclosure) {
          frame[attr.key] = childFrame;
        }
      }
      continue;
    }

    // Root attribute — add to _sd if disclosed
    if (attr.disclose) {
      sd.push(attr.key);
    }
  }

  if (0 < sd.length) {
    frame._sd = sd;
  }
  // console.log('Built disclosure frame:', JSON.stringify(frame, null, 2));
  return frame;
}

function validateCredentialDatesInCertificateWindow(credentialValidityInfo: validityInfo, certificate) {
  // Extract dates from credential
  const credentialValidFrom = new Date(credentialValidityInfo.validFrom);
  const credentialValidTo = new Date(credentialValidityInfo.validUntil);

  // Extract dates from certificate
  const certNotBefore = new Date(certificate.validFrom);
  const certNotAfter = new Date(certificate.expiry);

  // Validate that credential dates are within certificate validity period
  const isCredentialStartValid = credentialValidFrom >= certNotBefore;
  const isCredentialEndValid = credentialValidTo <= certNotAfter;
  const isCredentialDurationValid = credentialValidFrom <= credentialValidTo;

  return {
    isValid: isCredentialStartValid && isCredentialEndValid && isCredentialDurationValid,
    details: {
      credentialStartValid: isCredentialStartValid,
      credentialEndValid: isCredentialEndValid,
      credentialDurationValid: isCredentialDurationValid,
      credentialValidFrom: credentialValidFrom.toISOString(),
      credentialValidTo: credentialValidTo.toISOString(),
      certificateNotBefore: certNotBefore.toISOString(),
      certificateNotAfter: certNotAfter.toISOString()
    }
  };
}

function buildSdJwtCredential(
  credentialRequest: CredentialRequestDtoLike,
  templateRecord: CredentialTemplateRecord,
  signerOptions: ISignerOption[],
  activeCertificateDetails?: X509CertificateRecord[]
): BuiltCredential {
  // For SD-JWT format we expect payload to be a flat map of claims (no namespaces)
  let payloadCopy = { ...(credentialRequest.payload as Record<string, unknown>) };

  // // strip vct if present per requirement
  // delete payloadCopy.vct;

  // Map Prisma SignerOption to builder SignerMethodOption
  // Prisma: DID, X509_P256, X509_ED25519
  // Builder: did, x5c
  let expectedSignerMethod: SignerMethodOption;
  if (templateRecord.signerOption === SignerOption.DID) {
    expectedSignerMethod = SignerMethodOption.DID;
  } else if (
    templateRecord.signerOption === SignerOption.X509_P256 ||
    templateRecord.signerOption === SignerOption.X509_ED25519
  ) {
    expectedSignerMethod = SignerMethodOption.X5C;
  } else {
    throw new UnprocessableEntityException(
      `Unknown signer option "${templateRecord.signerOption}" for template ${templateRecord.id}`
    );
  }

  // Find matching signer option from the available signers
  const templateSignerOption: ISignerOption | undefined = signerOptions?.find((x) => x.method === expectedSignerMethod);
  if (!templateSignerOption) {
    throw new UnprocessableEntityException(
      `Signer option "${expectedSignerMethod}" is not configured for template ${templateRecord.id}`
    );
  }

  if (expectedSignerMethod === SignerMethodOption.X5C && credentialRequest.validityInfo) {
    if (!activeCertificateDetails?.length) {
      throw new UnprocessableEntityException('Active x.509 certificate details are required for x5c signer templates.');
    }
    const certificateDetail = activeCertificateDetails.find(
      (x) => x.certificateBase64 === templateSignerOption.x5c?.[0]
    );
    if (!certificateDetail) {
      throw new UnprocessableEntityException('No active x.509 certificate matches the configured signer option.');
    }

    const validationResult = validateCredentialDatesInCertificateWindow(
      credentialRequest.validityInfo,
      certificateDetail
    );
    if (!validationResult.isValid) {
      throw new UnprocessableEntityException(`${JSON.stringify(validationResult.details)}`);
    }
  }

  if (credentialRequest.validityInfo) {
    const credentialValidFrom = new Date(credentialRequest.validityInfo.validFrom);
    const credentialValidTo = new Date(credentialRequest.validityInfo.validUntil);
    const isCredentialDurationValid = credentialValidFrom <= credentialValidTo;
    if (!isCredentialDurationValid) {
      const errorDetails = {
        credentialDurationValid: isCredentialDurationValid,
        credentialValidFrom: credentialValidFrom.toISOString(),
        credentialValidTo: credentialValidTo.toISOString()
      };
      throw new UnprocessableEntityException(`${JSON.stringify(errorDetails)}`);
    }
    payloadCopy = {
      ...payloadCopy,
      nbf: dateToSeconds(credentialValidFrom),
      exp: dateToSeconds(credentialValidTo)
    };
  }

  const sdJwtTemplate = templateRecord.attributes as SdJwtTemplate;
  payloadCopy.vct = sdJwtTemplate.vct;

  const apiFormat = mapDbFormatToApiFormat(templateRecord.format);
  const idSuffix = formatSuffix(apiFormat);
  const credentialSupportedId = `${templateRecord.name}-${idSuffix}`;

  const disclosureFrame = buildDisclosureFrameFromTemplate(
    sdJwtTemplate.attributes,
    payloadCopy as Record<string, any>
  );
  return {
    credentialSupportedId,
    signerOptions: templateSignerOption ? templateSignerOption : undefined,
    format: apiFormat,
    payload: payloadCopy,
    ...(disclosureFrame ? { disclosureFrame } : {})
  };
}

/** Build an MSO mdoc credential object
 *  - For mdocs we expect the payload to include a `namespaces` map (draft-15 style)
 */
function buildMdocCredential(
  credentialRequest: CredentialRequestDtoLike,
  templateRecord: CredentialTemplateRecord,
  signerOptions: ISignerOption[],
  activeCertificateDetails: X509CertificateRecord[]
): BuiltCredential {
  let incomingPayload = { ...(credentialRequest.payload as Record<string, unknown>) };

  if (
    !credentialRequest.validityInfo ||
    !credentialRequest.validityInfo.validFrom ||
    !credentialRequest.validityInfo.validUntil
  ) {
    throw new UnprocessableEntityException(`${ResponseMessages.oidcIssuerSession.error.missingValidityInfo}`);
  }

  if (!signerOptions?.length || !signerOptions[0].x5c?.length) {
    throw new UnprocessableEntityException('An x5c signer configuration is required for mdoc credentials.');
  }
  if (!activeCertificateDetails?.length) {
    throw new UnprocessableEntityException('Active x.509 certificate details are required for mdoc credentials.');
  }
  const certificateDetail = activeCertificateDetails.find((x) => x.certificateBase64 === signerOptions[0].x5c[0]);
  if (!certificateDetail) {
    throw new UnprocessableEntityException('No active x.509 certificate matches the configured signer option.');
  }
  const validationResult = validateCredentialDatesInCertificateWindow(
    credentialRequest.validityInfo,
    certificateDetail
  );

  if (!validationResult.isValid) {
    throw new UnprocessableEntityException(`${JSON.stringify(validationResult.details)}`);
  }

  // Catch what a wallet would reject, now, instead of after the offer has been used up.
  const mdocProblems = checkMdocIssuance(certificateDetail.certificateBase64, incomingPayload);
  if (0 < mdocProblems.length) {
    throw new UnprocessableEntityException(mdocProblems.join(' '));
  }
  incomingPayload = {
    ...incomingPayload,
    validityInfo: credentialRequest.validityInfo
  };

  const apiFormat = mapDbFormatToApiFormat(templateRecord.format);
  const idSuffix = formatSuffix(apiFormat);
  const credentialSupportedId = `${templateRecord.name}-${idSuffix}`;

  return {
    credentialSupportedId,
    signerOptions: signerOptions ? signerOptions[0] : undefined,
    format: apiFormat,
    payload: incomingPayload
  };
}

const PROOF_TYPE_SCOPE_ERROR =
  'proofType is only supported for VCDM 2.0 ldp_vc credentials (template vcVersion v2 or offer credentialVersion v2.0)';

/**
 * Proof of a VCDM 2.0 ldp_vc credential: the offered credential's proofType, else its template's. The credential is
 * VCDM 2.0 when its template's vcVersion is v2 or the offer's credentialVersion is v2.0. Asking for a proofType on
 * anything else is rejected, while a template's proofType is ignored for VCDM 1.1 credentials (the agent picks
 * Ed25519Signature2018/2020 from the issuer key).
 */
export function resolveVcdm2LdpProofType(
  credentialRequest: CredentialRequestDtoLike,
  templateRecord: CredentialTemplateRecord,
  apiFormat: CredentialFormat,
  credentialVersion?: 'v1.0' | 'v2.0'
): Vcdm2LdpProofType | undefined {
  const isVcdm2 = 'v2.0' === credentialVersion || 'v2' === getTemplateVcVersion(templateRecord.attributes ?? undefined);
  const isVcdm2LdpVc = CredentialFormat.LdpVc === apiFormat && isVcdm2;
  if (credentialRequest.proofType && !isVcdm2LdpVc) {
    throw new BadRequestException(`${PROOF_TYPE_SCOPE_ERROR} (template ${templateRecord.id})`);
  }
  if (!isVcdm2LdpVc) {
    return undefined;
  }
  const templateProofType = (templateRecord.attributes as { proofType?: unknown } | null)?.proofType;
  if (templateProofType && !Object.values(Vcdm2LdpProofType).includes(templateProofType as Vcdm2LdpProofType)) {
    throw new UnprocessableEntityException(
      `Template ${templateRecord.id} has an unsupported proofType "${String(templateProofType)}"`
    );
  }
  return credentialRequest.proofType ?? (templateProofType as Vcdm2LdpProofType | undefined);
}

function buildLdpVcClaimsContext(typeName: string, payload: unknown, templateId: string): CredentialContextEntry {
  try {
    return buildClaimsContext(typeName, payload);
  } catch (error) {
    throw new UnprocessableEntityException(`${(error as Error).message} (template ${templateId})`);
  }
}

function buildJwtVcJsonLdCredential(
  credentialRequest: CredentialRequestDtoLike,
  templateRecord: CredentialTemplateRecord,
  signerOptions: ISignerOption[],
  activeCertificateDetails?: X509CertificateRecord[],
  credentialVersion?: 'v1.0' | 'v2.0'
): BuiltCredential {
  const payloadCopy = { ...(credentialRequest.payload as Record<string, unknown>) };

  let expectedSignerMethod: SignerMethodOption;
  if (templateRecord.signerOption === SignerOption.DID) {
    expectedSignerMethod = SignerMethodOption.DID;
  } else if (
    templateRecord.signerOption === SignerOption.X509_P256 ||
    templateRecord.signerOption === SignerOption.X509_ED25519
  ) {
    expectedSignerMethod = SignerMethodOption.X5C;
  } else {
    throw new UnprocessableEntityException(
      `Unknown signer option "${templateRecord.signerOption}" for template ${templateRecord.id}`
    );
  }

  const templateSignerOption: ISignerOption | undefined = signerOptions?.find((x) => x.method === expectedSignerMethod);
  if (!templateSignerOption) {
    throw new UnprocessableEntityException(
      `Signer option "${expectedSignerMethod}" is not configured for template ${templateRecord.id}`
    );
  }

  if (expectedSignerMethod === SignerMethodOption.X5C && credentialRequest.validityInfo) {
    if (!activeCertificateDetails?.length) {
      throw new UnprocessableEntityException('Active x.509 certificate details are required for x5c signer templates.');
    }
    const certificateDetail = activeCertificateDetails.find(
      (x) => x.certificateBase64 === templateSignerOption.x5c?.[0]
    );
    if (!certificateDetail) {
      throw new UnprocessableEntityException('No active x.509 certificate matches the configured signer option.');
    }

    const validationResult = validateCredentialDatesInCertificateWindow(
      credentialRequest.validityInfo,
      certificateDetail
    );
    if (!validationResult.isValid) {
      throw new UnprocessableEntityException(`${JSON.stringify(validationResult.details)}`);
    }
  }

  let nbf: number | undefined;
  let exp: number | undefined;

  if (credentialRequest.validityInfo) {
    const credentialValidFrom = new Date(credentialRequest.validityInfo.validFrom);
    const credentialValidTo = new Date(credentialRequest.validityInfo.validUntil);
    const isCredentialDurationValid = credentialValidFrom <= credentialValidTo;
    if (!isCredentialDurationValid) {
      const errorDetails = {
        credentialDurationValid: isCredentialDurationValid,
        credentialValidFrom: credentialValidFrom.toISOString(),
        credentialValidTo: credentialValidTo.toISOString()
      };
      throw new UnprocessableEntityException(`${JSON.stringify(errorDetails)}`);
    }
    nbf = dateToSeconds(credentialValidFrom);
    exp = dateToSeconds(credentialValidTo);
  }

  const apiFormat = mapDbFormatToApiFormat(templateRecord.format);
  const idSuffix = formatSuffix(apiFormat);
  const credentialSupportedId = `${templateRecord.name}-${idSuffix}`;
  const vct = (templateRecord.attributes as any)?.vct;
  let typeName = '';
  if ('string' === typeof vct) {
    const cleanVct = vct.replace(/\/+$/, '');
    const lastSlash = cleanVct.lastIndexOf('/');
    typeName = -1 !== lastSlash ? cleanVct.substring(lastSlash + 1) : cleanVct;
  } else {
    typeName = templateRecord.name.replace(/\s+/g, '');
  }

  const jsonLdTemplate = templateRecord.attributes as SdJwtTemplate | undefined;
  const templateContext = jsonLdTemplate?.context;
  const version: VCVersion = getTemplateVcVersion(jsonLdTemplate);

  // `version` is an optional guard; v1 and v1.1 produce the same credential shape
  if (credentialRequest.version && !isSameDataModel(credentialRequest.version, version)) {
    throw new UnprocessableEntityException(
      `Credential version "${credentialRequest.version}" does not match the version "${version}" configured in template ${templateRecord.id}`
    );
  }

  const context = buildCredentialContext(templateContext, version);
  // An offer upgraded to VCDM 2.0 is left out: its signature already covers every claim
  if (CredentialFormat.LdpVc === apiFormat && 'v2' !== version && 'v2.0' !== credentialVersion) {
    // Right after the base context, so the definitions of the template's own context take precedence
    context.splice(1, 0, buildLdpVcClaimsContext(typeName, payloadCopy, templateRecord.id));
  }
  const proofType = resolveVcdm2LdpProofType(credentialRequest, templateRecord, apiFormat, credentialVersion);

  const wrappedPayload: Record<string, any> = {
    '@context': context,
    type: ['VerifiableCredential', typeName],
    credentialSubject: payloadCopy
  };

  if (nbf !== undefined) {
    wrappedPayload.nbf = nbf;
  }
  if (exp !== undefined) {
    wrappedPayload.exp = exp;
  }

  if (credentialRequest.validityInfo) {
    const validFrom = new Date(credentialRequest.validityInfo.validFrom).toISOString();
    const validUntil = new Date(credentialRequest.validityInfo.validUntil).toISOString();
    if ('v2' === version) {
      wrappedPayload.validFrom = validFrom;
      wrappedPayload.validUntil = validUntil;
    } else {
      wrappedPayload.issuanceDate = validFrom;
      wrappedPayload.expirationDate = validUntil;
    }
  } else {
    wrappedPayload['v2' === version ? 'validFrom' : 'issuanceDate'] = new Date().toISOString();
  }

  return {
    credentialSupportedId,
    signerOptions: templateSignerOption ? templateSignerOption : undefined,
    format: apiFormat,
    ...(proofType ? { proofType } : {}),
    payload: wrappedPayload
  };
}

export function buildCredentialOfferPayload(
  dto: CreateOidcCredentialOfferDtoLike,
  templates: credential_templates[],
  issuerDetails?: {
    publicId: string;
    authorizationServerUrl?: string;
  },
  signerOptions?: ISignerOption[],
  activeCertificateDetails?: X509CertificateRecord[]
): CredentialOfferPayload {
  // Index templates by id
  const templatesById = new Map(templates.map((template) => [template.id, template]));

  // Validate template ids
  const missingTemplateIds = dto.credentials.map((c) => c.templateId).filter((id) => !templatesById.has(id));
  if (missingTemplateIds.length) {
    throw new NotFoundException(`Unknown template ids: ${missingTemplateIds.join(', ')}`);
  }

  // Build each credential using the template's format
  const builtCredentials: BuiltCredential[] = dto.credentials.map((credentialRequest) => {
    const templateRecord: credential_templates = templatesById.get(credentialRequest.templateId)!;

    const validationError = validatePayloadAgainstTemplate(templateRecord, credentialRequest.payload);
    if (!validationError.valid) {
      throw new UnprocessableEntityException(`${validationError.errors.join(', ')}`);
    }

    const templateFormat = (templateRecord as any).format ?? 'dc+sd-jwt';
    const apiFormat = mapDbFormatToApiFormat(templateFormat);
    if (credentialRequest.proofType && apiFormat !== CredentialFormat.LdpVc) {
      throw new BadRequestException(`${PROOF_TYPE_SCOPE_ERROR} (template ${templateRecord.id})`);
    }
    if (apiFormat === CredentialFormat.SdJwtVc) {
      return buildSdJwtCredential(credentialRequest, templateRecord, signerOptions, activeCertificateDetails);
    }
    if (apiFormat === CredentialFormat.JwtVcJsonLd || apiFormat === CredentialFormat.LdpVc) {
      return buildJwtVcJsonLdCredential(
        credentialRequest,
        templateRecord,
        signerOptions,
        activeCertificateDetails,
        dto.credentialVersion
      );
    }
    if (apiFormat === CredentialFormat.Mdoc) {
      return buildMdocCredential(credentialRequest, templateRecord, signerOptions, activeCertificateDetails);
    }
    throw new UnprocessableEntityException(`Unsupported template format for ${templateFormat}`);
  });

  // Base envelope: allow explicit publicIssuerId from DTO or fallback to issuerDetails.publicId
  const publicIssuerIdFromDto = dto.publicIssuerId;
  const publicIssuerIdFromIssuerDetails = issuerDetails?.publicId;
  const finalPublicIssuerId = publicIssuerIdFromDto ?? publicIssuerIdFromIssuerDetails;

  const baseEnvelope: BuiltCredentialOfferBase = {
    credentials: builtCredentials,
    ...(finalPublicIssuerId ? { publicIssuerId: finalPublicIssuerId } : {}),
    isRevocable: dto.isRevocable,
    ...('v2.0' === dto.credentialVersion ? { version: 'v2.0' as const } : {})
  };

  // Determine which authorization flow to return:
  // Priority:
  // 1) If authorizationType is 'noAuth', return empty preAuthorizedCodeFlowConfig (no txCode, no authorizationServerUrl)
  // 2) If issuerDetails.authorizationServerUrl is provided, return preAuthorizedCodeFlowConfig using DEFAULT_TXCODE
  // 3) Else fall back to flows present in DTO (still enforce XOR)
  if (dto.authorizationType === AuthenticationType.NO_AUTH) {
    return {
      ...baseEnvelope,
      preAuthorizedCodeFlowConfig: {}
    };
  }

  const overrideAuthorizationServerUrl = issuerDetails?.authorizationServerUrl;
  if (overrideAuthorizationServerUrl) {
    if ('string' !== typeof overrideAuthorizationServerUrl || '' === overrideAuthorizationServerUrl.trim()) {
      throw new BadRequestException('issuerDetails.authorizationServerUrl must be a non-empty string when provided');
    }
    return {
      ...baseEnvelope,
      preAuthorizedCodeFlowConfig: {
        txCode: DEFAULT_TXCODE,
        authorizationServerUrl: overrideAuthorizationServerUrl
      }
    };
  }

  // No override provided — use what DTO carries (must be XOR)
  const hasPreAuthFromDto = Boolean(dto.preAuthorizedCodeFlowConfig);
  const hasAuthCodeFromDto = Boolean(dto.authorizationCodeFlowConfig);
  if (hasPreAuthFromDto === hasAuthCodeFromDto) {
    throw new BadRequestException('Provide exactly one of preAuthorizedCodeFlowConfig or authorizationCodeFlowConfig.');
  }
  if (hasPreAuthFromDto) {
    return {
      ...baseEnvelope,
      preAuthorizedCodeFlowConfig: dto.preAuthorizedCodeFlowConfig!
    };
  }
  return {
    ...baseEnvelope,
    authorizationCodeFlowConfig: dto.authorizationCodeFlowConfig!
  };
}
