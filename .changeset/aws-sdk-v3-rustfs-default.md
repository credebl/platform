---
'api-gateway': minor
---

Migrate file storage from AWS SDK v2 to v3 (`@aws-sdk/client-s3`). RustFS is now the default storage backend and S3 is the fallback: when `FILE_STORAGE_TYPE` is unset, RustFS is used unless it is not configured but `AWS_*` credentials are set. Set `FILE_STORAGE_TYPE=aws` explicitly if your S3 credentials come from the secrets provider rather than environment variables.
