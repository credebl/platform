import { IStorageService, IStoredFile, IStoredObject } from './storage.interface';
import { Injectable, Logger } from '@nestjs/common';
import { LocalFsStorageService } from './providers/local-fs-storage.provider';
import { RustFsStorageService } from './providers/rustfs-storage.provider';
import { S3StorageService } from './providers/s3-storage.provider';
import { resolveStorageType } from './storage-type.util';

// Non-secret detail for the startup log. Never include keys.
function describeBackend(storageType: string): string {
  if ('rustfs' === storageType) {
    return ` (endpoint ${process.env.RUSTFS_ENDPOINT || 'http://localhost:9000 (default)'})`;
  }
  return '';
}

@Injectable()
export class StorageService implements IStorageService {
  private readonly storage: IStorageService;

  private readonly logger = new Logger(StorageService.name);

  constructor() {
    const storageType = resolveStorageType();
    this.logger.log(`File storage backend: ${storageType}${describeBackend(storageType)}`);
    switch (storageType) {
      case 'local':
        this.storage = new LocalFsStorageService();
        break;
      case 'aws':
        this.storage = new S3StorageService();
        break;
      default:
        this.storage = new RustFsStorageService();
        break;
    }
  }

  async uploadFileToS3Bucket(
    fileBuffer: Buffer,
    ext: string,
    filename: string,
    bucketName: string,
    encoding: string,
    pathAWS?: string
  ): Promise<string> {
    return this.storage.uploadFileToS3Bucket(fileBuffer, ext, filename, bucketName, encoding, pathAWS);
  }

  async uploadCsvFile(key: string, body: unknown): Promise<void> {
    return this.storage.uploadCsvFile(key, body);
  }

  async getFile(key: string): Promise<IStoredFile> {
    return this.storage.getFile(key);
  }

  async deleteFile(key: string): Promise<void> {
    return this.storage.deleteFile(key);
  }

  async storeObject(persistent: boolean, key: string, body: unknown): Promise<IStoredObject> {
    return this.storage.storeObject(persistent, key, body);
  }
}
