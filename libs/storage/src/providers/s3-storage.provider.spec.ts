import { S3StorageService } from './s3-storage.provider';
import { fetchSecrets } from '@credebl/common/utils/secretLoader.util';
import { CommonConstants } from '@credebl/common/common.constant';

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn()
}));
jest.mock('@credebl/common/utils/secretLoader.util', () => ({
  fetchSecrets: jest.fn()
}));

import { S3Client } from '@aws-sdk/client-s3';

const MockedS3 = S3Client as unknown as jest.Mock;
const mockedFetchSecrets = fetchSecrets as jest.MockedFunction<typeof fetchSecrets>;

type ClientGetter = () => Promise<S3Client>;

describe('S3StorageService', () => {
  const originalEnv = { ...process.env };
  let service: S3StorageService;

  beforeEach(() => {
    delete process.env.AWS_REGION;
    delete process.env.AWS_ACCESS_KEY;
    delete process.env.AWS_SECRET_KEY;
    delete process.env.AWS_PUBLIC_REGION;
    delete process.env.AWS_PUBLIC_ACCESS_KEY;
    delete process.env.AWS_PUBLIC_SECRET_KEY;
    delete process.env.AWS_S3_STOREOBJECT_REGION;
    delete process.env.AWS_S3_STOREOBJECT_ACCESS_KEY;
    delete process.env.AWS_S3_STOREOBJECT_SECRET_KEY;
    service = new S3StorageService();
    jest.clearAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('builds the internal S3 client from provider-sourced credentials', async () => {
    mockedFetchSecrets.mockResolvedValue({ AWS_ACCESS_KEY: 'secret-key', AWS_SECRET_KEY: 'secret-secret' });
    process.env.AWS_REGION = 'us-east-1';

    await (service as unknown as { getS3Client: ClientGetter }).getS3Client();

    expect(mockedFetchSecrets).toHaveBeenCalledWith(CommonConstants.AWS_KEY);
    expect(MockedS3).toHaveBeenCalledWith({
      credentials: { accessKeyId: 'secret-key', secretAccessKey: 'secret-secret' },
      region: 'us-east-1'
    });
  });

  it('falls back to environment variables for the internal client', async () => {
    mockedFetchSecrets.mockResolvedValue({});
    process.env.AWS_REGION = 'us-east-1';
    process.env.AWS_ACCESS_KEY = 'env-key';
    process.env.AWS_SECRET_KEY = 'env-secret';

    await (service as unknown as { getS3Client: ClientGetter }).getS3Client();

    expect(MockedS3).toHaveBeenCalledWith({
      credentials: { accessKeyId: 'env-key', secretAccessKey: 'env-secret' },
      region: 'us-east-1'
    });
  });

  it('builds the public S3 client from the public credential pair', async () => {
    mockedFetchSecrets.mockResolvedValue({
      AWS_PUBLIC_ACCESS_KEY: 'public-key',
      AWS_PUBLIC_SECRET_KEY: 'public-secret'
    });
    process.env.AWS_PUBLIC_REGION = 'ap-south-1';

    await (service as unknown as { getPublicS3Client: ClientGetter }).getPublicS3Client();

    expect(MockedS3).toHaveBeenCalledWith({
      credentials: { accessKeyId: 'public-key', secretAccessKey: 'public-secret' },
      region: 'ap-south-1'
    });
  });

  it('builds the store-object S3 client from the store-object credential pair', async () => {
    mockedFetchSecrets.mockResolvedValue({
      AWS_S3_STOREOBJECT_ACCESS_KEY: 'store-key',
      AWS_S3_STOREOBJECT_SECRET_KEY: 'store-secret'
    });
    process.env.AWS_S3_STOREOBJECT_REGION = 'eu-west-1';

    await (service as unknown as { getStoreObjectS3Client: ClientGetter }).getStoreObjectS3Client();

    expect(MockedS3).toHaveBeenCalledWith({
      credentials: { accessKeyId: 'store-key', secretAccessKey: 'store-secret' },
      region: 'eu-west-1'
    });
  });

  it('builds the stored-object URL from the bucket and store-object region', () => {
    process.env.AWS_S3_STOREOBJECT_REGION = 'eu-west-1';

    expect(service.getObjectUrl('obj-bucket', 'default/abc')).toBe(
      'https://obj-bucket.s3.eu-west-1.amazonaws.com/default/abc'
    );
  });

  it.each([
    ['getS3Client', 'AWS_ACCESS_KEY', 'AWS_SECRET_KEY', 'AWS_REGION'],
    ['getPublicS3Client', 'AWS_PUBLIC_ACCESS_KEY', 'AWS_PUBLIC_SECRET_KEY', 'AWS_PUBLIC_REGION'],
    ['getStoreObjectS3Client', 'AWS_S3_STOREOBJECT_ACCESS_KEY', 'AWS_S3_STOREOBJECT_SECRET_KEY', 'AWS_S3_STOREOBJECT_REGION']
  ])('%s omits static credentials when no keys are set, so the default provider chain is used', async (getter, _a, _s, regionVar) => {
    mockedFetchSecrets.mockResolvedValue({});
    process.env[regionVar] = 'us-east-1';

    await (service as unknown as Record<string, ClientGetter>)[getter]();

    expect(MockedS3).toHaveBeenCalledWith({ region: 'us-east-1' });
    expect(MockedS3.mock.calls[0][0]).not.toHaveProperty('credentials');
  });

  it.each([
    ['getS3Client', 'AWS_ACCESS_KEY', 'AWS_SECRET_KEY'],
    ['getPublicS3Client', 'AWS_PUBLIC_ACCESS_KEY', 'AWS_PUBLIC_SECRET_KEY'],
    ['getStoreObjectS3Client', 'AWS_S3_STOREOBJECT_ACCESS_KEY', 'AWS_S3_STOREOBJECT_SECRET_KEY']
  ])('%s omits static credentials when only one of the two keys is set', async (getter, accessVar) => {
    mockedFetchSecrets.mockResolvedValue({});
    process.env[accessVar] = 'only-the-id';

    await (service as unknown as Record<string, ClientGetter>)[getter]();

    expect(MockedS3.mock.calls[0][0]).not.toHaveProperty('credentials');
  });

  it('percent-encodes each key segment in public and object URLs', () => {
    process.env.AWS_PUBLIC_REGION = 'ap-south-1';
    process.env.AWS_S3_STOREOBJECT_REGION = 'eu-west-1';

    expect(service.getPublicUrl('b', 'orgs/org%20logo-1.png')).toBe(
      'https://b.s3.ap-south-1.amazonaws.com/orgs/org%2520logo-1.png'
    );
    expect(service.getObjectUrl('b', 'persist/a b')).toBe('https://b.s3.eu-west-1.amazonaws.com/persist/a%20b');
  });

  it('builds the public URL from the bucket and public region', () => {
    process.env.AWS_PUBLIC_REGION = 'ap-south-1';

    expect(service.getPublicUrl('my-bucket', 'logos/logo.png')).toBe(
      'https://my-bucket.s3.ap-south-1.amazonaws.com/logos/logo.png'
    );
  });

  describe('credential mode logging', () => {
    type Logged = { logger: { log: jest.Mock; warn: jest.Mock } };
    const spyLogger = (): Logged['logger'] => {
      const logger = { log: jest.fn(), warn: jest.fn() };
      (service as unknown as Logged).logger = logger;
      return logger;
    };
    const getClient = (): Promise<S3Client> => (service as unknown as { getS3Client: ClientGetter }).getS3Client();

    it('reports the default credential chain when no keys are set', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      process.env.AWS_REGION = 'us-east-1';
      const logger = spyLogger();

      await getClient();

      expect(logger.warn).not.toHaveBeenCalled();
      expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('default AWS credential chain'));
      expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('region us-east-1'));
    });

    it('reports static keys without printing them', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY = 'AKIA-SHOULD-NOT-APPEAR';
      process.env.AWS_SECRET_KEY = 'SECRET-SHOULD-NOT-APPEAR';
      const logger = spyLogger();

      await getClient();

      expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('static access keys'));
      const output = JSON.stringify([...logger.log.mock.calls, ...logger.warn.mock.calls]);
      expect(output).not.toContain('SHOULD-NOT-APPEAR');
    });

    it('warns, naming both variables, when only one key of the pair is set', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ACCESS_KEY = 'AKIA-SHOULD-NOT-APPEAR';
      const logger = spyLogger();

      await getClient();

      expect(logger.warn).toHaveBeenCalledTimes(1);
      const [[message]] = logger.warn.mock.calls as string[][];
      expect(message).toContain('AWS_ACCESS_KEY');
      expect(message).toContain('AWS_SECRET_KEY');
      expect(message).not.toContain('SHOULD-NOT-APPEAR');
      // the half-set pair is ignored, so no static credentials are passed
      expect(MockedS3).toHaveBeenCalledWith({ region: 'us-east-1' });
    });

    it('also warns when only the secret is set', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      process.env.AWS_SECRET_KEY = 'SECRET-SHOULD-NOT-APPEAR';
      const logger = spyLogger();

      await getClient();

      expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('logs once per client, not on every call', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      process.env.AWS_ACCESS_KEY = 'half';
      const logger = spyLogger();

      await getClient();
      await getClient();
      await getClient();

      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('tracks the three clients separately', async () => {
      mockedFetchSecrets.mockResolvedValue({});
      const logger = spyLogger();

      await getClient();
      await (service as unknown as { getPublicS3Client: ClientGetter }).getPublicS3Client();
      await (service as unknown as { getStoreObjectS3Client: ClientGetter }).getStoreObjectS3Client();

      expect(logger.log).toHaveBeenCalledTimes(3);
    });
  });
});
