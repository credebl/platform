# File storage: configuration guide for DevOps

The platform stores three kinds of files. This guide explains which storage backend serves them, how it is chosen, and what to configure and check when you deploy.

| What | Used by | Bucket variable | Notes |
|---|---|---|---|
| Bulk-issuance CSV uploads | api-gateway (upload), issuance (read) | `FILE_SHARING_BUCKET` | Private. Read back by the platform, never by users. |
| Organisation logos | organization | `ORG_LOGO_BUCKET_NAME` | **Public.** The returned URL is stored and shown in the UI. |
| Shortened-URL objects (connection invitations) | utility | `STOREOBJECT_BUCKET` | **Public.** The returned URL is handed to wallets and QR codes. |

## Choosing a backend

Set `FILE_STORAGE_TYPE` to pick one explicitly:

| Value | Backend |
|---|---|
| `rustfs` | RustFS, or any S3-compatible server (MinIO, Ceph, and so on) |
| `aws` (or `s3`) | AWS S3 |
| `local` | The container filesystem under `uploadedFiles/` (development only) |

When `FILE_STORAGE_TYPE` is **unset or empty**, the platform decides:

1. **RustFS is the default.** It is used if `RUSTFS_ENDPOINT`, `RUSTFS_ACCESS_KEY_ID` and `RUSTFS_SECRET_ACCESS_KEY` are all set.
2. **S3 is the fallback.** If RustFS is not fully configured but at least one of `AWS_ACCESS_KEY`, `AWS_PUBLIC_ACCESS_KEY` or `AWS_S3_STOREOBJECT_ACCESS_KEY` is set, S3 is used.
3. If neither is configured, RustFS is used with its default endpoint (`http://localhost:9000`), so uploads fail until you configure something.

The choice is made once at service start. The platform does not fail over between backends at runtime, so a file is never split across two backends.

> **If your S3 credentials come from OpenBao** (`ENABLE_BAO=true`), they are not visible to the selection logic, because it reads environment variables only. Set `FILE_STORAGE_TYPE=aws` explicitly in that case, or the platform will pick RustFS.

Check which backend a running service chose by looking at where files land, or by running the smoke test below. There is no startup log line for it.

## Environment variables

### RustFS / S3-compatible

| Variable | Required | Notes |
|---|---|---|
| `RUSTFS_ENDPOINT` | yes | See "Endpoint must be reachable by users" below. |
| `RUSTFS_ACCESS_KEY_ID` | yes | |
| `RUSTFS_SECRET_ACCESS_KEY` | yes | |
| `RUSTFS_REGION` | no | Falls back to `us-east-1`. Any value works for most S3-compatible servers. |
| `FILE_SHARING_BUCKET`, `ORG_LOGO_BUCKET_NAME`, `STOREOBJECT_BUCKET` | yes | The buckets must already exist. The platform does not create them. |

RustFS credentials are read from environment variables only. They are not read from OpenBao.

### AWS S3

| Variable | Used for |
|---|---|
| `AWS_ACCESS_KEY`, `AWS_SECRET_KEY`, `AWS_REGION` | `FILE_SHARING_BUCKET` (CSV uploads) |
| `AWS_PUBLIC_ACCESS_KEY`, `AWS_PUBLIC_SECRET_KEY`, `AWS_PUBLIC_REGION` | `ORG_LOGO_BUCKET_NAME` (logos). Needs `s3:PutObject`. |
| `AWS_S3_STOREOBJECT_ACCESS_KEY`, `AWS_S3_STOREOBJECT_SECRET_KEY`, `AWS_S3_STOREOBJECT_REGION` | `STOREOBJECT_BUCKET` (shortened URLs). Needs `s3:PutObject`. |
| `SHORTENED_URL_DOMAIN` | Base of the shortened URLs on S3, for example `https://s3.<region>.amazonaws.com/<bucket>` or your CDN domain. |

If a key pair is not set (or only half of it is), the platform passes no static credentials and the AWS SDK's default provider chain is used instead: an IAM role (instance profile, ECS task role, IRSA), a shared credentials file, and so on. This lets you run on AWS without long-lived keys.

With `ENABLE_BAO=true` the S3 keys can come from the `credebl_aws_keys` secret in OpenBao instead. Environment variables are still used for any key the secret does not contain.

## Endpoint must be reachable by users

With RustFS, the URLs the platform returns are built from `RUSTFS_ENDPOINT`:

