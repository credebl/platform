export type StorageType = 'aws' | 'rustfs' | 'local';

type Env = Record<string, string | undefined>;

const isSet = (value: string | undefined): boolean => 'string' === typeof value && '' !== value.trim();

/**
 * Decides which storage backend to use.
 *
 * - FILE_STORAGE_TYPE=rustfs | aws (or s3) | local is always honoured.
 * - When it is unset, RustFS is the default. S3 is used as the fallback only when
 *   RustFS is not configured (no endpoint and credentials) and S3 credentials are present.
 */
export function resolveStorageType(env: Env = process.env): StorageType {
  const configured = (env.FILE_STORAGE_TYPE ?? '').trim().toLowerCase();

  switch (configured) {
    case 'local':
      return 'local';
    case 'rustfs':
      return 'rustfs';
    case 'aws':
    case 's3':
      return 'aws';
    default:
      break;
  }

  const rustfsConfigured =
    isSet(env.RUSTFS_ENDPOINT) && isSet(env.RUSTFS_ACCESS_KEY_ID) && isSet(env.RUSTFS_SECRET_ACCESS_KEY);
  if (rustfsConfigured) {
    return 'rustfs';
  }

  const s3Configured =
    isSet(env.AWS_ACCESS_KEY) || isSet(env.AWS_PUBLIC_ACCESS_KEY) || isSet(env.AWS_S3_STOREOBJECT_ACCESS_KEY);
  return s3Configured ? 'aws' : 'rustfs';
}
