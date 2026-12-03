jest.mock('@credebl/common/utils/secretLoader.util', () => ({
  fetchSecrets: jest.fn().mockResolvedValue({})
}));

import * as os from 'node:os';
import * as path from 'node:path';

import { promises as fs } from 'node:fs';

import { FakeS3Server } from './testing/fake-s3-server';
import { RpcException } from '@nestjs/microservices';
import { RustFsStorageService } from './providers/rustfs-storage.provider';
import { S3StorageService } from './providers/s3-storage.provider';
import { StorageService } from './storage.service';
import { resolveStorageType } from './storage-type.util';

/**
 * Integration tests: the real AWS SDK v3 client talks HTTP to an in-process S3-compatible server,
 * going through StorageService exactly as the apps do.
 */
describe('Storage integration (AWS SDK v3)', () => {
  const originalEnv = { ...process.env };
  const server = new FakeS3Server();
  let endpoint: string;

  beforeAll(async () => {
    endpoint = await server.start();
  });

  afterAll(async () => {
    await server.stop();
  });

  const useRustFs = (): void => {
    process.env.FILE_STORAGE_TYPE = 'rustfs';
    process.env.RUSTFS_ENDPOINT = endpoint;
    process.env.RUSTFS_ACCESS_KEY_ID = 'test-id';
    process.env.RUSTFS_SECRET_ACCESS_KEY = 'test-secret';
    process.env.FILE_SHARING_BUCKET = 'share';
    process.env.STOREOBJECT_BUCKET = 'objs';
  };

  beforeEach(() => {
    server.reset();
    process.env = { ...originalEnv };
    useRustFs();
  });

  afterAll(() => {
    process.env = { ...originalEnv };
  });

  describe('RustFS (default backend)', () => {
    it('round-trips a bulk-issuance CSV: upload, read as text, delete', async () => {
      const storage = new StorageService();
      const csv = 'email,name\na@example.com,A\nb@example.com,B\n';

      await storage.uploadCsvFile('imports/batch-1.csv', csv);
      expect(server.objects.get('/share/imports/batch-1.csv')?.toString()).toBe(csv);

      const file = await storage.getFile('imports/batch-1.csv');
      await expect(file.Body.transformToString()).resolves.toBe(csv);

      await storage.deleteFile('imports/batch-1.csv');
      expect(server.objects.has('/share/imports/batch-1.csv')).toBe(false);
    });

    it('preserves non-ASCII CSV content', async () => {
      const storage = new StorageService();
      const csv = 'name\nZoë\n日本語\n';

      await storage.uploadCsvFile('imports/unicode.csv', csv);
      const file = await storage.getFile('imports/unicode.csv');

      await expect(file.Body.transformToString()).resolves.toBe(csv);
    });

    it('stores a shortened-url object and returns Key, Bucket and a path-style Location', async () => {
      const storage = new StorageService();

      const result = await storage.storeObject(true, 'uuid-1', { invitation: 'https://example.com' });

      expect(result).toEqual({
        Key: 'persist/uuid-1',
        Bucket: 'objs',
        Location: `${endpoint}/objs/persist/uuid-1`
      });
      expect(JSON.parse(server.objects.get('/objs/persist/uuid-1').toString())).toEqual({
        invitation: 'https://example.com'
      });
    });

    it('uploads a public logo and returns a url that resolves to the stored object', async () => {
      const storage = new StorageService();

      const url = await storage.uploadFileToS3Bucket(Buffer.from('PNGDATA'), 'png', 'org logo', 'logos', 'base64', 'orgs');

      // the filename is encodeURIComponent-ed into the key (so the key holds a literal "%20") and the url
      // must encode it again; fetching the url must reach exactly the stored object
      expect(url.startsWith(`${endpoint}/logos/orgs/org%2520logo-`)).toBe(true);
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('PNGDATA');
      expect(server.requests.find((r) => 'PUT' === r.method).headers['content-type']).toBe('image/png');
    });

    it('signs requests (AWS Signature V4) with the configured credentials', async () => {
      const storage = new StorageService();

      await storage.uploadCsvFile('imports/signed.csv', 'x');

      const {authorization} = server.requests[0].headers;
      expect(authorization).toContain('AWS4-HMAC-SHA256');
      expect(authorization).toContain('Credential=test-id/');
    });

    it('does not send the newer default checksum headers that S3-compatible servers can reject', async () => {
      const storage = new StorageService();

      await storage.uploadCsvFile('imports/checksum.csv', 'x');
      await storage.storeObject(false, 'k', {});

      for (const request of server.requests) {
        const checksumHeaders = Object.keys(request.headers).filter(
          (header) => header.startsWith('x-amz-checksum') || header.startsWith('x-amz-sdk-checksum')
        );
        expect(checksumHeaders).toEqual([]);
        expect(request.headers['content-encoding'] ?? '').not.toContain('aws-chunked');
      }
    });

    it('rejects with an RpcException when the file does not exist', async () => {
      const storage = new StorageService();

      await expect(storage.getFile('imports/missing.csv')).rejects.toBeInstanceOf(RpcException);
    });
  });

  describe('backend selection', () => {
    it('defaults to RustFS when FILE_STORAGE_TYPE is unset and RustFS is configured', async () => {
      delete process.env.FILE_STORAGE_TYPE;
      const storage = new StorageService();

      await storage.uploadCsvFile('imports/default.csv', 'x');

      expect(server.objects.has('/share/imports/default.csv')).toBe(true);
    });

    it('selects the RustFS provider when nothing is configured', () => {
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

      const storage = new StorageService();

      expect(resolveStorageType()).toBe('rustfs');
      expect((storage as unknown as { storage: unknown }).storage).toBeInstanceOf(RustFsStorageService);
      expect(server.requests).toHaveLength(0);
    });

    it('selects the S3 provider as the fallback when only S3 credentials are configured', () => {
      for (const key of ['FILE_STORAGE_TYPE', 'RUSTFS_ENDPOINT', 'RUSTFS_ACCESS_KEY_ID', 'RUSTFS_SECRET_ACCESS_KEY']) {
        delete process.env[key];
      }
      process.env.AWS_S3_STOREOBJECT_ACCESS_KEY = 'store-key';

      const storage = new StorageService();

      expect(resolveStorageType()).toBe('aws');
      expect((storage as unknown as { storage: unknown }).storage).toBeInstanceOf(S3StorageService);
    });
  });

  describe('S3 fallback', () => {
    it('writes through the S3 provider when explicitly selected', async () => {
      process.env.FILE_STORAGE_TYPE = 'aws';
      process.env.AWS_ACCESS_KEY = 'aws-id';
      process.env.AWS_SECRET_KEY = 'aws-secret';
      process.env.AWS_REGION = 'us-east-1';
      process.env.AWS_ENDPOINT_URL_S3 = endpoint;
      process.env.AWS_S3_FORCE_PATH_STYLE = 'true';
      const storage = new StorageService();

      await storage.uploadCsvFile('imports/s3.csv', 'a,b');

      expect(server.requests[0].headers.authorization).toContain('Credential=aws-id/');
      expect(server.objects.get('/share/imports/s3.csv')?.toString()).toBe('a,b');
    });
  });

  describe('local backend', () => {
    it('serves the same read API from the filesystem', async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'credebl-storage-it-'));
      jest.spyOn(process, 'cwd').mockReturnValue(dir);
      process.env.FILE_STORAGE_TYPE = 'local';
      process.env.PLATFORM_URL = 'http://platform.test';
      try {
        const storage = new StorageService();

        await storage.uploadCsvFile('imports/local.csv', 'a,b\n1,2\n');
        const file = await storage.getFile('imports/local.csv');

        await expect(file.Body.transformToString()).resolves.toBe('a,b\n1,2\n');
        expect(server.requests).toHaveLength(0);
      } finally {
        jest.restoreAllMocks();
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  });
});