- logos: `<RUSTFS_ENDPOINT>/<ORG_LOGO_BUCKET_NAME>/<key>`
- shortened URLs: `<RUSTFS_ENDPOINT>/<STOREOBJECT_BUCKET>/<key>`

Those URLs are stored and shown to browsers and wallets. If `RUSTFS_ENDPOINT` is an internal name such as `http://rustfs:9000`, the platform can upload, but users cannot open the logo or invitation URL. Use an address that is reachable by both the platform and its users (for example `https://files.example.com`), and make the logo and shortened-URL buckets readable anonymously. The CSV bucket should stay private.

## Deploying RustFS or another S3-compatible server

1. Run the server and note its endpoint and credentials.
2. Create the three buckets. With the AWS CLI, which works against any S3-compatible server:

   ```bash
   export AWS_ACCESS_KEY_ID=<access key> AWS_SECRET_ACCESS_KEY=<secret key> AWS_DEFAULT_REGION=us-east-1
   for b in <share-bucket> <logo-bucket> <storeobject-bucket>; do
     aws s3 mb "s3://$b" --endpoint-url <RUSTFS_ENDPOINT>
   done
   ```

3. Allow anonymous read on the logo and shortened-URL buckets, using your server's bucket policy feature.
4. Set the variables from the table above and `FILE_STORAGE_TYPE=rustfs`.
5. Restart api-gateway, issuance, organization, user and utility. These are the services that load the storage module.

## Smoke test after a deploy

Run these against the same endpoint and credentials the platform uses:

```bash
# private bucket round trip
echo 'a,b' > /tmp/probe.csv
aws s3 cp /tmp/probe.csv "s3://<share-bucket>/probe.csv" --endpoint-url <RUSTFS_ENDPOINT>
aws s3 rm "s3://<share-bucket>/probe.csv" --endpoint-url <RUSTFS_ENDPOINT>

# public buckets: an uploaded object must be readable without credentials
aws s3 cp /tmp/probe.csv "s3://<logo-bucket>/probe.csv" --endpoint-url <RUSTFS_ENDPOINT>
curl -fsS <RUSTFS_ENDPOINT>/<logo-bucket>/probe.csv
aws s3 rm "s3://<logo-bucket>/probe.csv" --endpoint-url <RUSTFS_ENDPOINT>
```

Then check the real flows from the platform: update an organisation logo, create a connection invitation, and run a bulk issuance with a small CSV.

## Upgrading from the previous release

- The platform now uses AWS SDK v3. No configuration changes are needed if you already set `FILE_STORAGE_TYPE` explicitly.
- If you left `FILE_STORAGE_TYPE` unset on S3, the platform keeps using S3 only when an `AWS_*` access key is in the environment. If your keys are in OpenBao, set `FILE_STORAGE_TYPE=aws`, or it will switch to RustFS.
- Changing backend does not move existing objects. Old logo and shortened-URL links keep pointing at the old backend. To copy data across, sync the buckets before switching:

  ```bash
  aws s3 sync s3://<old-bucket> s3://<new-bucket> --endpoint-url <RUSTFS_ENDPOINT>
  ```

  Stored URLs are not rewritten, so keep the old backend reachable until they are no longer needed.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `NoSuchBucket` | The bucket does not exist on that backend. Create it. |
| `SignatureDoesNotMatch` or `InvalidAccessKeyId` | Wrong keys for the selected backend, or the wrong backend was selected. |
| `connect ECONNREFUSED ...:9000` | RustFS is the default and `RUSTFS_ENDPOINT` is unset. Set it, or set `FILE_STORAGE_TYPE=aws`. |
| Region errors on S3 | `AWS_REGION`, `AWS_PUBLIC_REGION` or `AWS_S3_STOREOBJECT_REGION` is unset. S3 requires them. |
| Logo or invitation URLs for files with special characters in the name return 404 | Fixed: the platform now percent-encodes the key in the URL it returns. URLs stored by older versions for such names stay broken. |
| Uploads work but logos and invitation links 404 or time out | The endpoint is internal, or the public buckets are not anonymously readable. |
| Bulk issuance fails to parse the CSV | The object could not be read. Check `FILE_SHARING_BUCKET` and that the file key exists. |
| Checksum or `aws-chunked` errors from an older S3-compatible server | The platform already sends no optional checksums to RustFS. If a different proxy in front still rejects requests, check its version and settings. |
