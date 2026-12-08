import * as os from 'node:os';
import * as path from 'node:path';

import { promises as fs } from 'node:fs';

import { HttpException } from '@nestjs/common';
import { LocalFsStorageService } from './local-fs-storage.provider';

describe('LocalFsStorageService', () => {
  const originalEnv = { ...process.env };
  let tmpDir: string;
  let service: LocalFsStorageService;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'credebl-localfs-'));
    jest.spyOn(process, 'cwd').mockReturnValue(tmpDir);
    process.env.FILE_SHARING_BUCKET = 'share';
    process.env.STOREOBJECT_BUCKET = 'objects';
    process.env.PLATFORM_URL = 'http://platform.test';
    service = new LocalFsStorageService();
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('round-trips a CSV and exposes it through Body.transformToString()', async () => {
    await service.uploadCsvFile('imports/data.csv', 'a,b\n1,2\n');

    const file = await service.getFile('imports/data.csv');

    await expect(file.Body.transformToString()).resolves.toBe('a,b\n1,2\n');
  });

  it('serialises non-string CSV bodies', async () => {
    await service.uploadCsvFile('imports/obj.csv', { a: 1 });
    const file = await service.getFile('imports/obj.csv');
    await expect(file.Body.transformToString()).resolves.toBe('{"a":1}');
  });

  it('deletes a stored file', async () => {
    await service.uploadCsvFile('imports/data.csv', 'x');
    await service.deleteFile('imports/data.csv');
    await expect(service.getFile('imports/data.csv')).rejects.toThrow();
  });

  it('stores objects and returns Key, Bucket and a platform Location', async () => {
    const result = await service.storeObject(true, 'abc', { hello: 'world' });

    expect(result).toEqual({
      Key: 'persist/abc.json',
      Bucket: 'objects',
      Location: 'http://platform.test/uploadedFiles/objects/persist/abc.json'
    });
    const onDisk = await fs.readFile(path.join(tmpDir, 'uploadedFiles', 'objects', 'persist', 'abc.json'), 'utf-8');
    expect(JSON.parse(onDisk)).toEqual({ hello: 'world' });
  });

  it('uses the default/ prefix for non-persistent objects', async () => {
    const result = await service.storeObject(false, 'abc', {});
    expect(result.Key).toBe('default/abc.json');
  });

  it('uploads a public file and returns its platform url', async () => {
    const url = await service.uploadFileToS3Bucket(Buffer.from('png'), 'png', 'logo', 'logos', 'base64', 'orgs');

    expect(url).toMatch(/^http:\/\/platform\.test\/uploadedFiles\/logos\/orgs\/logo-\d+\.png$/);
  });

  it('rejects a path that escapes the storage directory', async () => {
    await expect(
      service.uploadFileToS3Bucket(Buffer.from('x'), 'png', 'logo', 'logos', 'base64', '../../escape')
    ).rejects.toBeInstanceOf(HttpException);
  });
});
