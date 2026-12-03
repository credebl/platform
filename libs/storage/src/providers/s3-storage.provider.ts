import { BaseS3StorageService } from './base-s3-storage.provider';
import { CommonConstants } from 'libs/common/src/common.constant';
import { Injectable } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { fetchSecrets } from '@credebl/common/utils/secretLoader.util';

@Injectable()
export class S3StorageService extends BaseS3StorageService {
  // Static credentials are passed only when both keys are present; otherwise the SDK's default
  // provider chain (IAM role, shared credentials file, ...) is used.
  private createClient(
    accessKeyId: string | undefined,
    secretAccessKey: string | undefined,
    region: string | undefined
  ): S3Client {
    return new S3Client({
      ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
      region
    });
  }

  protected async getS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      secrets.AWS_ACCESS_KEY ?? process.env.AWS_ACCESS_KEY,
      secrets.AWS_SECRET_KEY ?? process.env.AWS_SECRET_KEY,
      process.env.AWS_REGION
    );
  }

  protected async getPublicS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      secrets.AWS_PUBLIC_ACCESS_KEY ?? process.env.AWS_PUBLIC_ACCESS_KEY,
      secrets.AWS_PUBLIC_SECRET_KEY ?? process.env.AWS_PUBLIC_SECRET_KEY,
      process.env.AWS_PUBLIC_REGION
    );
  }

  protected async getStoreObjectS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      secrets.AWS_S3_STOREOBJECT_ACCESS_KEY ?? process.env.AWS_S3_STOREOBJECT_ACCESS_KEY,
      secrets.AWS_S3_STOREOBJECT_SECRET_KEY ?? process.env.AWS_S3_STOREOBJECT_SECRET_KEY,
      process.env.AWS_S3_STOREOBJECT_REGION
    );
  }

  getPublicUrl(bucketName: string, fileKey: string): string {
    return `https://${bucketName}.s3.${process.env.AWS_PUBLIC_REGION}.amazonaws.com/${this.encodeKeyForUrl(fileKey)}`;
  }

  getObjectUrl(bucketName: string, objectKey: string): string {
    return `https://${bucketName}.s3.${process.env.AWS_S3_STOREOBJECT_REGION}.amazonaws.com/${this.encodeKeyForUrl(objectKey)}`;
  }
}
