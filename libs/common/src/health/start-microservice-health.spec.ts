import { INestMicroservice } from '@nestjs/common';
import { startMicroserviceHealth } from './health-server';

// natsCheck would open a real connection; the nats client is mocked so the tests stay offline.
jest.mock('nats', () => ({
  connect: jest.fn().mockResolvedValue({ isClosed: () => false, flush: jest.fn().mockResolvedValue(undefined) })
}));

const ENV_KEYS = ['HEALTH_PORT', 'ENABLE_BAO', 'BAO_URL', 'FILE_STORAGE_TYPE', 'REDIS_HOST', 'KEYCLOAK_DOMAIN'];

describe('startMicroserviceHealth', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    ENV_KEYS.forEach((key) => {
      saved[key] = process.env[key];
      delete process.env[key];
    });
  });
  afterEach(() => {
    ENV_KEYS.forEach((key) => (undefined === saved[key] ? delete process.env[key] : (process.env[key] = saved[key])));
  });

  const fakeApp = (): { app: INestMicroservice; get: jest.Mock } => {
    const get = jest.fn().mockReturnValue({ $queryRaw: jest.fn().mockResolvedValue([]) });
    return { app: { get } as unknown as INestMicroservice, get };
  };

  it('does not look up PrismaService when database is false (Nest exits the process on a failed lookup)', () => {
    const { app, get } = fakeApp();
    startMicroserviceHealth(app, 'agent-provisioning', {}, { database: false });
    expect(get).not.toHaveBeenCalled();
  });

  it('looks up PrismaService by default', () => {
    const { app, get } = fakeApp();
    startMicroserviceHealth(app, 'user', {});
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does not start the HTTP listener without HEALTH_PORT, but still probes dependencies', () => {
    const { app, get } = fakeApp();
    expect(startMicroserviceHealth(app, 'user', {})).toBeUndefined();
    expect(get).toHaveBeenCalled();
  });

  it('starts the HTTP listener when HEALTH_PORT is set', async () => {
    process.env.HEALTH_PORT = '0';
    const { app } = fakeApp();
    const server = startMicroserviceHealth(app, 'user', {});
    expect(server).toBeDefined();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });
});
