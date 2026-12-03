import { BaseS3StorageService } from './base-s3-storage.provider';
import { CommonConstants } from 'libs/common/src/common.constant';
import { Injectable, Logger } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { fetchSecrets } from '@credebl/common/utils/secretLoader.util';

@Injectable()
export class S3StorageService extends BaseS3StorageService {
  private readonly logger = new Logger(S3StorageService.name);
  // Each client's credential mode is logged once, not on every call.
  private readonly reportedClients = new Set<string>();

  // Static credentials are passed only when both keys are present; otherwise the SDK's default
  // provider chain (IAM role, shared credentials file, ...) is used.
  private createClient(
    client: { name: string; accessKeyVar: string; secretKeyVar: string },
    accessKeyId: string | undefined,
    secretAccessKey: string | undefined,
    region: string | undefined
  ): S3Client {
    const useStaticKeys = Boolean(accessKeyId && secretAccessKey);
    if (!this.reportedClients.has(client.name)) {
      this.reportedClients.add(client.name);
      if (!useStaticKeys && (accessKeyId || secretAccessKey)) {
        this.logger.warn(
          `S3 ${client.name} client: only one of ${client.accessKeyVar} and ${client.secretKeyVar} is set, ` +
            'so both are ignored and the default AWS credential chain is used. Set both or neither.'
        );
      }
      this.logger.log(
        `S3 ${client.name} client: ${
          useStaticKeys ? 'static access keys' : 'default AWS credential chain (IAM role or shared credentials)'
        }, region ${region ?? 'not set'}`
      );
    }
    return new S3Client({
      ...(useStaticKeys ? { credentials: { accessKeyId, secretAccessKey } } : {}),
      region
    });
  }

  protected async getS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      { name: 'file-sharing', accessKeyVar: 'AWS_ACCESS_KEY', secretKeyVar: 'AWS_SECRET_KEY' },
      secrets.AWS_ACCESS_KEY ?? process.env.AWS_ACCESS_KEY,
      secrets.AWS_SECRET_KEY ?? process.env.AWS_SECRET_KEY,
      process.env.AWS_REGION
    );
  }

  protected async getPublicS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      { name: 'public', accessKeyVar: 'AWS_PUBLIC_ACCESS_KEY', secretKeyVar: 'AWS_PUBLIC_SECRET_KEY' },
      secrets.AWS_PUBLIC_ACCESS_KEY ?? process.env.AWS_PUBLIC_ACCESS_KEY,
      secrets.AWS_PUBLIC_SECRET_KEY ?? process.env.AWS_PUBLIC_SECRET_KEY,
      process.env.AWS_PUBLIC_REGION
    );
  }

  protected async getStoreObjectS3Client(): Promise<S3Client> {
    const secrets = await fetchSecrets(CommonConstants.AWS_KEY);
    return this.createClient(
      {
        name: 'store-object',
        accessKeyVar: 'AWS_S3_STOREOBJECT_ACCESS_KEY',
        secretKeyVar: 'AWS_S3_STOREOBJECT_SECRET_KEY'
      },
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
