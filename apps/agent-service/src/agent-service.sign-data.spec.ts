import { HttpException } from '@nestjs/common';

import { AgentServiceService } from './agent-service.service';

describe('AgentServiceService.signDataFromAgent', () => {
  const orgDid = (did: string, isPrimaryDid: boolean): object => ({
    did,
    isPrimaryDid,
    didDocument: { verificationMethod: [{ id: `${did}#key-1` }] }
  });
  const primary = orgDid('did:web:primary.example.com', true);
  const secondary = orgDid('did:web:secondary.example.com', false);
  const sdJwtPayload = { payload: { vct: 'DTD-Invoice-1.0.0', amount: 1000 }, disclosureFrame: { _sd: ['amount'] } };

  const commonService = { httpPost: jest.fn() };
  const agentServiceRepository = { getOrgAgentDetails: jest.fn(), getOrgDid: jest.fn() };
  let service: AgentServiceService;

  const sign = (data: object): Promise<unknown> => service.signDataFromAgent(data as never, 'org-1');

  beforeEach(() => {
    jest.resetAllMocks();
    service = new AgentServiceService(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never
    );
    Object.assign(service as unknown as Record<string, unknown>, { commonService, agentServiceRepository });
    jest.spyOn(service, 'getOrgAgentApiKey').mockResolvedValue('key');
    agentServiceRepository.getOrgAgentDetails.mockResolvedValue({ agentEndPoint: 'http://agent.example.test' });
    agentServiceRepository.getOrgDid.mockImplementation(async (_orgId: string, onlyPrimary?: boolean) => {
      const dids = [primary, secondary];
      return onlyPrimary ? dids.slice(0, 1) : dids;
    });
    commonService.httpPost.mockResolvedValue({ credential: 'jwt~disclosure~' });
  });

  it('signs an SD-JWT VC with the primary DID and never asks the agent to store it', async () => {
    await expect(sign({ dataTypeToSign: 'sdJwt', storeCredential: true, sdJwtPayload })).resolves.toEqual({
      credential: 'jwt~disclosure~'
    });

    expect(commonService.httpPost).toHaveBeenCalledWith(
      expect.stringMatching(/^http:\/\/agent\.example\.test\/.*\?dataTypeToSign=sdJwt&storeCredential=false$/),
      { ...sdJwtPayload, verificationMethod: 'did:web:primary.example.com#key-1' },
      { headers: { authorization: 'key' } }
    );
  });

  it('signs an SD-JWT VC with another DID of the organisation, without sending issuerDid to the agent', async () => {
    await sign({
      dataTypeToSign: 'sdJwt',
      sdJwtPayload: { ...sdJwtPayload, issuerDid: 'did:web:secondary.example.com' }
    });

    expect(commonService.httpPost.mock.calls[0][1]).toEqual({
      ...sdJwtPayload,
      verificationMethod: 'did:web:secondary.example.com#key-1'
    });
  });

  it('refuses a DID the organisation does not own', async () => {
    await expect(
      sign({ dataTypeToSign: 'sdJwt', sdJwtPayload: { ...sdJwtPayload, issuerDid: 'did:web:other.example.com' } })
    ).rejects.toMatchObject({ error: { statusCode: 404 } });

    expect(commonService.httpPost).not.toHaveBeenCalled();
  });

  it('refuses an archived DID', async () => {
    agentServiceRepository.getOrgDid.mockResolvedValue([primary, { ...secondary, isArchived: true }]);

    await expect(
      sign({ dataTypeToSign: 'sdJwt', sdJwtPayload: { ...sdJwtPayload, issuerDid: 'did:web:secondary.example.com' } })
    ).rejects.toMatchObject({ error: { statusCode: 404 } });
  });

  it('passes on why the agent refused the request', async () => {
    commonService.httpPost.mockRejectedValue(
      new HttpException(
        {
          statusCode: 400,
          message: 'Request failed with status code 400',
          error: { message: '"payload.vct" is missing' }
        },
        400
      )
    );

    await expect(sign({ dataTypeToSign: 'sdJwt', sdJwtPayload })).rejects.toMatchObject({
      error: { statusCode: 400, message: '"payload.vct" is missing' }
    });
  });

  it('still signs JSON-LD credentials with the primary DID', async () => {
    await sign({
      dataTypeToSign: 'jsonLd',
      storeCredential: true,
      credentialPayload: { credential: {}, proofType: 'x' }
    });

    expect(commonService.httpPost).toHaveBeenCalledWith(
      expect.stringContaining('?dataTypeToSign=jsonLd&storeCredential=true'),
      { credential: {}, proofType: 'x', verificationMethod: 'did:web:primary.example.com#key-1' },
      expect.anything()
    );
  });
});
