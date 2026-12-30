import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { HttpException, HttpStatus } from '@nestjs/common';

import { BaseS3StorageService } from './base-s3-storage.provider';
import { RpcException } from '@nestjs/microservices';

class TestProvider extends BaseS3StorageService {
  readonly send = jest.fn();
  private readonly client = { send: this.send } as unknown as S3Client;

  protected async getS3Client(): Promise<S3Client> {
    return this.client;
  }
  protected async getPublicS3Client(): Promise<S3Client> {
    return this.client;
  }
  protected async getStoreObjectS3Client(): Promise<S3Client> {
    return this.client;
  }
  getPublicUrl(bucketName: string, fileKey: string): string {
    return `public://${bucketName}/${fileKey}`;
  }
  getObjectUrl(bucketName: string, objectKey: string): string {
    return `object://${bucketName}/${objectKey}`;
  }
}

describe('BaseS3StorageService', () => {
  const originalEnv = { ...process.env };
  let provider: TestProvider;

  beforeEach(() => {
    process.env.FILE_SHARING_BUCKET = 'share-bucket';
    process.env.STOREOBJECT_BUCKET = 'object-bucket';
    provider = new TestProvider();
    jest.spyOn(Date, 'now').mockReturnValue(1700000000000);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe('uploadFileToS3Bucket', () => {
    it('sends a PutObjectCommand with the mapped content type and returns the public url', async () => {
      provider.send.mockResolvedValue({});

      const url = await provider.uploadFileToS3Bucket(Buffer.from('img'), 'png', 'my logo', 'logos', 'base64', 'orgs');

      const command = provider.send.mock.calls[0][0] as PutObjectCommand;
      expect(command).toBeInstanceOf(PutObjectCommand);
      expect(command.input).toEqual({
        Bucket: 'logos',
        Key: 'orgs/my%20logo-1700000000000.png',
        Body: Buffer.from('img'),
        ContentEncoding: 'base64',
        ContentType: 'image/png'
      });
      expect(url).toBe('public://logos/orgs/my%20logo-1700000000000.png');
    });

    it.each([
      ['csv', 'text/csv'],
      ['JPG', 'image/jpeg'],
      ['pdf', 'application/pdf'],
      ['unknownext', 'application/octet-stream']
    ])('maps the "%s" extension to %s', async (ext, mime) => {
      provider.send.mockResolvedValue({});
      await provider.uploadFileToS3Bucket(Buffer.from('x'), ext, 'f', 'b', 'base64');
      expect((provider.send.mock.calls[0][0] as PutObjectCommand).input.ContentType).toBe(mime);
    });

    it('maps upload failures to a 503 HttpException', async () => {
      provider.send.mockRejectedValue(new Error('boom'));

      await expect(provider.uploadFileToS3Bucket(Buffer.from('x'), 'png', 'f', 'b', 'base64')).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE
      });
      await expect(
        provider.uploadFileToS3Bucket(Buffer.from('x'), 'png', 'f', 'b', 'base64')
      ).rejects.toBeInstanceOf(HttpException);
    });
  });

  describe('uploadCsvFile', () => {
    it.each([
      ['a string', 'a,b\n1,2', 'a,b\n1,2'],
      ['a buffer', Buffer.from('x,y\n3,4'), 'x,y\n3,4'],
      ['an object', { a: 1 }, '{"a":1}']
    ])('stores %s as UTF-8 text in the sharing bucket', async (_label, input, expected) => {
      provider.send.mockResolvedValue({});

      await provider.uploadCsvFile('imports/file.csv', input);

      const command = provider.send.mock.calls[0][0] as PutObjectCommand;
      expect(command).toBeInstanceOf(PutObjectCommand);
      expect(command.input).toEqual({ Bucket: 'share-bucket', Key: 'imports/file.csv', Body: expected });
    });

    it('wraps failures in an RpcException', async () => {
      provider.send.mockRejectedValue(new Error('denied'));
      await expect(provider.uploadCsvFile('k', 'v')).rejects.toBeInstanceOf(RpcException);
    });
  });

  describe('getFile', () => {
    it('sends a GetObjectCommand and returns the response', async () => {
      const response = { Body: { transformToString: jest.fn() } };
      provider.send.mockResolvedValue(response);

      await expect(provider.getFile('imports/file.csv')).resolves.toBe(response);

      const command = provider.send.mock.calls[0][0] as GetObjectCommand;
      expect(command).toBeInstanceOf(GetObjectCommand);
      expect(command.input).toEqual({ Bucket: 'share-bucket', Key: 'imports/file.csv' });
    });

    it('turns request failures into an RpcException (the request is awaited)', async () => {
      provider.send.mockRejectedValue(new Error('NoSuchKey'));
      await expect(provider.getFile('missing')).rejects.toBeInstanceOf(RpcException);
    });
  });

  describe('deleteFile', () => {
    it('sends a DeleteObjectCommand for the key', async () => {
      provider.send.mockResolvedValue({});

      await provider.deleteFile('imports/file.csv');

      const command = provider.send.mock.calls[0][0] as DeleteObjectCommand;
      expect(command).toBeInstanceOf(DeleteObjectCommand);
      expect(command.input).toEqual({ Bucket: 'share-bucket', Key: 'imports/file.csv' });
    });

    it('wraps failures in an RpcException', async () => {
      provider.send.mockRejectedValue(new Error('denied'));
      await expect(provider.deleteFile('k')).rejects.toBeInstanceOf(RpcException);
    });
  });

  describe('storeObject', () => {
    it('stores persistent objects under persist/ and returns Key, Bucket and Location', async () => {
      provider.send.mockResolvedValue({});

      const result = await provider.storeObject(true, 'abc', { hello: 'world' });

      const command = provider.send.mock.calls[0][0] as PutObjectCommand;
      expect(command.input).toEqual({
        Bucket: 'object-bucket',
        Body: Buffer.from('{"hello":"world"}'),
        Key: 'persist/abc',
        ContentEncoding: 'base64',
        ContentType: 'application/json'
      });
      expect(result).toEqual({
        Key: 'persist/abc',
        Bucket: 'object-bucket',
        Location: 'object://object-bucket/persist/abc'
      });
    });

    it('stores non-persistent objects under default/', async () => {
      provider.send.mockResolvedValue({});
      const result = await provider.storeObject(false, 'abc', {});
      expect(result.Key).toBe('default/abc');
    });

    it('wraps failures in an RpcException', async () => {
      provider.send.mockRejectedValue(new Error('denied'));
      await expect(provider.storeObject(true, 'abc', {})).rejects.toBeInstanceOf(RpcException);
    });
  });
});
