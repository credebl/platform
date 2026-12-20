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
 * The entries an agent reports in its revoke response (`{ revoked: [{ listId, index, ... }] }`), or undefined
 * when the response has no such list: an agent without selective revoke answers with a message only.
 */
export function agentRevokedEntries(response: unknown): StatusListEntry[] | undefined {
  const body = 'string' === typeof response ? safeJsonParse(response) : response;
  const revoked = (body as { revoked?: unknown } | null | undefined)?.revoked;
  if (!Array.isArray(revoked)) {
    return undefined;
  }
  const entries: StatusListEntry[] = [];
  for (const item of revoked) {
    const { listId, index } = (item ?? {}) as { listId?: unknown; index?: unknown };
    if ('string' !== typeof listId || !Number.isInteger(index)) {
      return undefined;
    }
    entries.push({ listId, index: index as number });
  }
  return entries;
}
