/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/explicit-function-return-type, camelcase */
import { CloudWalletType } from '@credebl/enum/enum';
import { CloudWalletService } from './cloud-wallet.service';
import {
  Oid4vpPresentationStatus,
  summarizeOid4vpPresentation,
  verifierClientIdFromRequestUri
} from './oid4vp-presentation-history';

const verifierDid = 'decentralized_identifier:did:key:z6MkverifierExample';
const requestUri = `openid4vp://?client_id=${encodeURIComponent(verifierDid)}&request_uri=${encodeURIComponent(
  'https://verifier.example/request/1'
)}`;

describe('OpenID4VP presentation history summary', () => {
  it('reads the verifier client_id from the request URI', () => {
    expect(verifierClientIdFromRequestUri(requestUri)).toBe(verifierDid);
    expect(verifierClientIdFromRequestUri('https://wallet.example/authorize?client_id=x509_san_dns%3Av.example')).toBe(
      'x509_san_dns:v.example'
    );
    expect(verifierClientIdFromRequestUri('openid4vp://?request_uri=https%3A%2F%2Fv.example')).toBeNull();
    expect(verifierClientIdFromRequestUri('not a uri')).toBeNull();
  });

  it('records the answered DCQL query ids and never the presented tokens', () => {
    const summary = summarizeOid4vpPresentation(requestUri, {
      status: 200,
      body: { submittedResponse: { vp_token: { membership: ['eyJ.sd-jwt~disclosure~kb'] }, state: 's' } },
      verifierResponse: { redirect_uri: 'https://verifier.example/done' }
    });

    expect(summary).toEqual({
      verifierClientId: verifierDid,
      status: Oid4vpPresentationStatus.SHARED,
      verifierStatus: 200,
      credentialQueryIds: ['membership']
    });
    expect(JSON.stringify(summary)).not.toContain('eyJ');
  });

  it('reads the authorization response the current agent returns', () => {
    const summary = summarizeOid4vpPresentation(requestUri, {
      status: 200,
      body: { ok: true, authorizationResponse: { vp_token: { pqc_membership: ['eyJ.x'] } } }
    });

    expect(summary.credentialQueryIds).toEqual(['pqc_membership']);
  });

  it('records Presentation Exchange descriptor ids', () => {
    const summary = summarizeOid4vpPresentation(requestUri, {
      status: 200,
      body: {
        submittedResponse: {
          vp_token: 'eyJ.vp',
          presentation_submission: { descriptor_map: [{ id: 'employee' }, { id: '' }, {}] }
        }
      }
    });

    expect(summary.credentialQueryIds).toEqual(['employee']);
  });

  it('marks a presentation the verifier refused as rejected', () => {
    const summary = summarizeOid4vpPresentation(requestUri, { status: 400, body: {} });

    expect(summary.status).toBe(Oid4vpPresentationStatus.REJECTED);
    expect(summary.verifierStatus).toBe(400);
  });

  it('treats a response without a verifier answer as shared', () => {
    expect(summarizeOid4vpPresentation(requestUri, { status: 200, body: {} }).status).toBe(
      Oid4vpPresentationStatus.SHARED
    );
    expect(summarizeOid4vpPresentation(requestUri, { body: { submittedResponse: {} } })).toEqual({
      verifierClientId: verifierDid,
      status: Oid4vpPresentationStatus.SHARED,
      verifierStatus: null,
      credentialQueryIds: []
    });
  });
});

describe('CloudWalletService OpenID4VP presentation history', () => {
  function createService(storeOid4vpPresentation = jest.fn().mockResolvedValue(undefined)) {
    const commonService = {
      httpPost: jest.fn().mockResolvedValue({ status: 200, body: { submittedResponse: { vp_token: { q1: 'x' } } } }),
      decryptPassword: jest.fn().mockResolvedValue('holder-token'),
      checkAgentHealth: jest.fn().mockResolvedValue(true),
      handleError: jest.fn()
    };
    const repository = {
      getCloudSubWallet: jest.fn().mockResolvedValue({
        tenantId: 'holder-tenant',
        agentApiKey: 'encrypted',
        type: CloudWalletType.SUB_WALLET
      }),
      getCloudWalletDetails: jest
        .fn()
        .mockResolvedValue({ agentEndpoint: 'https://wallet-agent.example', type: CloudWalletType.BASE_WALLET }),
      storeOid4vpPresentation,
      getOid4vpPresentations: jest.fn().mockResolvedValue([])
    };
    const logger = { error: jest.fn(), warn: jest.fn() };
    const service = new CloudWalletService(commonService as any, repository as any, logger as any);
    return { commonService, repository, logger, service };
  }

  it('records the presentation for the holder after the agent submits it', async () => {
    const { repository, service } = createService();

    await service.acceptProofRequestOid4vc({
      userId: 'holder-user',
      email: 'holder@example.test',
      proofRequestUri: requestUri
    });

    expect(repository.storeOid4vpPresentation).toHaveBeenCalledWith('holder-user', {
      verifierClientId: verifierDid,
      status: Oid4vpPresentationStatus.SHARED,
      verifierStatus: 200,
      credentialQueryIds: ['q1']
    });
  });

  it('still returns the verifier answer when recording fails', async () => {
    const { logger, service } = createService(jest.fn().mockRejectedValue(new Error('db down')));

    await expect(
      service.acceptProofRequestOid4vc({ userId: 'holder-user', proofRequestUri: requestUri })
    ).resolves.toMatchObject({ status: 200 });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('records nothing when the agent could not submit the presentation', async () => {
    const { commonService, repository, service } = createService();
    commonService.httpPost.mockRejectedValue(new Error('no matching credentials'));

    await expect(
      service.acceptProofRequestOid4vc({ userId: 'holder-user', proofRequestUri: requestUri })
    ).rejects.toThrow('no matching credentials');
    expect(repository.storeOid4vpPresentation).not.toHaveBeenCalled();
  });

  it('lists only the signed-in holder history, capped', async () => {
    const { repository, service } = createService();

    await service.getOid4vpPresentations({ userId: 'holder-user' });

    expect(repository.getOid4vpPresentations).toHaveBeenCalledWith('holder-user', 200);
  });
});
