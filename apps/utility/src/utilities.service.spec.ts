jest.mock('@credebl/storage', () => ({
  StorageService: jest.fn(),
  resolveStorageType: jest.fn()
}));
jest.mock('./utilities.repository', () => ({ UtilitiesRepository: jest.fn() }));
jest.mock('@credebl/common/email.service', () => ({ EmailService: jest.fn() }));

import { StorageService, resolveStorageType } from '@credebl/storage';

import { EmailService } from '@credebl/common/email.service';
import { UtilitiesRepository } from './utilities.repository';
import { UtilitiesService } from './utilities.service';

const mockedResolveStorageType = resolveStorageType as jest.MockedFunction<typeof resolveStorageType>;

describe('UtilitiesService.storeObject', () => {
  const originalEnv = { ...process.env };
  const storage = { storeObject: jest.fn() };
  let service: UtilitiesService;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SHORTENED_URL_DOMAIN = 'https://short.example.com';
    service = new UtilitiesService(
      {} as unknown as UtilitiesRepository,
      storage as unknown as StorageService,
      {} as unknown as EmailService
    );
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('returns the shortened-url domain plus the key for the S3 backend', async () => {
    mockedResolveStorageType.mockReturnValue('aws');
    storage.storeObject.mockResolvedValue({ Key: 'persist/abc', Location: 'https://ignored', Bucket: 'b' });

    await expect(service.storeObject({ persistent: true, storeObj: { a: 1 } })).resolves.toBe(
      'https://short.example.com/persist/abc'
    );
    expect(storage.storeObject).toHaveBeenCalledWith(true, expect.any(String), { a: 1 });
  });

  it.each(['rustfs', 'local'] as const)('returns the provider Location for the %s backend', async (type) => {
    mockedResolveStorageType.mockReturnValue(type);
    storage.storeObject.mockResolvedValue({ Key: 'persist/abc', Location: 'http://rustfs:9000/objs/persist/abc' });

    await expect(service.storeObject({ persistent: false, storeObj: {} })).resolves.toBe(
      'http://rustfs:9000/objs/persist/abc'
    );
  });

  it('surfaces storage failures with a clear message', async () => {
    mockedResolveStorageType.mockReturnValue('rustfs');
    storage.storeObject.mockRejectedValue(new Error('connection refused'));

    await expect(service.storeObject({ persistent: true, storeObj: {} })).rejects.toThrow(
      'An error occurred while uploading data to S3: connection refused'
    );
  });
});
