import {
  CredentialBindingMode,
  CredentialBindingPolicy,
  Oid4vcCredentialType
} from '@credebl/common/interfaces/cloud-wallet.interface';
import { IsNotSQLInjection, trim } from '@credebl/common/cast.helper';
import {
  isMlDsaAlgorithm,
  isPqcPreviewEnabled,
  PQC_PREVIEW_DISABLED_MESSAGE
} from '@credebl/common/utils/pqc-preview.util';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  Validate,
  ValidateNested
} from 'class-validator';

export class ResolveCredentialOfferDto {
  @ApiProperty({ example: 'openid-credential-offer://?credential_offer=...', description: 'Credential offer URI' })
  @IsString({ message: 'credentialOfferUri must be a string' })
  @IsNotEmpty({ message: 'please provide valid credentialOfferUri' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'credentialOfferUri is required.' })
  credentialOfferUri!: string;

  userId?: string;

  email?: string;
}

export class AuthorizationRequestDto {
  @ApiProperty({ example: 'openid-credential-offer://?credential_offer=...', description: 'Credential offer URI' })
  @IsString({ message: 'credentialOfferUri must be a string' })
  @IsNotEmpty({ message: 'please provide valid credentialOfferUri' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'credentialOfferUri is required.' })
  credentialOfferUri!: string;

  @ApiProperty({
    example: ['UniversityDegreeCredential'],
    description: 'Credential configuration ids to request',
    type: [String]
  })
  @IsArray({ message: 'credentialsToRequest must be an array' })
  @ArrayNotEmpty({ message: 'credentialsToRequest should not be empty' })
  @IsString({ each: true, message: 'credentialsToRequest must be an array of strings' })
  credentialsToRequest!: string[];

  userId?: string;

  email?: string;
}

const DID_URL_PATTERN = /^did:[a-z0-9]+:\S+$/i;

/**
 * Longest DID URL accepted for holder binding. An ML-DSA did:key carries the whole public key, and its DID URL
 * repeats it as the fragment: about 7,000 characters for ML-DSA-87.
 */
export const MAX_HOLDER_DID_URL_LENGTH = 8192;

/**
 * Mirror of the agent-controller `binding` object. It is validated at the platform boundary and forwarded
 * unchanged; the platform never derives binding options from its primary DID suggestion.
 */
/** ML-DSA (post-quantum) holder keys are a preview: refused unless PQC_PREVIEW_ENABLED is on. */
@ValidatorConstraint({ name: 'pqcPreviewSignatureAlgorithm', async: false })
export class PqcPreviewSignatureAlgorithmConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return !isMlDsaAlgorithm(value) || isPqcPreviewEnabled();
  }

  defaultMessage(): string {
    return PQC_PREVIEW_DISABLED_MESSAGE;
  }
}

export class CredentialBindingOptionsDto {
  @ApiProperty({
    enum: ['new-key', 'existing-did'],
    example: 'new-key',
    description: 'Create a fresh key (default) or bind to a DID of the holder tenant'
  })
  @IsIn(['new-key', 'existing-did'], { message: 'INVALID_BINDING_MODE' })
  mode!: CredentialBindingMode;

  @ApiPropertyOptional({
    example: 'did:web:holder.example.com#key-1',
    description: 'Required for existing-did; must be absent for new-key'
  })
  @IsOptional()
  @IsString({ message: 'binding.holderDidUrl must be a string' })
  @Matches(DID_URL_PATTERN, { message: 'binding.holderDidUrl must be a DID or DID URL' })
  @MaxLength(MAX_HOLDER_DID_URL_LENGTH, {
    message: `binding.holderDidUrl must be at most ${MAX_HOLDER_DID_URL_LENGTH} characters`
  })
  holderDidUrl?: string;

  @ApiPropertyOptional({
    enum: ['require', 'prefer'],
    example: 'require',
    description: 'Used with existing-did. require fails on mismatch; prefer falls back to a fresh key'
  })
  @IsOptional()
  @IsIn(['require', 'prefer'], { message: 'binding.policy must be one of require, prefer' })
  policy?: CredentialBindingPolicy;

