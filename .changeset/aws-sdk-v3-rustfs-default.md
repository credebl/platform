---
'api-gateway': minor
---

Migrate file storage from AWS SDK v2 to v3 (`@aws-sdk/client-s3`). RustFS is now the default storage backend and S3 is the fallback: when `FILE_STORAGE_TYPE` is unset, RustFS is used unless it is not configured but `AWS_*` credentials are set. Set `FILE_STORAGE_TYPE=aws` explicitly if your S3 credentials come from the secrets provider rather than environment variables.

AWS S3 now works without access keys: when a key pair is not set, no static credentials are passed and the AWS SDK's default credential chain is used (EC2 instance role, ECS task role, EKS IRSA, or a shared credentials file). To move off access keys, set `FILE_STORAGE_TYPE=aws` (otherwise the platform sees no keys and selects RustFS), keep the `AWS_*_REGION` variables, and give the role `s3:PutObject` on the three buckets and `s3:GetObject` on the file-sharing bucket.

Services now log the selected storage backend at startup and, on first use of each S3 client, whether it uses static keys or the default credential chain. A warning is logged when only one key of a pair is set, because that pair is ignored.

RustFS credentials can now come from OpenBao: with `ENABLE_BAO=true`, `RUSTFS_ACCESS_KEY_ID` and `RUSTFS_SECRET_ACCESS_KEY` are read from the `credebl_rustfs_keys` secret (environment variables remain the fallback), and `openbao-init.sh` stores them. Set `FILE_STORAGE_TYPE=rustfs` explicitly when the keys live in OpenBao.
