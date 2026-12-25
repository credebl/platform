/* eslint-disable no-mixed-operators */
/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable @typescript-eslint/naming-convention, @typescript-eslint/explicit-function-return-type, @typescript-eslint/explicit-module-boundary-types, camelcase */
import {
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
  registerDecorator,
  ValidationOptions,
  ArrayMinSize,
  IsInt,
  Min,
  IsIn,
  IsUrl,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
  Validate,
  IsDate,
  IsBoolean,
  ArrayNotEmpty,
  IsUUID,
  IsEnum
} from 'class-validator';
import { Vcdm2LdpProofType } from '@credebl/enum/enum';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VCVersion, SUPPORTED_VC_VERSIONS } from '@credebl/common/vc';
import { Type } from 'class-transformer';
import { dateToSeconds } from '@credebl/common/date-only';

/* ========= disclosureFrame custom validator ========= */
function isDisclosureFrameValue(v: unknown): boolean {
  if ('boolean' === typeof v) {
    return true;
  }
  if (v && 'object' === typeof v && !Array.isArray(v)) {
    return Object.values(v as Record<string, unknown>).every((x) => 'boolean' === typeof x);
  }
  return false;
}

export function IsDisclosureFrame(options?: ValidationOptions) {
  return function (object: unknown, propertyName: string) {
    registerDecorator({
      name: 'IsDisclosureFrame',
      target: (object as object).constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          if (value === undefined) {
            return true;
          } // optional
          if (!value || 'object' !== typeof value || Array.isArray(value)) {
            return false;
          }
          return Object.values(value as Record<string, unknown>).every(isDisclosureFrameValue);
        },
        defaultMessage() {
          return 'disclosureFrame must be a map of booleans or nested maps of booleans';
        }
      }
    });
  };
}

/* ========= Auth flow DTOs ========= */
export class TxCodeDto {
  @ApiPropertyOptional({ example: 'test abc' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 4 })
  @IsInt()
  @Min(1)
  length!: number;

  @ApiProperty({ example: 'numeric', enum: ['numeric'] })
  @IsString()
  @IsIn(['numeric'])
  input_mode!: 'numeric';
}

export class PreAuthorizedCodeFlowConfigDto {
  @ApiProperty({ type: TxCodeDto })
  @ValidateNested()
  @Type(() => TxCodeDto)
  txCode!: TxCodeDto;

  @ApiProperty({
    example: 'http://localhost:4001/oid4vci/abc-gov',
    description: 'AS (Authorization Server) base URL'
  })
  @IsUrl({ require_tld: false })
  authorizationServerUrl!: string;
}

export class AuthorizationCodeFlowConfigDto {
  @ApiProperty({
    example: 'https://id.example.com/realms/issuer',
    description: 'AS (Authorization Server) base URL'
  })
  @IsUrl({ require_tld: false })
  authorizationServerUrl!: string;
}

/* ========= XOR class-level validator (exactly one config) ========= */
@ValidatorConstraint({ name: 'ExactlyOneOf', async: false })
class ExactlyOneOfConstraint implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments) {
    const obj = args.object as Record<string, unknown>;
    const keys = (args.constraints ?? []) as string[];
    const present = keys.filter((k) => obj[k] !== undefined && null !== obj[k]);
    return 1 === present.length;
  }
  defaultMessage(args: ValidationArguments) {
    const keys = (args.constraints ?? []) as string[];
    return `Exactly one of [${keys.join(', ')}] must be provided (not both, not neither).`;
  }
}
function ExactlyOneOf(keys: string[], options?: ValidationOptions) {
  return Validate(ExactlyOneOfConstraint, keys, options);
}

export class ValidityInfo {
  @ApiProperty({
    example: '2025-04-23T14:34:09.188Z',
    required: true
  })
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  validFrom: Date;

  @ApiProperty({
    example: '2026-05-03T14:34:09.188Z',
    required: true
  })
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  validUntil: Date;
}

