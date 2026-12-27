export interface AgentSpinUpSatus {
  agentSpinupStatus: number;
}
export interface AgentStatus {
  label: string;
  endpoints: string[];
  isInitialized: boolean;
}
interface IWalletConfig {
  id: string;
  key: string;
  keyDerivationMethod: string;
}

interface IConfig {
  label: string;
  walletConfig: IWalletConfig;
}
export interface IWalletRecord {
  _tags: string;
  metadata: string;
  id: string;
  createdAt: string;
  config: IConfig;
  updatedAt: string;
}

export interface IVerifySignature {
  credential: unknown;
  verifyCredentialStatus?: boolean;
  keyBinding?: { audience: string; nonce: string };
  requiredClaimKeys?: string[];
  trustedIssuers?: { method: 'did'; issuance: string }[];
}