  @ApiPropertyOptional({
    example: 'did:jwk',
    description: 'Only valid for new-key; checked against issuer metadata by agent-controller'
  })
  @IsOptional()
  @IsString({ message: 'binding.didMethod must be a string' })
  @MaxLength(64, { message: 'binding.didMethod must be at most 64 characters' })
  didMethod?: string;

  @ApiPropertyOptional({
    example: 'EdDSA',
    description:
      'Only valid for new-key; checked against issuer metadata and KMS by agent-controller. ML-DSA-44, ML-DSA-65 and ML-DSA-87 (post-quantum, preview) need PQC_PREVIEW_ENABLED=true and are never chosen unless asked for here.'
  })
  @IsOptional()
  @IsString({ message: 'binding.signatureAlgorithm must be a string' })
  @MaxLength(64, { message: 'binding.signatureAlgorithm must be at most 64 characters' })
  @Validate(PqcPreviewSignatureAlgorithmConstraint)
  signatureAlgorithm?: string;
}

/** Enforces the cross-field and flat/nested binding rules from the design spec. */
@ValidatorConstraint({ name: 'credentialBindingConsistency', async: false })
export class CredentialBindingConsistencyConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const request = args.object as RequestCredentialDto;
    const { binding } = request;

    if (!binding || !['new-key', 'existing-did'].includes(binding.mode)) {
      return true;
    }

    if ('existing-did' === binding.mode) {
      if (!binding.holderDidUrl || binding.didMethod || binding.signatureAlgorithm) {
        return false;
      }
      return !request.holderDidUrl || request.holderDidUrl === binding.holderDidUrl;
    }

    return !binding.holderDidUrl && !request.holderDidUrl;
  }

  defaultMessage(args: ValidationArguments): string {
    const request = args.object as RequestCredentialDto;
    const { binding } = request;

    if ('existing-did' === binding?.mode) {
      if (!binding.holderDidUrl) {
        return 'MISSING_HOLDER_DID_URL';
      }
      if (binding.didMethod || binding.signatureAlgorithm) {
        return 'INVALID_BINDING_OPTIONS';
      }
    }

    if (binding?.holderDidUrl || request.holderDidUrl) {
      return 'CONFLICTING_HOLDER_DID_URL';
    }

    return 'INVALID_BINDING_OPTIONS';
  }
}

export class RequestCredentialDto {
  @ApiProperty({ example: 'openid-credential-offer://?credential_offer=...', description: 'Credential offer URI' })
  @IsString({ message: 'credentialOfferUri must be a string' })
  @IsNotEmpty({ message: 'please provide valid credentialOfferUri' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'credentialOfferUri is required.' })
  credentialOfferUri!: string;

  @ApiProperty({
    example: ['UniversityDegreeCredential'],
    description: 'Credential configuration ids to request',
    type: [String]
  })
  @IsArray({ message: 'credentialsToRequest must be an array' })
  @ArrayNotEmpty({ message: 'credentialsToRequest should not be empty' })
  @IsString({ each: true, message: 'credentialsToRequest must be an array of strings' })
  credentialsToRequest!: string[];

  @ApiPropertyOptional({ example: 'authorization-code', description: 'Authorization code from the issuer' })
  @IsOptional()
  @IsString({ message: 'authorizationCode must be a string' })
  @Transform(({ value }) => trim(value))
  authorizationCode?: string;

  @ApiPropertyOptional({ example: 'pkce-code-verifier', description: 'PKCE code verifier' })
  @IsOptional()
  @IsString({ message: 'codeVerifier must be a string' })
  @Transform(({ value }) => trim(value))
  codeVerifier?: string;

  @ApiPropertyOptional({ example: '123456', description: 'Transaction code (pre-authorized code flow)' })
  @IsOptional()
  @IsString({ message: 'txCode must be a string' })
  @Transform(({ value }) => trim(value))
  txCode?: string;