/* ========= Request DTOs ========= */
export class ReissueCredentialOfferDto {
  @ApiPropertyOptional({
    type: ValidityInfo,
    description:
      'The validity of the new mDoc credentials. Defaults to the same length as before, starting now. It must fit the validity of the signing certificate.'
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ValidityInfo)
  validityInfo?: ValidityInfo;
}

export class StatusListEntryDto {
  @ApiProperty({
    example: '8f14e45f-ceea-467a-9a3b-1c2d3e4f5a6b',
    description: 'Id of the status list holding the credential'
  })
  @IsString()
  @IsUUID()
  listId: string;

  @ApiProperty({ example: 123, description: 'Index of the credential on the status list' })
  @IsInt()
  @Min(0)
  index: number;
}

const DEFAULT_REVOKE_MAX_ENTRIES = 100;

/** Most status list entries one revoke request may select: REVOKE_MAX_ENTRIES, or 100 when it is not a positive integer. */
function revokeMaxEntries(): number {
  const configured = Number(process.env.REVOKE_MAX_ENTRIES);
  return Number.isInteger(configured) && 0 < configured ? configured : DEFAULT_REVOKE_MAX_ENTRIES;
}

/** Like ArrayMaxSize, but reads the limit per request: this file is loaded before main.ts loads .env. */
function MaxRevokeEntries(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'maxRevokeEntries',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return Array.isArray(value) && value.length <= revokeMaxEntries();
        },
        defaultMessage(): string {
          return `$property must contain no more than ${revokeMaxEntries()} elements`;
        }
      }
    });
  };
}

