import { Prisma, SignerOption } from '@prisma/client';
import { AttributeType, CredentialFormat, Vcdm2LdpProofType } from '@credebl/enum/enum';
import { VCVersion } from '@credebl/common/vc';
export interface SdJwtTemplate {
  vct: string;
  schemaUrl?: string;
  context?: string[];
  vcVersion?: VCVersion;
  cryptographicBindingMethods?: string[];
  /** ldp_vc only: proof of VCDM 2.0 credentials offered from the template */
  proofType?: Vcdm2LdpProofType;
  attributes: CredentialAttribute[];
}

export interface MdocTemplate {
  doctype: string;
  namespaces: {
    namespace: string;
    attributes: CredentialAttribute[];
  }[];
}

export interface CreateCredentialTemplate {
  name: string;
  description?: string;
  signerOption?: SignerOption;
  format: CredentialFormat;
  canBeRevoked: boolean;
  appearance?: Prisma.JsonValue;
  issuerId: string;
  template: SdJwtTemplate | MdocTemplate;
  noticeUrl?: string;
}

export interface UpdateCredentialTemplate extends Partial<CreateCredentialTemplate> {}

export interface ClaimDisplay {
  name: string;
  locale?: string;
}

export interface Claim {
  path?: string[];
  display?: ClaimDisplay[];
  mandatory?: boolean;
}

export interface CredentialAttribute {
  key: string;
  mandatory?: boolean;
  value_type: AttributeType;
  disclose?: boolean;
  children?: CredentialAttribute[];
  display?: ClaimDisplay[];
}
