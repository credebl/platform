import { CloudWalletType } from '../../../enum/src/enum';
import { $Enums } from '@prisma/client';

export class ICreateCloudWallet {
  label: string;
  connectionImageUrl?: string;
  email?: string;
  userId?: string;
}

export interface ICloudWalletDetails {
  label: string;
  tenantId: string;
  email?: string;
  type: CloudWalletType;
  createdBy: string;
  lastChangedBy: string;
  userId: string;
  agentEndpoint?: string;
  agentApiKey?: string;
  key?: string;
  connectionImageUrl?: string;
}

export interface IStoredWalletDetails {
  email: string;
  connectionImageUrl: string;
  createDateTime: Date;
  id: string;
  tenantId: string;
  label: string;
  lastChangedDateTime: Date;
}

export interface IReceiveInvitation {
  alias?: string;
  label?: string;
  imageUrl?: string;
  autoAcceptConnection?: boolean;
  autoAcceptInvitation?: boolean;
  reuseConnection?: boolean;
  acceptInvitationTimeoutMs?: number;
  ourDid?: string;
  invitationUrl: string;
  email?: string;
  userId?: string;
}

export interface IAcceptOffer {
  autoAcceptCredential?: string;
  comment?: string;
  credentialRecordId: string;
  credentialFormats?: object;
  email?: string;
  userId?: string;
}

export interface ICreateCloudWalletDid {
  seed?: string;
  keyType: string;
  method: string;
  network?: string;
  domain?: string;
  role?: string;
  /** @deprecated Legacy plaintext did:polygon key, rejected by the gateway. Use `encryptedKey`. */
  privatekey?: string;
  encryptedKey?: { sessionId: string; jwe: string };
  endpoint?: string;
  did?: string;
  endorserDid?: string;
  email?: string;
  userId?: string;
}
export interface ICreateCloudWalletDidImportSession {
  method: string;
  email?: string;
  userId?: string;
}

export interface IGetStoredWalletInfo {
  email: string;
  userId: string;
  id: string;
  type: $Enums.CloudWalletType;
  agentEndpoint: string;
}

export interface IConfigureCloudBaseWallet {
  email: string;
  walletKey: string;
  apiKey: string;
  agentEndpoint: string;
}

export interface IConfigureCloudBaseWalletPayload {
  cloudBaseWalletConfigure: IConfigureCloudBaseWallet;
  userId: string;
}

export interface IStoreWalletInfo {
  email: string;
  key: string;
  agentApiKey: string;
  agentEndpoint: string;
  type: CloudWalletType;
  userId: string;
  createdBy: string;
  lastChangedBy: string;
}

export interface IGetStoredWalletInfo {
  email: string;
  userId: string;
  id: string;
  type: $Enums.CloudWalletType;
  agentEndpoint: string;
}

export interface IAcceptProofRequest {
  proofRecordId: string;
  userId: string;
  email: string;
  filterByPresentationPreview?: boolean;
  filterByNonRevocationRequirements?: boolean;
  comment?: string;
}

export interface IAcceptProofRequestPayload {
  acceptProofRequest: IAcceptProofRequest;
  userId: string;
}

export interface IProofByProofId {
  proofId: string;
  userId: string;
}

export interface IProofPresentation {
  threadId: string;
  userId: string;
}

export interface IGetProofPresentationById {
  userId: string;
  email: string;
  proofRecordId: string;
}

export interface IGetProofPresentation {
  userId: string;
  email: string;
  threadId?: string;
}

export interface ICloudBaseWalletConfigure {
  walletKey: string;
  apiKey: string;
  agentEndpoint: string;
  userId: string;
  email: string;
}

export interface Tags {
  connectionId: string;
  role: string;
  state: string;
  threadId: string;
}

export interface IProofRequestRes {
  _tags: Tags;
  metadata: unknown;
  id: string;
  createdAt: string;
  protocolVersion: string;
  state: string;
  role: string;
  connectionId: string;
  threadId: string;
  updatedAt: string;
}

export interface CloudWallet {
  id: string;
  label: string;
  tenantId: string;
  email: string;
  type: $Enums.CloudWalletType;
  createDateTime: Date;
  createdBy: string;
  lastChangedDateTime: Date;
  lastChangedBy: string;
  userId: string;
  agentEndpoint: string;
  agentApiKey: string;
  key: string;
  connectionImageUrl: string;
}

export interface IWalletDetailsForDidList {
  userId: string;
  email: string;
}

export interface IConnectionDetailsById {
  userId: string;
  email: string;
  connectionId: string;
}

export interface ITenantDetail {
  userId?: string;
  email?: string;
  threadId?: string;
  connectionId?: string;
  state?: string;
}

export interface ICredentialDetails {
  userId: string;
  email: string;
  credentialRecordId: string;
}
export interface Thread {
  pthid: string;
  thid: string;
}

export interface Message {
  '@type': string;
  '@id': string;
  '~thread': Thread;
  messageType: string;
}

export interface Data {
  base64?: string;
  json?: string;
  links?: string[];
  jws?: {
    header: object;
    signature: string;
    protected: string;
  };
  sha256?: string;
}