  @ApiPropertyOptional({
    example: 'did:web:example.com:holders:alice#key-1',
    description:
      'DID URL of a DID in the wallet. The credentials are bound to its key instead of a new key, for example a did:web whose key was imported from the holder certificate'
  })
  @IsOptional()
  @IsString({ message: 'holderDidUrl must be a string' })
  @Transform(({ value }) => trim(value))
  @Matches(/^did:[a-z0-9]+:\S+$/i, { message: 'holderDidUrl must be a DID or DID URL' })
  @MaxLength(MAX_HOLDER_DID_URL_LENGTH, {
    message: `holderDidUrl must be at most ${MAX_HOLDER_DID_URL_LENGTH} characters`
  })
  holderDidUrl?: string;

  @ApiPropertyOptional({
    enum: ['require', 'prefer'],
    example: 'require',
    description:
      'Used with holderDidUrl. require (default) fails when the issuer cannot bind to the DID; prefer falls back to a new key'
  })
  @IsOptional()
  @IsIn(['require', 'prefer'], { message: 'bindingPolicy must be one of require, prefer' })
  bindingPolicy?: 'require' | 'prefer';

  @ApiPropertyOptional({
    type: CredentialBindingOptionsDto,
    description:
      'Per-offer binding choice, forwarded unchanged to agent-controller. Use instead of, or consistently with, the flat holderDidUrl/bindingPolicy fields.'
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CredentialBindingOptionsDto)
  @Validate(CredentialBindingConsistencyConstraint)
  binding?: CredentialBindingOptionsDto;

  @ApiPropertyOptional({
    example: true,
    description: 'Send the credential_accepted notification to the issuer. Defaults to true.'
  })
  @IsOptional()
  @IsBoolean({ message: 'sendNotification must be a boolean' })
  sendNotification?: boolean;

  userId?: string;

  email?: string;
}

export class ResolveProofRequestDto {
  @ApiProperty({ example: 'openid4vp://?request_uri=...', description: 'Proof request URI' })
  @IsString({ message: 'proofRequestUri must be a string' })
  @IsNotEmpty({ message: 'please provide valid proofRequestUri' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'proofRequestUri is required.' })
  proofRequestUri!: string;

  @ApiPropertyOptional({ description: 'OpenID4VP authorization request options' })
  @IsOptional()
  @IsObject({ message: 'options must be an object' })
  options?: object;

  userId?: string;

  email?: string;
}

export class AcceptOid4vpProofRequestDto {
  @ApiProperty({ example: 'openid4vp://?request_uri=...', description: 'Proof request URI' })
  @IsString({ message: 'proofRequestUri must be a string' })
  @IsNotEmpty({ message: 'please provide valid proofRequestUri' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'proofRequestUri is required.' })
  proofRequestUri!: string;

  @ApiPropertyOptional({ description: 'OpenID4VP authorization request options' })
  @IsOptional()
  @IsObject({ message: 'options must be an object' })
  options?: object;

  userId?: string;

  email?: string;
}

export class DecodeMdocDto {
  @ApiProperty({ description: 'Base64URL encoded mDoc' })
  @IsString({ message: 'base64Url must be a string' })
  @IsNotEmpty({ message: 'please provide valid base64Url' })
  @Transform(({ value }) => trim(value))
  base64Url!: string;

  userId?: string;

  email?: string;
}

export class DecodeSdJwtDto {
  @ApiProperty({ description: 'SD-JWT to decode' })
  @IsString({ message: 'jwt must be a string' })
  @IsNotEmpty({ message: 'please provide valid jwt' })
  @Transform(({ value }) => trim(value))
  jwt!: string;

  userId?: string;

  email?: string;
}

export class DeleteHolderCredentialDto {
  @ApiProperty({ enum: Oid4vcCredentialType, example: Oid4vcCredentialType.SD_JWT_VC, description: 'Credential type' })
  @IsEnum(Oid4vcCredentialType, { message: 'credentialType must be one of sd-jwt-vc, mso_mdoc, w3c-vc' })
  @IsNotEmpty({ message: 'please provide valid credentialType' })
  credentialType!: Oid4vcCredentialType;

  @ApiProperty({ example: 'credential-id', description: 'Credential identifier' })
  @IsString({ message: 'credentialId must be a string' })
  @IsNotEmpty({ message: 'please provide valid credentialId' })
  @Transform(({ value }) => trim(value))
  @IsNotSQLInjection({ message: 'credentialId is required.' })
  credentialId!: string;

  userId?: string;

  email?: string;
}