export class RevokeCredentialDto {
  @ApiPropertyOptional({
    type: [StatusListEntryDto],
    description:
      'The credentials of the session to revoke, by status list entry (at most REVOKE_MAX_ENTRIES, 100 by default). Leave out to revoke every credential of the session.'
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @MaxRevokeEntries()
  @ValidateNested({ each: true })
  @Type(() => StatusListEntryDto)
  entries?: StatusListEntryDto[];
}

export class CredentialRequestDto {
  @ApiProperty({
    example: 'c49bdee0-d028-4595-85dc-177c85ea391c',
    description: 'Must match credential template id'
  })
  @IsString()
  @IsNotEmpty()
  templateId!: string;

  @ApiProperty({
    description: 'Dynamic claims object',
    example: { name: 'Garry', DOB: '2000-01-01', additionalProp3: 'Africa' },
    type: 'object',
    additionalProperties: true
  })
  @IsObject()
  payload!: Record<string, unknown>;

  @ApiPropertyOptional({
    example: { validFrom: '2025-04-23T14:34:09.188Z', validUntil: '2026-05-03T14:34:09.188Z' },
    required: false
  })
  @IsOptional()
  validityInfo?: ValidityInfo;

  @ApiPropertyOptional({
    enum: SUPPORTED_VC_VERSIONS,
    description:
      'Optional guard for jwt_vc_json-ld/ldp_vc templates: the credential version always comes from the template (vcVersion), and the request is rejected when this value does not match it. v1 and v1.1 are treated as the same version.'
  })
  @IsOptional()
  @IsIn(SUPPORTED_VC_VERSIONS, { message: 'VC version must be one of v1, v1.1, v2' })
  version?: VCVersion;

  @ApiPropertyOptional({ enum: ['v1.0', 'v2.0'], default: 'v1.0' })
  @IsOptional()
  @IsIn(['v1.0', 'v2.0'], { message: 'credentialVersion must be v1.0 or v2.0' })
  credentialVersion?: 'v1.0' | 'v2.0';

  @ApiPropertyOptional({
    enum: Vcdm2LdpProofType,
    description:
      'Proof of this credential when it is a VCDM 2.0 ldp_vc (template vcVersion v2, or offer credentialVersion v2.0). Overrides the proofType of the template; without either the agent uses eddsa-jcs-2022'
  })
  @IsOptional()
  @IsEnum(Vcdm2LdpProofType)
  proofType?: Vcdm2LdpProofType;
}

export class CreateOidcCredentialOfferDto {
  @ApiProperty({
    type: [CredentialRequestDto],
    description: 'At least one credential to be issued.'
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CredentialRequestDto)
  credentials!: CredentialRequestDto[];

  @ApiProperty({
    example: 'preAuthorizedCodeFlow',
    enum: ['preAuthorizedCodeFlow', 'authorizationCodeFlow', 'noAuth'],
    description: 'Authorization type'
  })
  @IsString()
  @IsIn(['preAuthorizedCodeFlow', 'authorizationCodeFlow', 'noAuth'])
  authorizationType!: 'preAuthorizedCodeFlow' | 'authorizationCodeFlow' | 'noAuth';

  @ApiPropertyOptional({
    example: 'https://dev-consent.sovio.id/api/consent-notice/CN-OGL70CWB',
    description: 'Optional notice URL to attach in the response when multiple credentials are offered.'
  })
  @IsOptional()
  @IsUrl()
  noticeUrl?: string;

  issuerId?: string;

  @ApiPropertyOptional({ example: true, description: 'Flag to enable revocation for the issued credentials' })
  @IsOptional()
  @IsBoolean()
  isRevocable?: boolean = false;

  @ApiPropertyOptional({ enum: ['v1.0', 'v2.0'], default: 'v1.0' })
  @IsOptional()
  @IsIn(['v1.0', 'v2.0'], { message: 'credentialVersion must be v1.0 or v2.0' })
  credentialVersion?: 'v1.0' | 'v2.0';
}

export class GetAllCredentialOfferDto {
  @ApiProperty({ required: false, example: 'credebl university' })
  @IsOptional()
  publicIssuerId: string = '';

  @ApiProperty({ required: false, example: '568345' })
  @IsOptional()
  preAuthorizedCode: string = '';

  @ApiProperty({ required: false, example: 'openid-credential-offer://?credential_offer_uri=http%3A%2F%2.....' })
  @IsOptional()
  credentialOfferUri: string = '';

  @ApiProperty({ required: false, example: 'Bob' })
  @IsOptional()
  authorizationCode: string = '';
}

export class UpdateCredentialRequestDto {
  @ApiPropertyOptional({
    description: 'Issuer metadata (any valid JSON object)',
    type: 'object',
    additionalProperties: true
  })
  @IsOptional()
  @IsObject()
  issuerMetadata?: Record<string, unknown>;

  issuerId?: string;

  credentialOfferId?: string;
}

export class SignerOptionsDto {
  @IsString()
  @IsIn(['did', 'x5c'], { message: 'method must be either "did" or "x5c"' })
  method: string;

  @IsString()
  @IsOptional()
  did?: string;

  @IsArray()
  @IsOptional()
  x5c?: string[];
}

export class CredentialDto {
  @ApiProperty({
    description: 'Unique ID of the supported credential',
    example: 'DrivingLicenseCredential-mdoc'
  })
  @IsString()
  credentialSupportedId: string;

  @ApiProperty({
    description: 'Signer options for credential issuance',
    example: {
      method: 'x5c',
      x5c: [
        'MIIB3jCCAZCgAwIBAgIQQfBdIK9v3TIzKR+1HjlixDAFBgMrZXAwJDEUMBIGA1UEAxMLRFkgdGVzdCBvcmcxDDAKBgNVBAYTA0lORDAeFw0yNTA5MjQwMDAwMDBaFw0yODA5MjQwMDAwMDBaMCQxFDASBgNVBAMTC0RZIHRlc3Qgb3JnMQwwCgYDVQQGEwNJTkQwKjAFBgMrZXADIQDIkLycOlkHP6+MG4rprj8fyxRfwqhH8Xx9v0XxCd175aOB1zCB1DAdBgNVHQ4EFgQUbqjjbQgbAx3lPjkPBVQwvvF14agwDgYDVR0PAQH/BAQDAgGGMBUGA1UdJQEB/wQLMAkGByiBjF0FAQIwOwYDVR0SBDQwMoIXaHR0cDovL3Rlc3QuZXhhbXBsZS5jb22GF2h0dHA6Ly90ZXN0LmV4YW1wbGUuY29tMDsGA1UdEQQ0MDKCF2h0dHA6Ly90ZXN0LmV4YW1wbGUuY29thhdodHRwOi8vdGVzdC5leGFtcGxlLmNvbTASBgNVHRMBAf8ECDAGAQH/AgEAMAUGAytlcANBALTqC64XSTRUoMmwYbCD/z46U/Je6IeQsh6qq4qXh+wfnMIfJMvLQnG+nMkfeAs3zYAwjK6sCZ/7lHkEJnYObQ4='
      ]
    }
  })
  @ValidateNested()
  @Type(() => SignerOptionsDto)
  signerOptions: SignerOptionsDto;

  @ApiProperty({
    description: 'Credential format type',
    enum: ['mso_mdoc', 'vc+sd-jwt', 'jwt_vc_json-ld', 'ldp_vc'],
    example: 'mso_mdoc'
  })
  @IsString()
  @IsIn(['mso_mdoc', 'vc+sd-jwt', 'jwt_vc_json-ld', 'ldp_vc'], {
    message: 'format must be either "mso_mdoc", "vc+sd-jwt", "jwt_vc_json-ld" or "ldp_vc"'
  })
  format: string;

  @ApiPropertyOptional({
    enum: Vcdm2LdpProofType,
    description:
      'Proof of a VCDM 2.0 ldp_vc credential (offer credentialVersion v2.0, or a payload with the credentials/v2 context); the agent uses eddsa-jcs-2022 when it is left out'
  })
  @IsOptional()
  @IsEnum(Vcdm2LdpProofType)
  proofType?: Vcdm2LdpProofType;

  @ApiProperty({
    description: 'Credential payload (namespace data, validity info, etc.)',
    example: [
      {
        namespaces: {
          'org.iso.23220.photoID.1': {
            birth_date: '1970-02-14',
            family_name: 'Müller-Lüdenscheid',
            given_name: 'Ford Praxibetel',
            document_number: 'LA001801M'
          }
        },
        validityInfo: {
          validFrom: '2025-04-23T14:34:09.188Z',
          validUntil: '2026-05-03T14:34:09.188Z'
        }
      },
      {
        full_name: 'Garry',
        address: {
          street_address: 'M.G. Road',
          locality: 'Pune',
          country: 'India'
        },
        iat: 1698151532,
        nbf: dateToSeconds(new Date()),
        exp: dateToSeconds(new Date(Date.now() + 157680000000))
      }
    ]
  })
  @ValidateNested()
  payload: object;
}

export class CreateCredentialOfferD2ADto {
  @ApiProperty({
    description: 'Public identifier of the issuer visible to verifiers and wallets.',
    example: 'dy-gov'
  })
  @IsString()
  publicIssuerId: string;

  @ApiProperty({
    description: 'List of credentials to be issued under this offer.',
    type: [CredentialDto],
    example: [
      {
        credentialSupportedId: 'DrivingLicenseCredential-mdoc',
        signerOptions: {
          method: 'x5c',
          x5c: [
            'MIIB3jCCAZCgAwIBAgIQQfBdIK9v3TIzKR+1HjlixDAFBgMrZXAwJDEUMBIGA1UEAxMLRFkgdGVzdCBvcmcxDDAKBgNVBAYTA0lORDAeFw0yNTA5MjQwMDAwMDBaFw0yODA5MjQwMDAwMDBaMCQxFDASBgNVBAMTC0RZIHRlc3Qgb3JnMQwwCgYDVQQGEwNJTkQwKjAFBgMrZXADIQDIkLycOlkHP6+MG4rprj8fyxRfwqhH8Xx9v0XxCd175aOB1zCB1DAdBgNVHQ4EFgQUbqjjbQgbAx3lPjkPBVQwvvF14agwDgYDVR0PAQH/BAQDAgGGMBUGA1UdJQEB/wQLMAkGByiBjF0FAQIwOwYDVR0SBDQwMoIXaHR0cDovL3Rlc3QuZXhhbXBsZS5jb22GF2h0dHA6Ly90ZXN0LmV4YW1wbGUuY29tMDsGA1UdEQQ0MDKCF2h0dHA6Ly90ZXN0LmV4YW1wbGUuY29thhdodHRwOi8vdGVzdC5leGFtcGxlLmNvbTASBgNVHRMBAf8ECDAGAQH/AgEAMAUGAytlcANBALTqC64XSTRUoMmwYbCD/z46U/Je6IeQsh6qq4qXh+wfnMIfJMvLQnG+nMkfeAs3zYAwjK6sCZ/7lHkEJnYObQ4='
          ]
        },
        format: 'mso_mdoc',
        payload: {
          namespaces: {
            'org.iso.23220.photoID.1': {
              birth_date: '1970-02-14',
              family_name: 'Müller-Lüdenscheid',
              given_name: 'Ford Praxibetel',
              document_number: 'LA001801M'
            }
          },
          validityInfo: {
            validFrom: '2025-04-23T14:34:09.188Z',
            validUntil: '2026-05-03T14:34:09.188Z'
          }
        }
      }
    ]
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CredentialDto)
  credentials: CredentialDto[];

  @ApiPropertyOptional({
    description: 'Pre-Authorized Code Flow configuration. Provide this OR authorizationCodeFlowConfig (XOR rule).',
    type: PreAuthorizedCodeFlowConfigDto,
    example: {
      preAuthorizedCode: 'abcd1234xyz',
      txCode: {
        length: 8,
        inputMode: 'numeric'
      },
      userPinRequired: true
    }
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PreAuthorizedCodeFlowConfigDto)
  preAuthorizedCodeFlowConfig?: PreAuthorizedCodeFlowConfigDto;

  @ApiPropertyOptional({
    description: 'Authorization Code Flow configuration. Provide this OR preAuthorizedCodeFlowConfig (XOR rule).',
    type: AuthorizationCodeFlowConfigDto,
    example: {
      clientId: 'wallet-app',
      redirectUri: 'https://wallet.example.org/callback',
      scope: 'openid vc_authn',
      state: 'xyz-987654321'
    }
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AuthorizationCodeFlowConfigDto)
  authorizationCodeFlowConfig?: AuthorizationCodeFlowConfigDto;

  @ApiPropertyOptional({
    description: 'Internal identifier of the issuer (optional, for backend use).',
    example: 'issuer-12345'
  })
  @IsOptional()
  issuerId?: string;

  @ApiPropertyOptional({ example: true, description: 'Flag to enable revocation for the issued credentials' })
  @IsOptional()
  @IsBoolean()
  isRevocable?: boolean = false;

  @ApiPropertyOptional({ enum: ['v1.0', 'v2.0'], default: 'v1.0' })
  @IsOptional()
  @IsIn(['v1.0', 'v2.0'], { message: 'credentialVersion must be v1.0 or v2.0' })
  credentialVersion?: 'v1.0' | 'v2.0';

  @ExactlyOneOf(['preAuthorizedCodeFlowConfig', 'authorizationCodeFlowConfig'], {
    message: 'Provide exactly one of preAuthorizedCodeFlowConfig or authorizationCodeFlowConfig.'
  })
  private readonly _exactlyOne?: unknown;
}