export interface AppendedAttachment {
  id: string;
  description: string;
  filename: string;
  mimeType: string;
  lastmodTime: string;
  byteCount: number;
  data: Data;
}

export interface ICreateConnection {
  label: string;
  alias: string;
  imageUrl: string;
  multiUseInvitation: boolean;
  autoAcceptConnection: boolean;
  goalCode: string;
  goal: string;
  handshake: boolean;
  handshakeProtocols: string[];
  messages: Message[];
  appendedAttachments: AppendedAttachment[];
  invitationDid: string;
  recipientKey: string;
  userId: string;
  email: string;
}

export interface Invitation {
  '@type': string;
  '@id': string;
  label: string;
  accept: string[];
  handshake_protocols: string[];
  services: Service[];
}

export interface Service {
  id: string;
  type: string;
  priority: number;
  recipientKeys: string[];
  routingKeys: string[];
  serviceEndpoint: string;
}

export interface OutOfBandRecord {
  _tags: Tags;
  metadata: Record<string, object>;
  id: string;
  createdAt: string;
  outOfBandInvitation: Invitation;
  role: string;
  state: string;
  alias: string;
  autoAcceptConnection: boolean;
  reusable: boolean;
  updatedAt: string;
}

export interface Tags {
  recipientKeyFingerprints: string[];
}

export interface IConnectionInvitationResponse {
  invitationUrl: string;
  invitation: Invitation;
  outOfBandRecord: OutOfBandRecord;
  invitationDid: string;
}

export interface GetAllCloudWalletConnections {
  outOfBandId?: string;
  alias?: string;
  myDid?: string;
  theirDid?: string;
  theirLabel?: string;
  email?: string;
  userId?: string;
}

export interface IBasicMessage {
  userId: string;
  email: string;
  connectionId: string;
}

export interface IBasicMessageDetails {
  userId?: string;
  email?: string;
  content: string;
  connectionId: string;
}

export enum Oid4vcCredentialType {
  SD_JWT_VC = 'sd-jwt-vc',
  MSO_MDOC = 'mso_mdoc',
  W3C_VC = 'w3c-vc'
}

export interface IResolveCredentialOffer {
  credentialOfferUri: string;
  userId?: string;
  email?: string;
}

export interface IAuthorizeRequestCredential {
  credentialOfferUri: string;
  credentialsToRequest: string[];
  userId?: string;
  email?: string;
}

/** What to do when the issuer cannot bind a credential to `holderDidUrl`: fail (`require`) or use a new key (`prefer`). */
export type CloudWalletOid4vcBindingPolicy = 'require' | 'prefer';

/** Per-offer holder binding choice. Mirrors the agent-controller contract (see docs/oid4vc-holder-binding-design.md). */
export type CredentialBindingMode = 'new-key' | 'existing-did';
export type CredentialBindingPolicy = 'require' | 'prefer';

export interface CredentialBindingOptions {
  mode: CredentialBindingMode;
  /** Required for `existing-did`; must be absent for `new-key`. */
  holderDidUrl?: string;
  /** Equivalent to the flat `bindingPolicy`; only used with `existing-did`. */
  policy?: CredentialBindingPolicy;
  /** Only valid for `new-key`; validated against issuer metadata by agent-controller. */
  didMethod?: string;
  /** Only valid for `new-key`; validated against issuer metadata/KMS by agent-controller. */
  signatureAlgorithm?: string;
}

export interface IRequestCredential {
  credentialOfferUri: string;
  credentialsToRequest: string[];
  authorizationCode?: string;
  codeVerifier?: string;
  txCode?: string;
  /** Bind the credentials to this DID URL of the wallet instead of a new key. */
  holderDidUrl?: string;
  /** Defaults to `require` when `holderDidUrl` is set. Ignored without `holderDidUrl`. */
  bindingPolicy?: CloudWalletOid4vcBindingPolicy;
  /** Forwarded unchanged to agent-controller; takes precedence when both forms are supplied and agree. */
  binding?: CredentialBindingOptions;
  /** Send the `credential_accepted` notification to the issuer (agent default: true). */
  sendNotification?: boolean;
  userId?: string;
  email?: string;
}

export interface IResolveProofRequest {
  proofRequestUri: string;
  options?: object;
  userId?: string;
  email?: string;
}

export interface IAcceptOid4vpProofRequest {
  proofRequestUri: string;
  options?: object;
  userId?: string;
  email?: string;
}

export interface IGetOid4vpPresentations {
  userId: string;
  email?: string;
}

export interface IOid4vpPresentationRecord {
  id: string;
  verifierClientId: string | null;
  status: string;
  verifierStatus: number | null;
  credentialQueryIds: string[];
  createDateTime: Date;
}

export interface IDecodeMdoc {
  base64Url: string;
  userId?: string;
  email?: string;
}

export interface IDecodeSdJwt {
  jwt: string;
  userId?: string;
  email?: string;
}

export interface IDeleteHolderCredential {
  credentialType: Oid4vcCredentialType;
  credentialId: string;
  userId?: string;
  email?: string;
}
