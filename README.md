# CREDEBL SSI Platform

This repository hosts the codebase for CREDEBL SSI Platform backend.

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
  -d postgres:16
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

The script initializes and unseals the server, enables the KV v2 secrets engine at `secret/`, enables the AppRole auth method, creates a `credebl` role scoped to the `credebl_*` secret paths, stores the secret values found in the environment (e.g. `RESEND_API_KEY`, `SMTP_HOST`, `AWS_ACCESS_KEY`), and prints the values to copy into your env file:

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

At startup every microservice authenticates to OpenBao via AppRole, fetches the secrets at `BAO_SECRET_PATH`, and injects them into `process.env` before the NATS listener starts. Email and S3 integrations re-fetch their own credential paths on demand (e.g. `secret/data/credebl_smtp_config`, `secret/data/credebl_aws_keys`) with a 10-minute TTL cache.

Set `ENABLE_BAO=false` (or omit it) to fall back to local environment variables.

## Run CREDEBL Microservices

### • Install Dependencies

```bash
npm install
```

### • Configure Environment Variables

Configure environment variables in `.env` before you start the API Gateway.

#### API gateway JWT verification

The API gateway derives the trusted token issuer, JWKS endpoint, and allowed audiences only from configuration — never from unverified token claims. It enforces `iss`, `aud`, and `RS256` on every request. The web/API strategy additionally requires a valid platform session (`sid`) for user tokens (service-account tokens are exempt); the mobile strategy (`mobile-jwt`) verifies `azp` instead of `sid` and does not check a platform session.

**Environment defaults (no change needed for standard Keycloak deployments):**

- Trusted issuer: `${KEYCLOAK_DOMAIN}/realms/${KEYCLOAK_REALM}` (trailing slash on `KEYCLOAK_DOMAIN` is handled automatically).
- JWKS URI: `${issuer}/protocol/openid-connect/certs`.
- Allowed `aud` (web/API): `account`, `KEYCLOAK_MANAGEMENT_CLIENT_ID`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID`, `ADMIN_KEYCLOAK_ID`.
- Allowed `aud` (mobile strategy, `mobile-jwt`): `account`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (fallback `adeyaClient`), plus anything in `JWT_AUDIENCE`.
- Overrides: `JWT_TRUSTED_ISSUERS` (comma-separated trusted `iss` values), `KEYCLOAK_JWKS_URI`, `JWT_AUDIENCE`, `JWT_MOBILE_AUDIENCE`. Setting `JWT_AUDIENCE` also extends the mobile allowance unless `JWT_MOBILE_AUDIENCE` is set. `KEYCLOAK_ISSUER` is a legacy single-issuer fallback used only when `JWT_TRUSTED_ISSUERS` is unset (`JWT_TRUSTED_ISSUERS` takes precedence).

Startup is fail-closed: the gateway will not boot unless a trusted issuer can be derived from `JWT_TRUSTED_ISSUERS`, `KEYCLOAK_ISSUER`, or `KEYCLOAK_DOMAIN` + `KEYCLOAK_REALM`.

##### DevOps checklist for existing Keycloak deployments

1. **Make sure access tokens include an `aud` claim (most common breaking change).**
   The gateway rejects tokens with a missing or unrecognised `aud` (`401 jwt audience invalid`). Environment variables can change the _allowed_ list, but cannot disable audience verification — if your realm currently omits `aud`, Keycloak must be updated to emit it.
   - In Keycloak Admin Console, check **Client scopes → `roles` → Mappers** for the built-in `Audience resolve` mapper (`oidc-audience-resolve-mapper`, with **Add to access token** enabled) and ensure the `roles` scope is assigned as a **Default** client scope to every client whose tokens reach the gateway. In the standard CREDEBL realm this is what adds `account` (and other role-client audiences) to access tokens; realms with an `account` client scope may instead use its default `audience` mapper. For a deterministic audience value, for each client go to **Clients → `<client>` → Client scopes → `<client>-dedicated` → Add mapper → Audience**, set **Included Client Audience** (e.g. `credeblClient`, `adeyaClient`, `adminClient`) or **Included Custom Audience** (e.g. `account`), and enable **Add to access token**.
   - Apply this to all token sources: web/login client, admin client (`ADMIN_KEYCLOAK_ID`), mobile client (`KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID`), and service-account / `client_credentials` clients such as `KEYCLOAK_MANAGEMENT_CLIENT_ID`.
   - If your realm already issues a different fixed `aud` value (for example `credebl-api`), set `JWT_AUDIENCE` and `JWT_MOBILE_AUDIENCE` to that value (comma-separated if multiple). Setting either override _replaces_ the default audience list, so include every value your tokens carry.
   - Example `kcadm.sh` mapper for a client:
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

2. **Align the token issuer (`iss`) with the gateway's trusted issuers.**
   Keycloak sets `iss` from the hostname used when obtaining the token (`KC_HOSTNAME` / `hostname` setting). If clients reach Keycloak on a different host than the gateway's `KEYCLOAK_DOMAIN` (for example public `https://auth.example.com` vs internal `http://keycloak:8080`), either set `JWT_TRUSTED_ISSUERS` to the exact `iss` URL(s) in tokens (comma-separated), or align `KC_HOSTNAME` and `KEYCLOAK_DOMAIN` so they produce the same issuer.
   When the gateway cannot fetch JWKS from the issuer URL, set `KEYCLOAK_JWKS_URI` to a reachable JWKS endpoint for the **same realm** (e.g. `http://localhost:8080/realms/credebl-platform/protocol/openid-connect/certs`). Never point it at a different realm or untrusted key source.

