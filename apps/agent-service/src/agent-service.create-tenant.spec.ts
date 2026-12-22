/* eslint-disable camelcase */
import { BadRequestException } from '@nestjs/common';
import { AgentServiceService } from './agent-service.service';

describe('AgentServiceService.createTenant (shared wallet)', () => {
  const orgId = 'org-1';
  const user = { id: 'user-1' } as never;
  const payload = { label: 'org', orgId } as never;
  const oldDate = new Date(Date.now() - 1_200_000);

  const repo = {
    getAgentDetails: jest.fn(),
    removeIncompleteOrgAgent: jest.fn(),
    createOrgAgent: jest.fn(),
    platformAdminAgent: jest.fn(),
    getLedgerDetails: jest.fn(),
    getOrgAgentTypeDetails: jest.fn(),
    getAgentTypeId: jest.fn(),
    storeOrgAgentDetails: jest.fn()
  };
  const commonService = { decryptPassword: jest.fn(), httpPost: jest.fn(), dataEncryption: jest.fn() };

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
    const internals = service as unknown as Record<string, unknown>;
    Object.assign(internals, {
      agentServiceRepository: repo,
      commonService,
      logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() }
    });
    internals._getALlLedgerDetails = jest.fn().mockResolvedValue([{ name: 'NA' }]);
    internals.createSocketInstance = jest.fn().mockResolvedValue({ emit: jest.fn() });
    internals.notifyClientSocket = jest.fn();
    repo.getLedgerDetails.mockResolvedValue([]);
    repo.createOrgAgent.mockResolvedValue({ id: 'stub-1' });
    repo.removeIncompleteOrgAgent.mockResolvedValue(1);
    // eslint-disable-next-line camelcase
    repo.platformAdminAgent.mockResolvedValue({
      org_agents: [{ agentEndPoint: 'http://a', apiKey: 'enc', agentSpinUpStatus: 2 }]
    });
  });

  it('removes the reserved record and reports a clear error when the platform key cannot be decrypted', async () => {
    repo.getAgentDetails.mockResolvedValue(null);
    commonService.decryptPassword.mockImplementation(() => {
      throw new BadRequestException('Invalid Credentials');
    });

    await expect(service.createTenant(payload, user)).rejects.toMatchObject({
      error: { message: expect.stringContaining('Platform admin agent API key') }
    });
    expect(repo.removeIncompleteOrgAgent).toHaveBeenCalledWith('stub-1');
  });

  it('reports a clear error when the platform admin has no api key', async () => {
    repo.getAgentDetails.mockResolvedValue(null);
    // eslint-disable-next-line camelcase
    repo.platformAdminAgent.mockResolvedValue({ org_agents: [{ agentEndPoint: 'http://a', apiKey: null }] });

    await expect(service.createTenant(payload, user)).rejects.toMatchObject({
      error: { message: expect.stringContaining('Platform admin agent API key') }
    });
    expect(repo.removeIncompleteOrgAgent).toHaveBeenCalledWith('stub-1');
  });

  it('removes a stale incomplete record and lets the wallet be created again', async () => {
    repo.getAgentDetails.mockResolvedValue({
      id: 'old-stub',
      agentSpinUpStatus: 1,
      orgAgentTypeId: null,
      tenantId: null,
      createDateTime: oldDate
    });
    commonService.decryptPassword.mockResolvedValue('admin-key');
    commonService.httpPost.mockResolvedValue({ id: 'tenant-1', token: 'tok' });
    commonService.dataEncryption.mockResolvedValue('enc-tok');
    repo.getOrgAgentTypeDetails.mockResolvedValue('shared');
    repo.getAgentTypeId.mockResolvedValue('afj');
    repo.storeOrgAgentDetails.mockResolvedValue({ id: 'stub-1', tenantId: 'tenant-1' });

    await expect(service.createTenant(payload, user)).resolves.toMatchObject({ tenantId: 'tenant-1' });
    expect(repo.removeIncompleteOrgAgent).toHaveBeenCalledWith('old-stub');
  });

  it('keeps refusing when the wallet is really created or the record is recent', async () => {
    repo.getAgentDetails.mockResolvedValue({
      id: 'a',
      agentSpinUpStatus: 1,
      orgAgentTypeId: 't',
      tenantId: 'tn',
      createDateTime: oldDate
    });
    await expect(service.createTenant(payload, user)).rejects.toMatchObject({ error: { statusCode: 409 } });

    repo.getAgentDetails.mockResolvedValue({
      id: 'b',
      agentSpinUpStatus: 1,
      orgAgentTypeId: null,
      tenantId: null,
      createDateTime: new Date()
    });
    await expect(service.createTenant(payload, user)).rejects.toMatchObject({ error: { statusCode: 409 } });
    expect(repo.removeIncompleteOrgAgent).not.toHaveBeenCalled();
  });

  it('reports the wallet as already created when the stale record was completed before it could be removed', async () => {
    repo.getAgentDetails.mockResolvedValue({
      id: 'old-stub',
      agentSpinUpStatus: 1,
      orgAgentTypeId: null,
      tenantId: null,
      createDateTime: oldDate
    });
    repo.removeIncompleteOrgAgent.mockResolvedValue(0);

    await expect(service.createTenant(payload, user)).rejects.toMatchObject({ error: { statusCode: 409 } });
    expect(repo.createOrgAgent).not.toHaveBeenCalled();
  });

  it('reports a clear error and cleans up when the platform admin has no agent entry', async () => {
    repo.getAgentDetails.mockResolvedValue(null);
    // eslint-disable-next-line camelcase
    repo.platformAdminAgent.mockResolvedValue({ org_agents: [] });

    await expect(service.createTenant(payload, user)).rejects.toMatchObject({
      error: { message: expect.stringContaining('Platform admin agent API key') }
    });
    expect(repo.removeIncompleteOrgAgent).toHaveBeenCalledWith('stub-1');
  });
});
