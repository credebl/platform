import { HttpStatus } from '@nestjs/common';
import { AgentServiceService } from './agent-service.service';

describe('AgentServiceService.deleteWallet', () => {
  const orgId = 'org-1';
  const user = { id: 'user-1' } as never;
  const calls: string[] = [];

  const repo = {
    getAgentApiKey: jest.fn(),
    getOrgAgentType: jest.fn(),
    platformAdminAgent: jest.fn(),
    assertOrgAgentNotReferenced: jest.fn(),
    deleteOrgAgentByOrg: jest.fn()
  };
  const commonService = { httpDelete: jest.fn(), decryptPassword: jest.fn() };
  const activity = { _orgDeletedActivity: jest.fn() };

  let service: AgentServiceService;
  let archive: jest.Mock;

  beforeEach(() => {
    jest.resetAllMocks();
    calls.length = 0;
    service = new AgentServiceService(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never
    );
    Object.assign(service as unknown as Record<string, unknown>, {
      agentServiceRepository: repo,
      commonService,
      userActivityRepository: activity,
      logger: { error: jest.fn(), log: jest.fn() }
    });
    jest.spyOn(service, 'getOrgAgentApiKey').mockResolvedValue('key');
    archive = jest.fn().mockResolvedValue({});
    (service as unknown as Record<string, unknown>)._updateIsSchemaArchivedFlag = archive;

    repo.getAgentApiKey.mockResolvedValue({
      orgAgentTypeId: 't',
      agentEndPoint: 'http://a',
      tenantId: 'tn',
      orgDid: ''
    });
    repo.getOrgAgentType.mockResolvedValue({ agent: 'SHARED' });
    // eslint-disable-next-line camelcase
    repo.platformAdminAgent.mockResolvedValue({ org_agents: [{ apiKey: 'enc' }] });
    commonService.decryptPassword.mockResolvedValue('admin-key');
    repo.assertOrgAgentNotReferenced.mockImplementation(async () => {
      calls.push('check');
    });
    commonService.httpDelete.mockImplementation(async () => {
      calls.push('agent');
      return { status: HttpStatus.NO_CONTENT };
    });
    repo.deleteOrgAgentByOrg.mockImplementation(async () => {
      calls.push('db');
      return { orgDid: { count: 0 }, agentInvitation: { count: 0 }, deleteOrgAgent: { id: 'x' } };
    });
  });

  it('skips schema archiving when the wallet has no DID and still succeeds', async () => {
    await expect(service.deleteWallet(orgId, user)).resolves.toEqual({ id: 'x' });
    expect(archive).not.toHaveBeenCalled();
  });

  it('archives schemas when a DID exists', async () => {
    repo.getAgentApiKey.mockResolvedValue({
      orgAgentTypeId: 't',
      agentEndPoint: 'http://a',
      tenantId: 'tn',
      orgDid: 'did:x'
    });
    await service.deleteWallet(orgId, user);
    expect(archive).toHaveBeenCalledWith('did:x');
  });

  it('checks references, then deletes on the agent, then in the database', async () => {
    await service.deleteWallet(orgId, user);
    expect(calls).toEqual(['check', 'agent', 'db']);
  });

  it('leaves the database untouched when the agent delete fails', async () => {
    commonService.httpDelete.mockResolvedValue({ status: HttpStatus.INTERNAL_SERVER_ERROR });
    await expect(service.deleteWallet(orgId, user)).rejects.toBeDefined();
    expect(repo.deleteOrgAgentByOrg).not.toHaveBeenCalled();
  });

  it('uses the platform admin key only for shared agents', async () => {
    repo.getOrgAgentType.mockResolvedValue({ agent: 'DEDICATED' });
    await service.deleteWallet(orgId, user);
    expect(repo.platformAdminAgent).not.toHaveBeenCalled();
    expect(commonService.httpDelete).toHaveBeenCalledWith(expect.any(String), { headers: { authorization: 'key' } });
  });
});
