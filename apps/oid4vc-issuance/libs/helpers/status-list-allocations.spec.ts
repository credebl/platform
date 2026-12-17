import { agentRevokedEntries, buildStatusListAllocations, withStatusListAllocations } from './status-list-allocations';

describe('status list allocations of an offer', () => {
  const host = process.env.STATUS_LIST_HOST;

  beforeAll(() => {
    process.env.STATUS_LIST_HOST = 'https://status.example.test';
  });

  afterAll(() => {
    process.env.STATUS_LIST_HOST = host;
  });

  it('lists the credentials with a status list entry in order, keeping their position in the request', () => {
    const allocations = buildStatusListAllocations([
      { credentialSupportedId: 'Degree-sdjwt', format: 'dc+sd-jwt', statusListDetails: { listId: 'list-a', index: 5 } },
      { credentialSupportedId: 'Licence-mdoc', format: 'mso_mdoc' },
      { credentialSupportedId: 'Degree-ldp', format: 'ldp_vc', statusListDetails: { listId: 'list-b', index: 0 } }
    ]);

    expect(allocations).toEqual([
      {
        position: 0,
        credentialConfigurationId: 'Degree-sdjwt',
        format: 'dc+sd-jwt',
        listId: 'list-a',
        index: 5,
        statusListUri: 'https://status.example.test/status-lists/list-a',
        statusListEntryId: 'https://status.example.test/status-lists/list-a#5'
      },
      {
        position: 2,
        credentialConfigurationId: 'Degree-ldp',
        format: 'ldp_vc',
        listId: 'list-b',
        index: 0,
        statusListUri: 'https://status.example.test/status-lists/list-b',
        statusListEntryId: 'https://status.example.test/status-lists/list-b#0'
      }
    ]);
  });

  it('adds them to an object response', () => {
    expect(withStatusListAllocations({ id: 'session-1' }, [])).toEqual({ id: 'session-1', statusListAllocations: [] });
  });

  it('adds them to a JSON string response and returns a JSON string', () => {
    const result = withStatusListAllocations('{"id":"session-1"}', []);

    expect('string' === typeof result).toBe(true);
    expect(JSON.parse(result)).toEqual({ id: 'session-1', statusListAllocations: [] });
  });
});

describe('entries an agent reports as revoked', () => {
  const listId = '8f14e45f-ceea-467a-9a3b-1c2d3e4f5a6b';

  it('reads listId and index of each reported entry, from an object or a JSON string', () => {
    const body = {
      message: 'ok',
      revoked: [{ credentialSupportedId: 'ldp', listId, index: 4, mechanism: 'bitstring' }]
    };

    expect(agentRevokedEntries(body)).toEqual([{ listId, index: 4 }]);
    expect(agentRevokedEntries(JSON.stringify(body))).toEqual([{ listId, index: 4 }]);
  });

  it.each([
    ['an agent without selective revoke', { message: 'Credentials in session revoked successfully' }],
    ['an empty response', ''],
    ['text that is not JSON', 'revoked'],
    ['no response', undefined],
    ['a malformed entry', { revoked: [{ listId, index: '4' }] }]
  ])('reports nothing for %s', (_, response) => {
    expect(agentRevokedEntries(response)).toBeUndefined();
  });
});
