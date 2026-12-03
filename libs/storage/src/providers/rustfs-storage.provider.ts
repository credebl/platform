import { BaseS3StorageService } from './base-s3-storage.provider';
import { Injectable } from '@nestjs/common';
import { CommonConstants } from '@credebl/common/common.constant';
import { S3Client } from '@aws-sdk/client-s3';
import { fetchSecrets } from '@credebl/common/utils/secretLoader.util';

const DEFAULT_REGION = 'us-east-1';

// The secret is optional: when the secret fetch finds nothing in OpenBao (HTTP 404) the environment variables are used.
// Any other failure is not hidden, including a 404 from the AppRole login ("Authentication failed: Status 404").
async function fetchRustFsSecrets(): Promise<Record<string, string>> {
  try {
    return await fetchSecrets(CommonConstants.RUSTFS_KEY);
  } catch (error) {
    if (error instanceof Error && /^Fetch failed: Status 404\b/.test(error.message)) {
      return {};
    }
    throw error;
  }
}

@Injectable()
export class RustFsStorageService extends BaseS3StorageService {
  private readonly endpoint = process.env.RUSTFS_ENDPOINT || 'http://localhost:9000';

  // Credentials come from the OpenBao `credebl_rustfs_keys` secret when ENABLE_BAO is on,
  // and from the environment for any value the secret does not hold.
  private async createClient(region: string | undefined): Promise<S3Client> {
    const secrets = await fetchRustFsSecrets();
    return new S3Client({
      credentials: {
        accessKeyId: secrets.RUSTFS_ACCESS_KEY_ID ?? process.env.RUSTFS_ACCESS_KEY_ID,
        secretAccessKey: secrets.RUSTFS_SECRET_ACCESS_KEY ?? process.env.RUSTFS_SECRET_ACCESS_KEY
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
