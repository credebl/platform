import { SignerOption } from '@prisma/client';
import { CredentialFormat } from '@credebl/enum/enum';
import { Oid4vcIssuanceService } from './oid4vc-issuance.service';
import { buildCredentialOfferPayload } from '../libs/helpers/credential-sessions.builder';

jest.mock('../libs/helpers/credential-sessions.builder', () => ({
  ...jest.requireActual('../libs/helpers/credential-sessions.builder'),
  buildCredentialOfferPayload: jest.fn()
}));

const ORG = '11111111-1111-4111-8111-111111111111';
const SESSION = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const HOST = 'https://status.example.test';
const REVOKE = { cmd: 'agent-service-oid4vc-revoke-credential' };

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
  const repository = {
    getAgentEndPoint: jest.fn().mockResolvedValue({ orgDid: 'did:key:z6MkIssuer', agentEndPoint: 'http://agent.test' }),
    getTemplateByIds: jest.fn().mockResolvedValue([{ id: 't-1', signerOption: SignerOption.DID }]),
    getTemplateById: jest.fn().mockResolvedValue({ id: 't-1' }),
    getOidcIssuerDetailsById: jest
      .fn()
      .mockResolvedValue({ publicIssuerId: 'issuer-1', authorizationServerUrl: 'http://as.test' })
  };
  let nextIndex = 10;
  const allocator = {
    allocate: jest.fn(async () => ({ listId: LIST, index: nextIndex++ })),
    release: jest.fn(),
    saveCredentialAllocation: jest.fn(),
    getCredentialAllocations: jest.fn(),
    markCredentialAllocationsRevoked: jest.fn().mockResolvedValue(0),
    markCredentialAllocationsRevokedByEntries: jest.fn().mockResolvedValue(0)
  };
  const service = new Oid4vcIssuanceService(null as never, repository as never, allocator as never);
  Object.assign(service as unknown as Record<string, unknown>, { logger: { error: jest.fn(), warn: jest.fn() } });
  const natsCall = jest.spyOn(service, 'natsCall');
  return { service, repository, allocator, natsCall };
}

function allocation(
  index: number,
  expectedPosition: number,
  credentialConfigurationId: string,
  format: string
): Record<string, unknown> {
  const statusListUri = `${HOST}/status-lists/${LIST}`;
  return {
    position: expectedPosition,
    credentialConfigurationId,
    format,
    listId: LIST,
    index,
    statusListUri,
    statusListEntryId: `${statusListUri}#${index}`
  };
}

