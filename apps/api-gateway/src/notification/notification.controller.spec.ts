import 'reflect-metadata';

import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@nestjs/passport';
import * as request from 'supertest';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

const OWN_ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const URL = '/notification/register/webhook-endpoint';
const webhook = 'https://example.com/hook';

describe('NotificationController access', () => {
  let app: INestApplication;
  const notificationService = {
    registerOrgWebhookEndpoint: jest.fn().mockResolvedValue({}),
    sendNotification: jest.fn().mockResolvedValue({ secret: 'webhook response' })
  };
  let role = 'owner';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [{ provide: NotificationService, useValue: notificationService }]
    })
      // stands in for JWT verification: any bearer token is a member of OWN_ORG with `role`
      .overrideGuard(AuthGuard('jwt'))
      .useValue({
        canActivate: (context) => {
          const req = context.switchToHttp().getRequest();
          if (!req.headers.authorization) {
            throw new UnauthorizedException();
          }
          req.user = { userOrgRoles: [{ orgId: OWN_ORG, orgRole: { name: role } }] };
          return true;
        }
      })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => {
    role = 'owner';
    notificationService.registerOrgWebhookEndpoint.mockClear();
    notificationService.sendNotification.mockClear();
  });

  afterAll(async () => app.close());

  function post(path: string): request.Test {
    return request(app.getHttpServer()).post(path).set('Authorization', 'Bearer token');
  }

  function register(orgId: string, query = ''): request.Test {
    return post(`${URL}${query}`).send({ orgId, notificationWebhook: webhook });
  }

  const expectRejected = async (test: request.Test, status: number): Promise<void> => {
    await test.expect(status);
    expect(notificationService.registerOrgWebhookEndpoint).not.toHaveBeenCalled();
  };

  it('rejects a request without a token', async () => {
    await expectRejected(
      request(app.getHttpServer()).post(URL).send({ orgId: OWN_ORG, notificationWebhook: webhook }),
      401
    );
  });

  it.each(['owner', 'admin'])('lets the organization %s register', async (orgRole) => {
    role = orgRole;
    await register(OWN_ORG).expect(201);
    expect(notificationService.registerOrgWebhookEndpoint).toHaveBeenCalledWith({
      orgId: OWN_ORG,
      notificationWebhook: webhook
    });
  });

  it.each(['issuer', 'verifier', 'member'])('rejects the organization %s', async (orgRole) => {
    role = orgRole;
    await expectRejected(register(OWN_ORG), 403);
  });

  it('rejects another organization', async () => {
    await expectRejected(register(OTHER_ORG), 403);
  });

  it('rejects another organization in the body behind an owned orgId in the query', async () => {
    await expectRejected(register(OTHER_ORG, `?orgId=${OWN_ORG}`), 403);
  });

  it('accepts a query orgId that matches the body', async () => {
    await register(OWN_ORG, `?orgId=${OWN_ORG}`).expect(201);
  });

  describe('POST /notification', () => {
    function send(body: object, query = ''): request.Test {
      return post(`/notification${query}`).send(body);
    }
    const message = (clientCode: unknown): object => ({ fcmToken: 'token', messageType: 'default', clientCode });

    const expectNotSent = async (test: request.Test, status: number): Promise<void> => {
      await test.expect(status);
      expect(notificationService.sendNotification).not.toHaveBeenCalled();
    };

    it('rejects a request without a token', async () => {
      await expectNotSent(request(app.getHttpServer()).post('/notification').send(message(OWN_ORG)), 401);
    });

    it.each(['owner', 'admin'])('sends for the organization %s without returning the webhook response', async (r) => {
      role = r;
      const response = await send(message(OWN_ORG)).expect(201);
      expect(response.body).not.toHaveProperty('data');
      expect(notificationService.sendNotification).toHaveBeenCalledWith(message(OWN_ORG));
    });

    it.each(['issuer', 'verifier', 'member'])('rejects the organization %s', async (orgRole) => {
      role = orgRole;
      await expectNotSent(send(message(OWN_ORG)), 403);
    });

    it('rejects a clientCode of another organization', async () => {
      await expectNotSent(send(message(OTHER_ORG)), 403);
    });

    it('rejects another clientCode behind an owned orgId in the query or body', async () => {
      await expectNotSent(send(message(OTHER_ORG), `?orgId=${OWN_ORG}`), 403);
      await expectNotSent(send({ ...message(OTHER_ORG), orgId: OWN_ORG }), 403);
    });

    it.each([undefined, '', [OWN_ORG], 'not-a-uuid'])('rejects clientCode %p', async (clientCode) => {
      await expectNotSent(send(message(clientCode), `?orgId=${OWN_ORG}`), 400);
    });
  });
});
