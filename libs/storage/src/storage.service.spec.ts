const mockLocal = { tag: 'local', getFile: jest.fn() };
const mockRustFs = { tag: 'rustfs', getFile: jest.fn() };
const mockS3 = { tag: 's3', getFile: jest.fn() };

jest.mock('./providers/local-fs-storage.provider', () => ({ LocalFsStorageService: jest.fn(() => mockLocal) }));
jest.mock('./providers/rustfs-storage.provider', () => ({ RustFsStorageService: jest.fn(() => mockRustFs) }));
jest.mock('./providers/s3-storage.provider', () => ({ S3StorageService: jest.fn(() => mockS3) }));

import { Logger } from '@nestjs/common';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  const originalEnv = { ...process.env };

  const clearStorageEnv = (): void => {
    for (const key of [
      'FILE_STORAGE_TYPE',
      'RUSTFS_ENDPOINT',
      'RUSTFS_ACCESS_KEY_ID',
      'RUSTFS_SECRET_ACCESS_KEY',
      'AWS_ACCESS_KEY',
      'AWS_PUBLIC_ACCESS_KEY',
      'AWS_S3_STOREOBJECT_ACCESS_KEY'
    ]) {
      delete process.env[key];
    }
  };

  beforeEach(() => {
    clearStorageEnv();
    jest.clearAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('startup log', () => {
    const logged = (): string => {
      const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      new StorageService();
      const messages = spy.mock.calls.map(([message]) => String(message));
      spy.mockRestore();
      return messages.join('\n');
    };

    it('reports the selected backend', () => {
      process.env.FILE_STORAGE_TYPE = 'aws';
      expect(logged()).toContain('File storage backend: aws');
    });

    it('reports the RustFS endpoint but never its keys', () => {
      process.env.RUSTFS_ENDPOINT = 'https://files.example.com';
      process.env.RUSTFS_ACCESS_KEY_ID = 'ACCESS-SHOULD-NOT-APPEAR';
      process.env.RUSTFS_SECRET_ACCESS_KEY = 'SECRET-SHOULD-NOT-APPEAR';
      const output = logged();
      expect(output).toContain('File storage backend: rustfs (endpoint https://files.example.com)');
      expect(output).not.toContain('SHOULD-NOT-APPEAR');
    });

    it('shows the default endpoint when RustFS is selected without one', () => {
      process.env.FILE_STORAGE_TYPE = 'rustfs';
      expect(logged()).toContain('http://localhost:9000 (default)');
    });
  });

  const delegate = async (): Promise<string> => {
    const service = new StorageService();
    await service.getFile('k');
    return [mockLocal, mockRustFs, mockS3].find((p) => 0 < p.getFile.mock.calls.length)?.tag;
  };

  it('defaults to RustFS when nothing is configured', async () => {
    await expect(delegate()).resolves.toBe('rustfs');
  });

  it('falls back to S3 when only S3 credentials are configured', async () => {
    process.env.AWS_ACCESS_KEY = 'key';
    await expect(delegate()).resolves.toBe('s3');
  });

  it('keeps RustFS when it is configured alongside S3 credentials', async () => {
    process.env.RUSTFS_ENDPOINT = 'http://rustfs:9000';
    process.env.RUSTFS_ACCESS_KEY_ID = 'id';
    process.env.RUSTFS_SECRET_ACCESS_KEY = 'secret';
    process.env.AWS_ACCESS_KEY = 'key';
    await expect(delegate()).resolves.toBe('rustfs');
  });

  it.each([
    ['aws', 's3'],
    ['s3', 's3'],
    ['rustfs', 'rustfs'],
    ['local', 'local']
  ])('honours FILE_STORAGE_TYPE=%s', async (type, expected) => {
    process.env.FILE_STORAGE_TYPE = type;
    await expect(delegate()).resolves.toBe(expected);
  });

  it('forwards every operation to the selected provider', async () => {
    process.env.FILE_STORAGE_TYPE = 'local';
    const provider = {
      uploadFileToS3Bucket: jest.fn().mockResolvedValue('url'),
      uploadCsvFile: jest.fn().mockResolvedValue(undefined),
      getFile: jest.fn().mockResolvedValue('file'),
      deleteFile: jest.fn().mockResolvedValue(undefined),
      storeObject: jest.fn().mockResolvedValue('stored')
    };
    Object.assign(mockLocal, provider);
    const service = new StorageService();

    await expect(service.uploadFileToS3Bucket(Buffer.from('x'), 'png', 'f', 'b', 'base64', 'p')).resolves.toBe('url');
    await service.uploadCsvFile('k', 'v');
    await expect(service.getFile('k')).resolves.toBe('file');
    await service.deleteFile('k');
    await expect(service.storeObject(true, 'k', {})).resolves.toBe('stored');

    expect(provider.uploadFileToS3Bucket).toHaveBeenCalledWith(Buffer.from('x'), 'png', 'f', 'b', 'base64', 'p');
    expect(provider.uploadCsvFile).toHaveBeenCalledWith('k', 'v');
    expect(provider.deleteFile).toHaveBeenCalledWith('k');
    expect(provider.storeObject).toHaveBeenCalledWith(true, 'k', {});
  });
});
