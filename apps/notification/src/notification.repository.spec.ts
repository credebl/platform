import { ConflictException } from '@nestjs/common';
import { ResponseMessages } from '@credebl/common/response-messages';
import { NotificationRepository } from './notification.repository';

describe('NotificationRepository.storeOrgWebhookEndpoint', () => {
  const create = jest.fn();
  const repository = new NotificationRepository({ notification: { create } } as never, { error: jest.fn() } as never);
  const payload = { orgId: '11111111-1111-4111-8111-111111111111', notificationWebhook: 'https://example.com/hook' };

  it('reports a second registration as a conflict', async () => {
    create.mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));

    await expect(repository.storeOrgWebhookEndpoint(payload)).rejects.toThrow(
      new ConflictException(ResponseMessages.notification.error.conflict)
    );
  });

  it('passes other errors through', async () => {
    const error = new Error('connection lost');
    create.mockRejectedValueOnce(error);

    await expect(repository.storeOrgWebhookEndpoint(payload)).rejects.toBe(error);
  });
});
