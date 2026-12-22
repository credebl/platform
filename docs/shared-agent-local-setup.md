# Running the shared agent flow locally

This walks through a local setup that can create an organization, a shared agent wallet and a DID.

## 1. Object storage

Wallet and credential artifacts are stored as objects, so storage must be configured.
With the default `FILE_STORAGE_TYPE=aws`, the utility service reads credentials from OpenBao
(`secret/data/credebl_aws_keys`) and fails if they are missing. For local use pick one of:

- `FILE_STORAGE_TYPE=local`
- `FILE_STORAGE_TYPE=rustfs`, with a running RustFS and these variables:

```env
FILE_STORAGE_TYPE=rustfs
RUSTFS_ENDPOINT=http://rustfs:9000
RUSTFS_ACCESS_KEY_ID=<access key>
RUSTFS_SECRET_ACCESS_KEY=<secret key>
STOREOBJECT_BUCKET=<bucket>
FILE_SHARING_BUCKET=<bucket>
```

Create both buckets before starting. The variable names must match exactly: `RUSTFS_ACCESS_KEY`
and `RUSTFS_SECRET` are silently ignored. `.env.demo` has the correct names.

## 2. Mail

Sign-up verification sends an email. Without an SMTP server, `POST /v1/auth/verification-mail`
fails with `Unable to send email to the user`. A mail catcher such as Mailpit works:
point the SMTP host variables at it and read the verification link in its web UI.
A service keeps the address it resolved earlier, so restart `user-service` after the mail
container is recreated.

## 3. Flow

1. Sign up, verify the email and sign in.
2. Create an organization.
3. `POST /v1/orgs/{orgId}/agents/wallet` creates the shared agent wallet.
4. `POST /v1/orgs/{orgId}/agents/did` creates the DID. A `seed` is required, including for `did:key`.
5. `POST /v1/orgs/{orgId}/connections` creates a connection invitation when you need one.
   Creating the wallet does not create an invitation.

`DELETE /v1/orgs/{orgId}/agents/wallet` removes the wallet. It is refused while the organization
still has connections, credentials or presentations.