3. **Keep RS256 signing and a reachable JWKS endpoint.**
   The gateway only accepts `alg: RS256` (Keycloak's default). Ensure the realm's active signing key is RSA (Realm settings → Keys) and that the gateway can reach the JWKS URL through firewalls/proxies (and trusts its TLS CA for https). JWKS responses are cached and rate-limited to 5 requests/minute per gateway instance, so avoid strict proxy rate limiting on that path.

4. **Preserve standard claims required by the gateway.**
   Custom protocol mappers must not strip `iss`, `aud`, `sub`, `exp`, `sid`, `azp`, `client_id`, `gty`, `resource_access`, `ecosystem_access`, or `email`:
   - Web/API user tokens must carry `sid` and the session must exist in the user service database (created via `/auth/signin`). Service-account / `client_credentials` tokens are exempt from `sid`.
   - Mobile (`mobile-jwt`) tokens must have `azp` equal to `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID` (default `adeyaClient`); this strategy does not validate `sid` or the platform session.
   - Ensure NATS, the user service, and the database are healthy — web/API `sid` validation calls `check-session-details` over NATS.

5. **Verify after rollout.**
   Decode a freshly issued access token and check `alg`, `iss`, `aud`, `sid` (web/API user tokens), and `azp` (mobile), then call a protected route (for example `GET /users/profile` with a user token and `GET /platform/ledgers` with a service token). Common 401 causes: `jwt audience invalid` (missing/unallowed `aud`), `JWT issuer is not trusted` (`iss` not in trusted list), JWKS fetch failure, missing session for `sid` (web/API), or mobile `azp` mismatch.

### • Running the API Gateway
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

## Credit

The CREDEBL platform is built by AYANWORKS team.
For the core SSI capabilities, it leverages the great work from multiple open-source projects such as Hyperledger Aries, Bifold, Asker, Indy, etc.

## Contributing

Pull requests are welcome! Please read our [contributions guide](https://github.com/credebl/platform/blob/main/CONTRIBUTING.md) and submit your PRs. We enforce [developer certificate of origin](https://developercertificate.org/) (DCO) commit signing — [guidance](https://github.com/apps/dco) on this is available. We also welcome issues submitted about problems you encounter in using CREDEBL.

## License

[Apache License Version 2.0](https://github.com/credebl/platform/blob/main/LICENSE)
