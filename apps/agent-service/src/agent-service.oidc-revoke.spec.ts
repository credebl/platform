import { AgentServiceService } from './agent-service.service';

describe('AgentServiceService.oidcRevokeCredential', () => {
  const url = 'http://agent.example.test/openid4vc/issuance-sessions/session-1/revoke';
  const commonService = { httpPost: jest.fn() };
  let service: AgentServiceService;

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
    Object.assign(service as unknown as Record<string, unknown>, { commonService });
    jest.spyOn(service, 'getOrgAgentApiKey').mockResolvedValue('key');
    commonService.httpPost.mockResolvedValue({ ok: true });
  });

  it('posts no entries when revoking the whole session', async () => {
    await service.oidcRevokeCredential(url, 'org-1');

    expect(commonService.httpPost).toHaveBeenCalledWith(url, {}, { headers: { authorization: 'key' } });
  });

  it('posts only the given entries', async () => {
    const entries = [{ listId: 'list-1', index: 4 }];

    await service.oidcRevokeCredential(url, 'org-1', entries);

    expect(commonService.httpPost).toHaveBeenCalledWith(url, { entries }, { headers: { authorization: 'key' } });
  });

  it('rejects an empty list of entries instead of revoking the whole session', async () => {
    await expect(service.oidcRevokeCredential(url, 'org-1', [])).rejects.toMatchObject({ status: 400 });

    expect(commonService.httpPost).not.toHaveBeenCalled();
  });
});