describe('Oid4vcIssuanceService — status list allocations of a new offer', () => {
  const host = process.env.STATUS_LIST_HOST;

  beforeAll(() => {
    process.env.STATUS_LIST_HOST = HOST;
  });

  afterAll(() => {
    process.env.STATUS_LIST_HOST = host;
  });

  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  function d2aPayload(isRevocable: boolean) {
    return {
      isRevocable,
      credentials: [
        { credentialSupportedId: 'Degree-sdjwt', format: CredentialFormat.SdJwtVc, signerOptions: { method: 'did' } },
        { credentialSupportedId: 'Licence-mdoc', format: CredentialFormat.Mdoc, signerOptions: { method: 'did' } },
        { credentialSupportedId: 'Degree-ldp', format: CredentialFormat.LdpVc, signerOptions: { method: 'did' } }
      ]
    };
  }

  it('returns one allocation per revocable credential, in order, for a direct offer', async () => {
    const { service, allocator, natsCall } = setup();
    natsCall.mockResolvedValue({ response: { id: SESSION, credentialOffer: 'openid-credential-offer://x' } as never });

    const result = await service.createOidcCredentialOfferD2A(d2aPayload(true), ORG);

    expect(result).toEqual({
      id: SESSION,
      credentialOffer: 'openid-credential-offer://x',
      statusListAllocations: [
        allocation(10, 0, 'Degree-sdjwt', CredentialFormat.SdJwtVc),
        allocation(11, 2, 'Degree-ldp', CredentialFormat.LdpVc)
      ]
    });
    expect(allocator.saveCredentialAllocation).toHaveBeenCalledTimes(2);
  });

  it('keeps a JSON string response a JSON string', async () => {
    const { service, natsCall } = setup();
    natsCall.mockResolvedValue({ response: JSON.stringify({ id: SESSION }) });

    const result = await service.createOidcCredentialOfferD2A(d2aPayload(true), ORG);

    expect('string' === typeof result).toBe(true);
    expect(JSON.parse(result as string).statusListAllocations).toEqual([
      allocation(10, 0, 'Degree-sdjwt', CredentialFormat.SdJwtVc),
      allocation(11, 2, 'Degree-ldp', CredentialFormat.LdpVc)
    ]);
  });

  it('leaves the response of an offer that is not revocable as it is', async () => {
    const { service, allocator, natsCall } = setup();
    const response = JSON.stringify({ id: SESSION });
    natsCall.mockResolvedValue({ response });

    expect(await service.createOidcCredentialOfferD2A(d2aPayload(false), ORG)).toBe(response);
    expect(allocator.allocate).not.toHaveBeenCalled();
  });

  describe('offer from templates', () => {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    function builtOffer() {
      return {
        preAuthorizedCodeFlowConfig: {},
        credentials: [
          { credentialSupportedId: 'Licence-mdoc', format: CredentialFormat.Mdoc, payload: {} },
          { credentialSupportedId: 'Degree-sdjwt', format: CredentialFormat.SdJwtVc, payload: {} }
        ]
      };
    }
    const credentials = [
      { templateId: 't-1', payload: {} },
      { templateId: 't-1', payload: {} }
    ];
    const request = (isRevocable: boolean): never => ({ isRevocable, credentials }) as never;

    it('returns the allocations in the order of the requested credentials', async () => {
      const { service, natsCall } = setup();
      (buildCredentialOfferPayload as jest.Mock).mockReturnValue(builtOffer());
      natsCall.mockResolvedValue({ response: JSON.stringify({ id: SESSION }) });

      const result = await service.createOidcCredentialOffer(request(true), ORG, {} as never, 'issuer-id');

      expect(JSON.parse(result)).toEqual({
        id: SESSION,
        statusListAllocations: [allocation(10, 1, 'Degree-sdjwt', CredentialFormat.SdJwtVc)]
      });
    });

    it('leaves the response of an offer that is not revocable as it is', async () => {
      const { service, natsCall } = setup();
      (buildCredentialOfferPayload as jest.Mock).mockReturnValue(builtOffer());
      const response = { id: SESSION };
      natsCall.mockResolvedValue({ response: response as never });

      const result = await service.createOidcCredentialOffer(request(false), ORG, {} as never, 'issuer-id');

      expect(result).toEqual({ id: SESSION });
      expect(result.statusListAllocations).toBeUndefined();
    });
  });
});

