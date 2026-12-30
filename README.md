# CREDEBL SSI Platform

This repository hosts the backend of CREDEBL, a [Linux Foundation Decentralized Trust](https://www.lfdecentralizedtrust.org) project, originally contributed and maintained by AYANWORKS.

## Prerequisites

### • Install Docker and Docker Compose

See: https://docs.docker.com/engine/install/

### • Install Node.js

Version: >= 18.17.0  
See: https://nodejs.dev/en/learn/how-to-install-nodejs/

### • Install NestJS CLI

```bash
npm i @nestjs/cli@latest
```

## Setup Instructions

### • Setup and Run PostgreSQL

Start the PostgreSQL service using Docker:

```bash
docker run --name credebl-postgres \
  -p 5432:5432 \
  -e POSTGRES_USER=credebl \
  -e POSTGRES_PASSWORD=changeme \
  -e POSTGRES_DB=credebl \
  -v credebl_pgdata:/var/lib/postgresql/data \
  -d postgres:18.7-alpine
```

### • Run Prisma to Generate Database Schema

```bash
cd ./libs/prisma-service/prisma
npx prisma generate
npx prisma db push
```

### • Seed Initial Data

```bash
cd ./libs/prisma-service
npx prisma db seed
```

## Install NATS Message Broker

### • Pull NATS Docker Image

NATS is used for inter-service communication. The only prerequisite here is to install Docker.

```bash
docker pull nats:latest
```

### • Run NATS using Docker Compose

The `docker-compose.yml` file is available in the root folder.

```bash
docker-compose up
```

## File Storage

Files (bulk-issuance CSVs, organisation logos, shortened-URL objects) are stored in RustFS or another S3-compatible server by default, with AWS S3 as the fallback. See [docs/file-storage.md](docs/file-storage.md) for backend selection, environment variables, a deployment checklist and troubleshooting.

## OpenBao Secret Storage (Optional)

The platform can source the credentials used by email and file-storage integrations from an [OpenBao](https://openbao.org) server instead of plain environment variables. This is opt-in and disabled by default.

### • Run OpenBao using Docker Compose

```bash
docker compose -f docker-compose.openbao.yml up -d
```

This starts an OpenBao server on `http://127.0.0.1:8200` with single-node raft storage persisted on a named volume. Server settings live in `config.hcl`.

> **Upgrading an existing OpenBao volume?** OpenBao 2.7 removed the `file` storage backend that earlier versions of this config used, so 2.7 refuses to start on that data (`unknown storage type file`). Migrate it once with the 2.6 image, then start 2.7 on the result. Back up the volume first.
>
> ```bash
> cat > /tmp/migrate.hcl <<'EOF'
> storage_source "file" { path = "/src" }
> storage_destination "raft" {
>   path    = "/dst"
>   node_id = "openbao-1"
> }
> cluster_addr = "http://127.0.0.1:8201"
> EOF
> docker compose -f docker-compose.openbao.yml down
> docker volume create platform_openbao_raft
> docker run --rm --user root --entrypoint sh \
>   -v platform_openbao_data:/src -v platform_openbao_raft:/dst -v /tmp/migrate.hcl:/m.hcl:ro \
>   openbao/openbao:2.6.6 -c 'bao operator migrate -config=/m.hcl && chown -R openbao:openbao /dst'
> ```
>
> Then point the `openbao_data` volume in `docker-compose.openbao.yml` at `platform_openbao_raft` (`name:`), start the stack and unseal with your existing unseal key. Secrets, policies and AppRole credentials carry over.
>
> Running OpenBao on AWS ECS? See [docs/openbao-ecs.md](docs/openbao-ecs.md).

### • Provision the server

OpenBao starts sealed and uninitialized. Run the one-shot provisioning script (idempotent — safe to re-run):

```bash
./openbao-init.sh
```

The script initializes and unseals the server, enables the KV v2 secrets engine at `secret/`, enables the AppRole auth method, creates a `credebl` role scoped to the `credebl_*` secret paths, stores the secret values found in the environment (e.g. `RESEND_API_KEY`, `SMTP_HOST`, `AWS_ACCESS_KEY`, `RUSTFS_ACCESS_KEY_ID`), and prints the values to copy into your env file:

```bash
BAO_URL=http://127.0.0.1:8200
BAO_SECRET_PATH=secret/data/credebl_resend_api_key
BAO_ROLE_ID=<generated>
BAO_SECRET_ID=<generated>
```

Keep the printed `BAO_UNSEAL_KEY` and `BAO_ROOT_TOKEN` safe — they are shown only once. On later runs, pass `BAO_ROOT_TOKEN` (and `BAO_SECRET_ID` to re-print it).

### • Configure the platform

Add the following to your `.env` (values are already present as placeholders in `.env.demo`):

```bash
ENABLE_BAO=true
SECRETS_PROVIDER=openbao
BAO_URL=http://127.0.0.1:8200
BAO_SECRET_PATH=secret/data/credebl_resend_api_key
BAO_ROLE_ID=<from openbao-init.sh>
BAO_SECRET_ID=<from openbao-init.sh>
```

At startup every microservice authenticates to OpenBao via AppRole, fetches the secrets at `BAO_SECRET_PATH`, and injects them into `process.env` before the NATS listener starts. Email and S3 integrations re-fetch their own credential paths on demand (e.g. `secret/data/credebl_smtp_config`, `secret/data/credebl_aws_keys`, `secret/data/credebl_rustfs_keys`) with a 10-minute TTL cache.

Set `ENABLE_BAO=false` (or omit it) to fall back to local environment variables.

## Run CREDEBL Microservices

### • Install Dependencies

```bash
npm install
```

### • Configure Environment Variables

Configure environment variables in `.env` before you start the API Gateway.

#### API gateway JWT verification

The API gateway (`apps/api-gateway/src/authz/keycloak-jwt.config.ts`, `jwt.strategy.ts`, `mobile-jwt.strategy.ts`) validates every bearer token against configuration only — never against an unverified token claim. Startup is fail-closed: if no trusted issuer can be derived, the gateway will not boot.

| Check         | Where enforced                                                 | What must be true                                                                                                                |
| ------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Signature     | `secretOrKeyProvider` (JWKS, `cache: true`, 5 requests/minute) | Signed with the active RSA key from `${trustedIssuer}/protocol/openid-connect/certs` (or `KEYCLOAK_JWKS_URI`); `alg: RS256` only |
| Issuer        | `issuer` + `createJwtSecretProvider`                           | `iss` exactly matches a configured trusted issuer (or `${issuer}/`); unverified `iss` is only a lookup key into that allowlist   |
| Audience      | `JwtStrategy.validate` (mobile: `passport-jwt` `audience`)     | `aud` is **present** and intersects the allowed list; only organisation client tokens (see below) may omit it                    |
| User session  | `JwtStrategy.validate`                                         | User tokens need `sid` plus a matching session in the user-service DB (created by `POST /auth/signin`); client tokens are exempt |
| Service token | `JwtStrategy.isServiceToken`                                   | `gty: client_credentials`, or a non-UUID `client_id` claim, identifies a service token                                           |
| Mobile client | `MobileJwtStrategy.validate`                                   | `azp` equals `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (default `adeyaClient`); no `sid`/session check                               |

**Organisation client tokens** (`client_credentials` tokens from `POST /orgs/{clientId}/token`, where the client ID is the organisation UUID) have neither `aud` nor `sid` in a standard Keycloak realm, and need no configuration. The gateway recognises them only when `client_id` is a UUID, `azp` equals it, `preferred_username` is `service-account-<client_id>` and there is no `sid`. Their signature and issuer are checked like any other token, an `aud` that is present must still be allowed, and the organisation must exist. Keep the `profile` default client scope on organisation clients, as it supplies `preferred_username`.

##### Step-by-step configuration for Keycloak and the gateway

Follow these steps in order for any new or existing CREDEBL realm. Examples use realm `credebl-platform` and a gateway `.env`; substitute your own realm, hostnames, and client IDs.

**Step 1 — Align the issuer (`iss`) and signing key**

1. In Keycloak, pin the frontend hostname that should appear in token `iss`: set `KC_HOSTNAME` (e.g. `https://auth.example.com`) on the Keycloak server, or **Realm settings → General → Frontend URL** for the realm. Keycloak then issues `iss` as `<hostname>/realms/<realm>`. With `KC_HOSTNAME_STRICT=false`, `iss` follows the request's `Host` header, so tokens obtained via different hostnames (for example an internal Docker hostname vs. a public URL) carry different issuers.
2. In **Realm settings → Keys**, confirm the active key uses algorithm `RS256` (Keycloak's default RSA key). The gateway rejects `HS256`, `ES256`, and any other algorithm.
3. Obtain a token from Keycloak and decode its payload to see the exact `iss` value:

   ```bash
   export TOKEN='<access-token>'
   python3 -c 'import base64, json, os; p = os.environ["TOKEN"].split(".")[1]; print(json.dumps(json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4))), indent=2))'
   ```

4. In the gateway `.env`, set the trusted issuer to that exact `iss` URL:
   - Standard deployment: `KEYCLOAK_DOMAIN=https://auth.example.com/` and `KEYCLOAK_REALM=credebl-platform` yield `https://auth.example.com/realms/credebl-platform` automatically (trailing slash on `KEYCLOAK_DOMAIN` is handled).
   - If tokens can carry more than one issuer (for example a public `https://auth.example.com/realms/credebl-platform` and an internal `http://keycloak:8080/realms/credebl-platform`), set `JWT_TRUSTED_ISSUERS` to the comma-separated list. It takes precedence over `KEYCLOAK_ISSUER` and `KEYCLOAK_DOMAIN` + `KEYCLOAK_REALM`.
   - Issuers must be absolute `http(s)` URLs without credentials, query strings, or fragments. Do **not** put an attacker-controlled hostname in this list.
5. Check that the gateway can reach JWKS at `${issuer}/protocol/openid-connect/certs` (through firewalls/proxies; for `https`, trust the TLS CA). In split-host deployments where the issuer hostname is not reachable from the gateway, set `KEYCLOAK_JWKS_URI` to the reachable JWKS endpoint of the **same realm** (e.g. `http://keycloak:8080/realms/credebl-platform/protocol/openid-connect/certs`). Never point it at another realm or an untrusted key source. Avoid strict proxy rate limiting on that path (JWKS fetching is limited to 5 requests/minute per gateway instance).

**Step 2 — Make access tokens include an allowed `aud` claim (required)**

Apart from organisation client tokens (above), a token with no `aud` fails with `401`. Environment variables can change the _allowed_ list, but cannot turn audience verification off, so Keycloak must emit `aud`.

1. In **Client scopes → `roles` → Mappers**, open the built-in **`Audience resolve`** mapper (`oidc-audience-resolve-mapper`) and make sure **Add to access token** is enabled. This is the mapper that adds `account` (and role-client audiences such as `realm-management`) in the standard CREDEBL realm.
2. For every client whose tokens reach the gateway — web/login client, `ADMIN_KEYCLOAK_ID`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID`, `KEYCLOAK_MANAGEMENT_CLIENT_ID`, and other service-account clients — open **Clients → `<client>` → Client scopes** and confirm `roles` is in **Default client scopes** (so `Audience resolve` runs for both user and service-account tokens).
3. For a deterministic audience that does not depend on role mappings, add an **Audience** protocol mapper to the client's dedicated scope (or to a shared client scope assigned as **Default**):
   - **Clients → `<client>` → Client scopes → `<client>-dedicated` → Add mapper → Audience**
   - Set **Included Custom Audience** to `account`, or **Included Client Audience** to the client ID your gateway expects (`credeblClient`, `adeyaClient`, `adminClient`), and enable **Add to access token**.
   - Equivalent `kcadm.sh` example (adds `account` to `credeblClient` access tokens):
     ```bash
     CLIENT_UUID=$(kcadm.sh get clients -r credebl-platform -q clientId=credeblClient --fields id --format csv --noquotes)
     kcadm.sh create clients/$CLIENT_UUID/protocol-mappers/models -r credebl-platform -f - <<'EOF'
     {
       "name": "platform-audience",
       "protocol": "openid-connect",
       "protocolMapper": "oidc-audience-mapper",
       "consentRequired": false,
       "config": {
         "included.custom.audience": "account",
         "access.token.claim": "true",
         "id.token.claim": "false",
         "introspection.token.claim": "true"
       }
     }
     EOF
     ```
4. Check the resulting `aud` against the gateway defaults:
   - **Web/API strategy (`jwt`)**: `account`, `KEYCLOAK_MANAGEMENT_CLIENT_ID`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID`, `ADMIN_KEYCLOAK_ID`.
   - **Mobile strategy (`mobile-jwt`)**: `account`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (fallback `adeyaClient`), plus anything in `JWT_AUDIENCE`.
   - If your realm already emits a different fixed `aud` (for example `credebl-api`), set `JWT_AUDIENCE` and `JWT_MOBILE_AUDIENCE` to that exact value (comma-separated if multiple). Setting either override _replaces_ the default list, so include every value your tokens carry.

**Step 3 — Keep the other claims the gateway relies on**

Do not remove or rename these claims in custom protocol mappers:

- `sub`, `exp`, `iss`, `aud` — verified on every request.
- `sid` — user tokens must carry it and the session must exist in the user-service DB; the gateway checks it over NATS (`check-session-details`). Issue user tokens through `POST /auth/signin` so the session is recorded; a token obtained directly from Keycloak has a `sid` but no platform session and will get `401`.
- `client_id` (or `gty: client_credentials`) — used to recognise service tokens, which are exempt from `sid`, and by `ClientAccessGuard` / `UserAccessGuard`. In the standard realm the built-in **`Client ID`** mapper (`oidc-usersessionmodel-note-mapper`, claim `client_id`) provides this on service-account tokens; keep it enabled on service-account clients. A UUID `client_id` is treated as an organisation client, not a service token.
- `azp` — required on mobile tokens, must equal `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (default `adeyaClient`); otherwise `mobile-jwt` returns `401 Authorization header contains an invalid token`.
- `email`, `resource_access`, `ecosystem_access` — used for user lookup and role guards (`OrgRolesGuard`, `EcosystemRolesGuard`). Preserve the `ecosystem_access` mapper on the `profile` scope and client, and the `roles` scope mappers that produce `resource_access`.

**Step 4 — Review gateway environment overrides**

Only set these if your deployment differs from the defaults in Steps 1–2 (see `.env.demo`):

```dotenv
# Trusted issuer(s): comma-separated exact `iss` URLs from Step 1.
JWT_TRUSTED_ISSUERS=https://auth.example.com/realms/credebl-platform,http://keycloak:8080/realms/credebl-platform
# Only when the gateway cannot fetch JWKS from the issuer URL above.
KEYCLOAK_JWKS_URI=http://keycloak:8080/realms/credebl-platform/protocol/openid-connect/certs
# Only when Keycloak emits custom audiences not in the defaults (replaces defaults).
JWT_AUDIENCE=credebl-api,account
JWT_MOBILE_AUDIENCE=credebl-api,account
```

`KEYCLOAK_ISSUER` is still accepted as a legacy single-issuer fallback when `JWT_TRUSTED_ISSUERS` is unset; `JWT_TRUSTED_ISSUERS` takes precedence.

**Step 5 — Verify after rollout**

1. Fetch a service-account token (`client_credentials`) for `KEYCLOAK_MANAGEMENT_CLIENT_ID` and decode it: confirm `alg: RS256`, `iss` in `JWT_TRUSTED_ISSUERS` (or derived issuer), an allowed `aud`, and `client_id` (non-UUID). Call a protected route:

   ```bash
   curl -i -H "Authorization: Bearer $SERVICE_TOKEN" http://<gateway-host>:<port>/platform/ledgers
   # Expect HTTP 200
   ```

2. Sign in a user via the gateway (`POST /auth/signin`), decode the returned access token: confirm `iss`, an allowed `aud`, and `sid`. Call a user route:

   ```bash
   curl -i -H "Authorization: Bearer $USER_TOKEN" http://<gateway-host>:<port>/users/profile
   # Expect HTTP 200
   ```

3. For mobile (`mobile-jwt`), confirm `azp` equals `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (default `adeyaClient`) and `aud` is allowed by `JWT_MOBILE_AUDIENCE` defaults/override.

If a request returns `401`, check the decoded token against this table:

| Symptom                                                    | Fix                                                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `JWT issuer is not trusted` / `jwt issuer invalid`         | Add the token's exact `iss` to `JWT_TRUSTED_ISSUERS` (or align `KC_HOSTNAME` / `KEYCLOAK_DOMAIN`)                                 |
| `jwt audience invalid` (mobile) or `401` with wrong `aud`  | Enable the Step 2 audience mapper (and `roles` default scope), or add the token's `aud` to `JWT_AUDIENCE` / `JWT_MOBILE_AUDIENCE` |
| `JWT signing key not found` / JWKS fetch error             | Verify `KEYCLOAK_JWKS_URI` (same realm), network/proxy access, and the realm's active RSA signing key                             |
| `401` on a user token with valid signature                 | Missing `sid` or no session in the user DB (issue via `/auth/signin`; check NATS, user service, and DB)                           |
| `Authorization header contains an invalid token` on mobile | `azp` does not match `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (default `adeyaClient`)                                                |

### • Running the API Gateway

You can optionally use the `--watch` flag during development/testing.

```bash
nest start [--watch]
```

### • Starting Individual Microservices

For example, to start the `organization service` microservice, run the following command in a separate terminal window:

```bash
nest start organization [--watch]
```

Start all the microservices one after another in separate terminal windows:

```bash
nest start user [--watch]
nest start ledger [--watch]
nest start connection [--watch]
nest start issuance [--watch]
nest start verification [--watch]
nest start agent-provisioning [--watch]
nest start agent-service [--watch]
```

### Agent provisioning

Deploy `agent-service` and `agent-provisioning` together: ledger JSON is now passed directly as a process argument. Local and Docker scripts need `SCHEMA_FILE_SERVER_URL` and `AGENT_API_KEY`; AWS settings are required only for the corresponding ECS/Fargate scripts.

### • Health endpoints (Optional)

Every NATS microservice can expose `GET /health/live` and `GET /health/ready` on a separate HTTP port, for container health checks and uptime monitors. Set `HEALTH_PORT` for the service to enable it (off by default). Readiness returns `503` when NATS, the database or (issuance, notification) Redis is unreachable. See [docs/microservice-health-endpoints.md](docs/microservice-health-endpoints.md).

### • Database connections

Each service keeps its own Postgres connection pool, sized from the CPUs it sees unless `connection_limit` is set in `POOL_DATABASE_URL`. Without a limit, one deployment can exceed Postgres's `max_connections`. See [docs/database-connections.md](docs/database-connections.md) for the recommended value and the sizing rule.

## Testing

Tests are written with [Jest](https://jestjs.io) and run via pnpm (the repo's package manager):

```bash
pnpm install
pnpm jest                 # run the full suite
pnpm jest <path/to/spec>  # run a single spec file or folder
```

Two kinds of suites exist:

- **Unit specs** (`*.spec.ts`) mock external libraries and run quickly.
- **Integration specs** (`*.integration.spec.ts`) exercise the real wire protocol of the runtime dependencies against in-process loopback servers — no external services or credentials are needed. They cover:
  - SMTP delivery with **nodemailer** (plain SMTP, implicit TLS on port 465, STARTTLS on port 587) using self-signed fixtures in `libs/common/src/__fixtures__/smtp/`;
  - real outbound HTTP through **@nestjs/axios** (`HttpService`), including the `HTTP_PROXY` path;
  - **@opentelemetry/sdk-node** boot and OTLP span export;
  - **multipart file upload** through form-data/multer.

These suites are the recommended way to verify Dependabot or security-relevant dependency bumps before merging — the unit specs mock the affected libraries away. Before running tests, generate the Prisma client as described in [Setup Instructions](#setup-instructions).

## Access Microservice Endpoints

To access microservice endpoints using the API Gateway, navigate to:

```
http://localhost:5000/api
```

## Security

Report vulnerabilities privately. See the [security policy](SECURITY.md).

## High availability

To run the platform in more than one copy, and to plan backups, see [high availability](docs/high-availability.md).

## Credit

CREDEBL, a Linux Foundation Decentralized Trust project, originally contributed and maintained by AYANWORKS.
For the core SSI capabilities, it leverages the great work from multiple open-source projects such as Hyperledger Aries, Bifold, Asker, Indy, etc.

## Contributing

Pull requests are welcome! Please read our [contributions guide](https://github.com/credebl/platform/blob/main/CONTRIBUTING.md) and submit your PRs. We enforce [developer certificate of origin](https://developercertificate.org/) (DCO) commit signing — [guidance](https://github.com/apps/dco) on this is available. We also welcome issues submitted about problems you encounter in using CREDEBL.

## License

[Apache License Version 2.0](https://github.com/credebl/platform/blob/main/LICENSE)
