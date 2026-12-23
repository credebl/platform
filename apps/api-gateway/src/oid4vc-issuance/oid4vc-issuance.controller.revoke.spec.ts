import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@nestjs/passport';
import * as request from 'supertest';

import { Oid4vcIssuanceController } from './oid4vc-issuance.controller';
import { Oid4vcIssuanceService } from './oid4vc-issuance.service';
import { OrgRolesGuard } from '../authz/guards/org-roles.guard';

describe('Oid4vcIssuanceController — revoke credentials of a session', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const issuerId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';
  const listId = '44444444-4444-4444-8444-444444444444';
  const revokeUrl = `/orgs/${orgId}/openid4vc/issuance-sessions/${sessionId}/revoke`;
  const service = { revokeCredential: jest.fn(), createOidcCredentialOffer: jest.fn() };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      controllers: [Oid4vcIssuanceController],
      providers: [{ provide: Oid4vcIssuanceService, useValue: service }]
    })
      .overrideGuard(AuthGuard('jwt'))
      .useValue({ canActivate: () => true })
      .overrideGuard(OrgRolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service.revokeCredential.mockResolvedValue({ revoked: [], alreadyRevoked: [] });
  });

  it('revokes the whole session when there is no body', async () => {
    const response = await request(app.getHttpServer()).post(revokeUrl);

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Credential revoked successfully.');
    expect(service.revokeCredential).toHaveBeenCalledWith(sessionId, orgId, undefined);
  });

  it('passes the given entries on and returns what was revoked', async () => {
    const result = { revoked: [{ listId, index: 7 }], alreadyRevoked: [{ listId, index: 0 }] };
    service.revokeCredential.mockResolvedValue(result);

    const response = await request(app.getHttpServer())
      .post(revokeUrl)
      .send({
        entries: [
          { listId, index: 7 },
          { listId, index: 0 }
        ]
      });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(result);
    expect(service.revokeCredential).toHaveBeenCalledWith(sessionId, orgId, [
      { listId, index: 7 },
      { listId, index: 0 }
    ]);
  });

  it.each([
    ['an empty list', { entries: [] }],
    ['more than 100 entries', { entries: Array.from({ length: 101 }, (_, index) => ({ listId, index })) }],
    ['a list id that is not a uuid', { entries: [{ listId: 'list-1', index: 1 }] }],
    ['a negative index', { entries: [{ listId, index: -1 }] }],
    ['an index that is not an integer', { entries: [{ listId, index: 1.5 }] }],
    ['an entry without index', { entries: [{ listId }] }]
  ])('rejects %s', async (_, body) => {
    const response = await request(app.getHttpServer()).post(revokeUrl).send(body);

    expect(response.status).toBe(400);
    expect(service.revokeCredential).not.toHaveBeenCalled();
  });

  describe('REVOKE_MAX_ENTRIES', () => {
    const configured = process.env.REVOKE_MAX_ENTRIES;
    const revoke = (count: number): request.Test => {
      const entries = Array.from({ length: count }, (_, index) => ({ listId, index }));
      return request(app.getHttpServer()).post(revokeUrl).send({ entries });
    };

    afterEach(() => {
      if (configured === undefined) {
        delete process.env.REVOKE_MAX_ENTRIES;
      } else {
        process.env.REVOKE_MAX_ENTRIES = configured;
      }
    });

    it('limits the entries to the configured number', async () => {
      process.env.REVOKE_MAX_ENTRIES = '2';

      const tooMany = await revoke(3);
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.message).toEqual(['entries must contain no more than 2 elements']);
      expect(service.revokeCredential).not.toHaveBeenCalled();
      expect((await revoke(2)).status).toBe(200);
    });

    it('accepts more than the default when configured', async () => {
      process.env.REVOKE_MAX_ENTRIES = '150';

      expect((await revoke(150)).status).toBe(200);
      expect((await revoke(151)).status).toBe(400);
    });

    it.each(['', '0', '-1', '1.5', 'many'])('falls back to 100 when set to %j', async (value) => {
      process.env.REVOKE_MAX_ENTRIES = value;

      expect((await revoke(100)).status).toBe(200);
      expect((await revoke(101)).status).toBe(400);
    });
  });

  it('returns the status list allocations of a new offer as the service gives them', async () => {
    const offer = {
      credentialOffer: 'openid-credential-offer://x',
      statusListAllocations: [
        {
          position: 0,
          credentialConfigurationId: 'Degree-sdjwt',
          format: 'dc+sd-jwt',
          listId,
          index: 7,
          statusListUri: `https://status.example.test/status-lists/${listId}`,
          statusListEntryId: `https://status.example.test/status-lists/${listId}#7`
        }
      ]
    };
    service.createOidcCredentialOffer.mockResolvedValue(offer);

    const response = await request(app.getHttpServer())
      .post(`/orgs/${orgId}/oid4vc/${issuerId}/create-offer`)
      .send({
        credentials: [{ templateId: '55555555-5555-4555-8555-555555555555', payload: {} }],
        authorizationType: 'preAuthorizedCodeFlow',
        isRevocable: true
      });

    expect(service.createOidcCredentialOffer).toHaveBeenCalled();
    expect(response.body.data).toEqual(offer);
  });
});
