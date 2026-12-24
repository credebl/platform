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

The API gateway derives the trusted token issuer, JWKS endpoint, and allowed audiences only from configuration — never from unverified token claims.

- **Existing deployments keep working without config changes.** By default the trusted issuer is `${KEYCLOAK_DOMAIN}/realms/${KEYCLOAK_REALM}` (trailing slash on `KEYCLOAK_DOMAIN` is handled automatically), JWKS is fetched from `${issuer}/protocol/openid-connect/certs`, and allowed audiences default to `account` plus `KEYCLOAK_MANAGEMENT_CLIENT_ID`, `KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID`, and `ADMIN_KEYCLOAK_ID`.
- **Split-host / public-issuer deployments:** set `JWT_TRUSTED_ISSUERS` to the comma-separated trusted `iss` value(s) (for example `http://keycloak:8080/realms/credebl-platform` or a public URL). When the JWKS endpoint the gateway can reach differs from the issuer-derived URL, set `KEYCLOAK_JWKS_URI` to that reachable JWKS endpoint.
- **Audience overrides:** `JWT_AUDIENCE` and `JWT_MOBILE_AUDIENCE` optionally override the comma-separated allowed audiences for the regular and mobile strategies.
- **Compatibility:** `KEYCLOAK_ISSUER` is accepted as a legacy single-issuer fallback when `JWT_TRUSTED_ISSUERS` is not set. `JWT_TRUSTED_ISSUERS` takes precedence.

If the issuer produced by your sign-in service does not match a configured trusted issuer, tokens will be rejected with 401 (this is intentional; misconfiguring the issuer would re-open issuer-spoofing).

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
