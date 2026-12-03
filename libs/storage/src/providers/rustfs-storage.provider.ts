import { BaseS3StorageService } from './base-s3-storage.provider';
import { Injectable } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';

const DEFAULT_REGION = 'us-east-1';

@Injectable()
export class RustFsStorageService extends BaseS3StorageService {
  private readonly endpoint = process.env.RUSTFS_ENDPOINT || 'http://localhost:9000';

  private createClient(region: string | undefined): S3Client {
    return new S3Client({
      credentials: {
        accessKeyId: process.env.RUSTFS_ACCESS_KEY_ID,
        secretAccessKey: process.env.RUSTFS_SECRET_ACCESS_KEY
      },
      endpoint: this.endpoint,
      forcePathStyle: true,
      region: region || process.env.RUSTFS_REGION || DEFAULT_REGION,
      // RustFS (like most S3-compatible servers) does not require the newer default checksums
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED'
    });
  }

  protected async getS3Client(): Promise<S3Client> {
    return this.createClient(process.env.AWS_REGION);
  }

  protected async getPublicS3Client(): Promise<S3Client> {
    return this.createClient(process.env.AWS_PUBLIC_REGION);
  }

  protected async getStoreObjectS3Client(): Promise<S3Client> {
    return this.createClient(process.env.AWS_S3_STOREOBJECT_REGION);
  }

  getPublicUrl(bucketName: string, fileKey: string): string {
    return `${this.endpoint}/${bucketName}/${this.encodeKeyForUrl(fileKey)}`;
  }

  getObjectUrl(bucketName: string, objectKey: string): string {
    return `${this.endpoint}/${bucketName}/${this.encodeKeyForUrl(objectKey)}`;
  }
}
