import { resolveStorageType } from './storage-type.util';

describe('resolveStorageType', () => {
  const rustfs = {
    RUSTFS_ENDPOINT: 'http://rustfs:9000',
    RUSTFS_ACCESS_KEY_ID: 'id',
    RUSTFS_SECRET_ACCESS_KEY: 'secret'
  };

  it('honours an explicit value', () => {
    expect(resolveStorageType({ FILE_STORAGE_TYPE: 'local' })).toBe('local');
    expect(resolveStorageType({ FILE_STORAGE_TYPE: 'rustfs' })).toBe('rustfs');
    expect(resolveStorageType({ FILE_STORAGE_TYPE: 'aws' })).toBe('aws');
    expect(resolveStorageType({ FILE_STORAGE_TYPE: 'S3' })).toBe('aws');
  });

  it('keeps an explicit aws setting even when RustFS is configured', () => {
    expect(resolveStorageType({ FILE_STORAGE_TYPE: 'aws', ...rustfs })).toBe('aws');
  });

  it('defaults to RustFS when nothing is configured', () => {
    expect(resolveStorageType({})).toBe('rustfs');
    expect(resolveStorageType({ FILE_STORAGE_TYPE: '' })).toBe('rustfs');
  });

  it('uses RustFS when it is configured, even if S3 credentials exist', () => {
    expect(resolveStorageType({ ...rustfs, AWS_ACCESS_KEY: 'key' })).toBe('rustfs');
  });

  it('falls back to S3 when RustFS is not configured but S3 credentials are', () => {
    expect(resolveStorageType({ AWS_ACCESS_KEY: 'key' })).toBe('aws');
    expect(resolveStorageType({ AWS_PUBLIC_ACCESS_KEY: 'key' })).toBe('aws');
    expect(resolveStorageType({ RUSTFS_ENDPOINT: 'http://rustfs:9000', AWS_ACCESS_KEY: 'key' })).toBe('aws');
  });
});