describe('Oid4vcIssuanceService.revokeCredential', () => {
  const rows = [
    { listId: LIST, index: 1, revokedAt: null },
    { listId: LIST, index: 2, revokedAt: null },
    { listId: LIST, index: 3, revokedAt: new Date() }
  ];

  it('revokes the whole session when no entries are given', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: '' });

    const result = await service.revokeCredential(SESSION, ORG);

    expect(natsCall).toHaveBeenCalledWith(REVOKE, { url: expect.stringContaining(`${SESSION}/revoke`), orgId: ORG });
    expect(allocator.markCredentialAllocationsRevoked).toHaveBeenCalledWith(ORG, SESSION);
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
    expect(result).toEqual({
      revoked: [
        { listId: LIST, index: 1 },
        { listId: LIST, index: 2 }
      ],
      alreadyRevoked: [{ listId: LIST, index: 3 }]
    });
  });

  const agentRevoked = (...indexes: number[]): never => {
    const revoked = indexes.map((index) => ({
      credentialSupportedId: 'ldp',
      listId: LIST,
      index,
      mechanism: 'bitstring'
    }));
    return { message: 'Selected credentials in session revoked successfully', revoked } as never;
  };

  it('forwards only the given entries and marks only those', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: agentRevoked(2) });

    const result = await service.revokeCredential(SESSION, ORG, [
      { listId: LIST, index: 2 },
      { listId: LIST, index: 3 }
    ]);

    expect(natsCall).toHaveBeenCalledWith(REVOKE, {
      url: expect.stringContaining(`${SESSION}/revoke`),
      orgId: ORG,
      entries: [{ listId: LIST, index: 2 }]
    });
    const marked = [{ listId: LIST, index: 2 }];
    expect(allocator.markCredentialAllocationsRevokedByEntries).toHaveBeenCalledWith(ORG, SESSION, marked);
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
    expect(result).toEqual({ revoked: [{ listId: LIST, index: 2 }], alreadyRevoked: [{ listId: LIST, index: 3 }] });
  });

  it('accepts the agent report as a JSON string', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: JSON.stringify(agentRevoked(1)) });

    await expect(service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 1 }])).resolves.toEqual({
      revoked: [{ listId: LIST, index: 1 }],
      alreadyRevoked: []
    });
  });

  it.each([
    ['an empty list', []],
    ['a list that is not an array', 'all' as never]
  ])('rejects %s of entries instead of revoking the whole session', async (_, entries) => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);

    await expect(service.revokeCredential(SESSION, ORG, entries)).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 400 })
    });
    expect(natsCall).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
  });

  it('fails and records the whole session as revoked when the agent does not support selective revoke', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    // An agent without selective revoke ignores the entries and revokes the whole session.
    natsCall.mockResolvedValue({ response: { message: 'Credentials in session revoked successfully' } as never });

    await expect(service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 1 }])).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 500 })
    });
    expect(allocator.markCredentialAllocationsRevoked).toHaveBeenCalledWith(ORG, SESSION);
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
  });

  it('fails and marks nothing when the outcome of the revoke is unknown', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: '' });

    await expect(service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 1 }])).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 500 })
    });
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
  });

  it('fails and records what the agent revoked when it revoked entries that were not selected', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: agentRevoked(1, 2) });

    await expect(service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 1 }])).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 500 })
    });
    expect(allocator.markCredentialAllocationsRevokedByEntries).toHaveBeenCalledWith(ORG, SESSION, [
      { listId: LIST, index: 1 },
      { listId: LIST, index: 2 }
    ]);
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
  });

  it('fails and marks only the confirmed entries when the agent reports fewer than were selected', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: agentRevoked(1) });

    await expect(
      service.revokeCredential(SESSION, ORG, [
        { listId: LIST, index: 1 },
        { listId: LIST, index: 2 }
      ])
    ).rejects.toMatchObject({ error: expect.objectContaining({ statusCode: 500 }) });
    const confirmed = [{ listId: LIST, index: 1 }];
    expect(allocator.markCredentialAllocationsRevokedByEntries).toHaveBeenCalledWith(ORG, SESSION, confirmed);
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
  });

  it('fails and marks nothing when the agent reports an empty list', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);
    natsCall.mockResolvedValue({ response: agentRevoked() });

    await expect(service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 1 }])).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 500 })
    });
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevoked).not.toHaveBeenCalled();
  });

  it('rejects an entry that is not a credential of the session and revokes nothing', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);

    await expect(
      service.revokeCredential(SESSION, ORG, [
        { listId: LIST, index: 1 },
        { listId: LIST, index: 99 }
      ])
    ).rejects.toMatchObject({ error: expect.objectContaining({ statusCode: 400 }) });
    expect(natsCall).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
  });

  it('does not call the agent when every given entry is revoked already', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue(rows);

    const result = await service.revokeCredential(SESSION, ORG, [{ listId: LIST, index: 3 }]);

    expect(result).toEqual({ revoked: [], alreadyRevoked: [{ listId: LIST, index: 3 }] });
    expect(natsCall).not.toHaveBeenCalled();
    expect(allocator.markCredentialAllocationsRevokedByEntries).not.toHaveBeenCalled();
  });

  it('rejects a session without status list allocations', async () => {
    const { service, allocator, natsCall } = setup();
    allocator.getCredentialAllocations.mockResolvedValue([]);

    await expect(service.revokeCredential(SESSION, ORG)).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: 400 })
    });
    expect(natsCall).not.toHaveBeenCalled();
  });
});
