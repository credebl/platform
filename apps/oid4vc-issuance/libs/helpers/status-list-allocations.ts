/** A credential's place on a status list, as given by the caller when revoking some credentials of a session. */
export interface StatusListEntry {
  listId: string;
  index: number;
}

/** Where one credential of an offer sits on its status list, returned to the caller when the offer is created. */
export interface StatusListAllocation extends StatusListEntry {
  /** 0-based position of the credential in the request's `credentials`. */
  position: number;
  credentialConfigurationId: string;
  format: string;
  statusListUri: string;
  statusListEntryId: string;
}

interface CredentialWithStatusList {
  credentialSupportedId: string;
  format: string;
  statusListDetails?: { listId: string; index: number };
}

export function statusListUriFor(listId: string): string {
  return `${process.env.STATUS_LIST_HOST}/status-lists/${listId}`;
}

/** One allocation per credential that was given a status list entry, in the order of the credentials. */
export function buildStatusListAllocations(credentials: CredentialWithStatusList[]): StatusListAllocation[] {
  const allocations: StatusListAllocation[] = [];
  credentials.forEach((credential, position) => {
    if (!credential.statusListDetails) {
      return;
    }
    const { listId, index } = credential.statusListDetails;
    const statusListUri = statusListUriFor(listId);
    allocations.push({
      position,
      credentialConfigurationId: credential.credentialSupportedId,
      format: credential.format,
      listId,
      index,
      statusListUri,
      statusListEntryId: `${statusListUri}#${index}`
    });
  });
  return allocations;
}

/**
 * Adds `statusListAllocations` to the agent's create-offer response, keeping its form: a JSON string stays a JSON
 * string, an object stays an object.
 */
export function withStatusListAllocations<T>(response: T, allocations: StatusListAllocation[]): T {
  if ('string' === typeof response) {
    return JSON.stringify({ ...JSON.parse(response), statusListAllocations: allocations }) as T;
  }
  return { ...response, statusListAllocations: allocations };
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * What an agent's revoke response says it did:
 * - `entries`: the status list entries it reports as revoked (`{ revoked: [{ listId, index, ... }] }`);
 * - `legacy`: a message without a `revoked` list, the answer of an agent without selective revoke, which revokes
 *   every credential of the session;
 * - `unknown`: anything else, so what was revoked is not known.
 */
export type AgentRevokeReport =
  | { kind: 'entries'; entries: StatusListEntry[] }
  | { kind: 'legacy' }
  | { kind: 'unknown' };

export function agentRevokeReport(response: unknown): AgentRevokeReport {
  const body = 'string' === typeof response ? safeJsonParse(response) : response;
  if (!body || 'object' !== typeof body || Array.isArray(body)) {
    return { kind: 'unknown' };
  }
  const { message, revoked } = body as { message?: unknown; revoked?: unknown };
  if (revoked === undefined) {
    return 'string' === typeof message ? { kind: 'legacy' } : { kind: 'unknown' };
  }
  if (!Array.isArray(revoked)) {
    return { kind: 'unknown' };
  }
  const entries: StatusListEntry[] = [];
  for (const item of revoked) {
    const { listId, index } = (item ?? {}) as { listId?: unknown; index?: unknown };
    if ('string' !== typeof listId || !Number.isInteger(index)) {
      return { kind: 'unknown' };
    }
    entries.push({ listId, index: index as number });
  }
  return { kind: 'entries', entries };
}
