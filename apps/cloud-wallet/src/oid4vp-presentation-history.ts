/**
 * What the cloud wallet keeps about one OpenID4VP presentation, so the holder can see what they shared and with whom.
 * The agent keeps no holder-side record of an OpenID4VP presentation, unlike a DIDComm proof exchange.
 * Never the presented tokens or disclosed claims: only the verifier, the outcome and the answered credential queries.
 */
export interface IOid4vpPresentationSummary {
  verifierClientId: string | null;
  status: Oid4vpPresentationStatus;
  verifierStatus: number | null;
  credentialQueryIds: string[];
}

export enum Oid4vpPresentationStatus {
  /** The verifier accepted the response, or the response mode returns no verifier answer. */
  SHARED = 'shared',
  /** The wallet sent the presentation and the verifier answered with an error. */
  REJECTED = 'rejected'
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && 'object' === typeof value && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** The `client_id` an OpenID4VP request URI carries in its query, as the specification requires. */
export const verifierClientIdFromRequestUri = (proofRequestUri: string): string | null => {
  try {
    return new URL(proofRequestUri).searchParams.get('client_id') || null;
  } catch {
    return null;
  }
};

/** DCQL answers key `vp_token` by credential query id; Presentation Exchange names them in the submission. */
const answeredQueryIds = (submittedResponse: Record<string, unknown> | undefined): string[] => {
  const vpToken = asRecord(submittedResponse?.vp_token);
  if (vpToken) {
    return Object.keys(vpToken);
  }
  const descriptors = asRecord(submittedResponse?.presentation_submission)?.descriptor_map;
  if (Array.isArray(descriptors)) {
    return descriptors
      .map((descriptor) => asRecord(descriptor)?.id)
      .filter((id): id is string => 'string' === typeof id && 0 < id.length);
  }
  return [];
};

/**
 * Summarise the agent's answer to an accepted OpenID4VP request. The agent returns the verifier's HTTP status and
 * response at the top level, and the wallet's own submission under `body`.
 */
export const summarizeOid4vpPresentation = (
  proofRequestUri: string,
  agentResponse: unknown
): IOid4vpPresentationSummary => {
  const response = asRecord(agentResponse);
  const verifierStatus = 'number' === typeof response?.status ? response.status : null;
  // Credo returns the wallet's authorization response as `authorizationResponse`; earlier versions as `submittedResponse`.
  const body = asRecord(response?.body);
  const submittedResponse = asRecord(body?.authorizationResponse) ?? asRecord(body?.submittedResponse);
  const rejected = null !== verifierStatus && (200 > verifierStatus || 300 <= verifierStatus);

  return {
    verifierClientId: verifierClientIdFromRequestUri(proofRequestUri),
    status: rejected ? Oid4vpPresentationStatus.REJECTED : Oid4vpPresentationStatus.SHARED,
    verifierStatus,
    credentialQueryIds: answeredQueryIds(submittedResponse)
  };
};
