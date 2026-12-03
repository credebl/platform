jest.mock('@aws-sdk/client-s3', () => ({
  ...jest.requireActual('@aws-sdk/client-s3'),
  S3Client: jest.fn()
}));

jest.mock('@credebl/common/utils/secretLoader.util', () => ({
  fetchSecrets: jest.fn()
}));

import { CommonConstants } from '@credebl/common/common.constant';
import { RustFsStorageService } from './rustfs-storage.provider';
import { S3Client } from '@aws-sdk/client-s3';
import { fetchSecrets } from '@credebl/common/utils/secretLoader.util';

const mockedFetchSecrets = fetchSecrets as jest.MockedFunction<typeof fetchSecrets>;

const MockedS3Client = S3Client as unknown as jest.Mock;
type ClientGetter = () => Promise<S3Client>;

describe('RustFsStorageService', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    for (const key of [
      'RUSTFS_ENDPOINT',
      'RUSTFS_REGION',
      'AWS_REGION',
      'AWS_PUBLIC_REGION',
      'AWS_S3_STOREOBJECT_REGION'
    ]) {
      delete process.env[key];
    }
    process.env.RUSTFS_ACCESS_KEY_ID = 'rustfs-id';
    process.env.RUSTFS_SECRET_ACCESS_KEY = 'rustfs-secret';
    jest.clearAllMocks();
    mockedFetchSecrets.mockResolvedValue({});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('builds a path-style client against the configured endpoint', async () => {
    process.env.RUSTFS_ENDPOINT = 'http://rustfs:9000';
    process.env.AWS_REGION = 'eu-west-1';

    await (new RustFsStorageService() as unknown as { getS3Client: ClientGetter }).getS3Client();

    expect(MockedS3Client).toHaveBeenCalledWith({
      credentials: { accessKeyId: 'rustfs-id', secretAccessKey: 'rustfs-secret' },
      endpoint: 'http://rustfs:9000',
      forcePathStyle: true,
      region: 'eu-west-1',
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED'
    });
  });

  it('defaults the endpoint to localhost:9000', async () => {
    await (new RustFsStorageService() as unknown as { getS3Client: ClientGetter }).getS3Client();
    expect(MockedS3Client.mock.calls[0][0].endpoint).toBe('http://localhost:9000');
  });

  it('always supplies a region, because AWS SDK v3 requires one', async () => {
    await (new RustFsStorageService() as unknown as { getS3Client: ClientGetter }).getS3Client();
    expect(MockedS3Client.mock.calls[0][0].region).toBe('us-east-1');
  });

  it('prefers the per-client region, then RUSTFS_REGION', async () => {
    process.env.RUSTFS_REGION = 'rustfs-region';
    process.env.AWS_PUBLIC_REGION = 'ap-south-1';
    const service = new RustFsStorageService() as unknown as Record<string, ClientGetter>;

    await service.getPublicS3Client();
    await service.getStoreObjectS3Client();

    expect(MockedS3Client.mock.calls[0][0].region).toBe('ap-south-1');
    expect(MockedS3Client.mock.calls[1][0].region).toBe('rustfs-region');
  });

  it('builds path-style urls from the endpoint', () => {
    process.env.RUSTFS_ENDPOINT = 'http://rustfs:9000';
    const service = new RustFsStorageService();

    expect(service.getPublicUrl('logos', 'org/logo.png')).toBe('http://rustfs:9000/logos/org/logo.png');
    expect(service.getObjectUrl('objs', 'persist/abc')).toBe('http://rustfs:9000/objs/persist/abc');
  });

  it('percent-encodes each key segment so the url resolves to the stored key', () => {
    process.env.RUSTFS_ENDPOINT = 'http://rustfs:9000';
    const service = new RustFsStorageService();

    // the key already contains a literal "%20"; the server decodes the url once, so it must become "%2520"
    expect(service.getPublicUrl('logos', 'orgs/org%20logo-1.png')).toBe('http://rustfs:9000/logos/orgs/org%2520logo-1.png');
    expect(service.getObjectUrl('objs', 'persist/a b')).toBe('http://rustfs:9000/objs/persist/a%20b');
  });

  describe('credentials from OpenBao', () => {
    const credentialsUsed = (): unknown => MockedS3Client.mock.calls[0][0].credentials;
    const getClient = (): Promise<S3Client> => (new RustFsStorageService() as unknown as { getS3Client: ClientGetter }).getS3Client();

    it('reads the credebl_rustfs_keys secret', async () => {
      await getClient();

      expect(mockedFetchSecrets).toHaveBeenCalledWith(CommonConstants.RUSTFS_KEY);
    });

    it('prefers the secret over the environment', async () => {
      mockedFetchSecrets.mockResolvedValue({
        RUSTFS_ACCESS_KEY_ID: 'bao-id',
        RUSTFS_SECRET_ACCESS_KEY: 'bao-secret'
      });

      await getClient();

      expect(credentialsUsed()).toEqual({ accessKeyId: 'bao-id', secretAccessKey: 'bao-secret' });
    });

    it('fills in whichever value the secret does not hold from the environment', async () => {
      mockedFetchSecrets.mockResolvedValue({ RUSTFS_ACCESS_KEY_ID: 'bao-id' });

      await getClient();

      expect(credentialsUsed()).toEqual({ accessKeyId: 'bao-id', secretAccessKey: 'rustfs-secret' });
    });

    it('works with credentials only in OpenBao and none in the environment', async () => {
      delete process.env.RUSTFS_ACCESS_KEY_ID;
      delete process.env.RUSTFS_SECRET_ACCESS_KEY;
      mockedFetchSecrets.mockResolvedValue({
        RUSTFS_ACCESS_KEY_ID: 'bao-id',
        RUSTFS_SECRET_ACCESS_KEY: 'bao-secret'
      });

      await getClient();

      expect(credentialsUsed()).toEqual({ accessKeyId: 'bao-id', secretAccessKey: 'bao-secret' });
    });

    it('falls back to the environment when the secret does not exist in OpenBao (404)', async () => {
      mockedFetchSecrets.mockRejectedValue(new Error('Fetch failed: Status 404'));

      await getClient();

      expect(credentialsUsed()).toEqual({ accessKeyId: 'rustfs-id', secretAccessKey: 'rustfs-secret' });
    });

    it.each([
      'Fetch failed: Status 500',
      'Authentication failed: Status 403',
      'Authentication failed: Status 404',
      'OpenBao secrets fetch request timed out.'
])(
      'does not hide an OpenBao failure (%s)',
      async (message: string) => {
        mockedFetchSecrets.mockRejectedValue(new Error(message));

        await expect(getClient()).rejects.toThrow(message);
        expect(MockedS3Client).not.toHaveBeenCalled();
      }
    );

    it('serves the public and store-object clients from the same secret', async () => {
      mockedFetchSecrets.mockResolvedValue({
        RUSTFS_ACCESS_KEY_ID: 'bao-id',
        RUSTFS_SECRET_ACCESS_KEY: 'bao-secret'
      });
      const service = new RustFsStorageService() as unknown as {
        getPublicS3Client: ClientGetter;
        getStoreObjectS3Client: ClientGetter;
      };

      await service.getPublicS3Client();
      await service.getStoreObjectS3Client();

      expect(MockedS3Client.mock.calls.map(([config]) => config.credentials)).toEqual([
        { accessKeyId: 'bao-id', secretAccessKey: 'bao-secret' },
        { accessKeyId: 'bao-id', secretAccessKey: 'bao-secret' }
      ]);
    });
  });
});
