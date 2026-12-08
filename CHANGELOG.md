# api-gateway

## 2.4.0

### Minor Changes

- [#1933](https://github.com/credebl/platform/pull/1933) [`d0202a1`](https://github.com/credebl/platform/commit/d0202a185c8df0f7882939a3001186557ace3a0e) Thanks [@ajile-in](https://github.com/ajile-in)! - Add `OTEL_METRICS_OTLP_ENDPOINT` to choose where the API gateway sends OpenTelemetry metrics. With `IS_ENABLE_OTEL=true`, the gateway exports HTTP request counts and durations, including error responses, over OTLP to that endpoint; the export interval is `OTEL_METRICS_EXPORT_INTERVAL_MS` (default 15000). Without the new variable nothing changes: the SDK keeps its default metrics exporter and traces and logs are exported as before.

### Patch Changes

- [#1923](https://github.com/credebl/platform/pull/1923) [`2807a0b`](https://github.com/credebl/platform/commit/2807a0bdd39d4c18e4cf8e4b74e488ab6e1667fc) Thanks [@ajile-in](https://github.com/ajile-in)! - Fix organizations getting stuck after a failed shared wallet creation. When the platform admin agent key is missing or cannot be decrypted, the incomplete wallet record is now removed, so DID creation no longer returns `404 API key is not found` and a retry no longer returns `409`. An old incomplete record (no agent type or tenant, older than 15 minutes) is also cleared on retry. The error now says the platform admin agent key is missing or cannot be decrypted instead of a generic `Invalid Credentials`.

- [#1925](https://github.com/credebl/platform/pull/1925) [`65ec915`](https://github.com/credebl/platform/commit/65ec915af316a3a84f9bc866492e13504e3287e8) Thanks [@ajile-in](https://github.com/ajile-in)! - Resolve the AWS Inspector findings for the platform container images: refresh the Node base image, remove npm/npx/corepack from the runtime images, drop the unused `fs` stub package and bump vulnerable transitive dependencies (ws, engine.io, websocket-driver, fast-uri, fast-xml-parser, follow-redirects, cross-spawn, glob, minimatch, brace-expansion). Every service and the API gateway now logs a line per dependency (NATS, database, Redis, Keycloak, RustFS, OpenBao) at startup, and `openbao-init.sh` retries the unseal step.

  The default `agent-provisioning` image no longer includes aws-cli (and its Python packages). ECS/Fargate deployments must use the new `agent-provisioning-ecs` image, which is the same build with aws-cli included.

- [#1931](https://github.com/credebl/platform/pull/1931) [`1d86676`](https://github.com/credebl/platform/commit/1d866761266ace9f613409a15ebceecc9d73f1dc) Thanks [@ankita-p17](https://github.com/ankita-p17)! - Revocable offers now allocate status-list indexes per kind of list: SD-JWT VCs get an IETF Token Status List and W3C VCs (`ldp_vc`, `jwt_vc_json`, `jwt_vc_json-ld`) a Bitstring Status List, even within one offer. Before, a W3C credential could be handed the org's SD-JWT token list, and the agent refused it with a 500. The migration adds a `listType` column to `status_list_allocation`; existing lists keep a null type, are still revocable, and are not reused for new credentials.

## 2.3.2

### Patch Changes

- [#1912](https://github.com/credebl/platform/pull/1912) [`371de6c`](https://github.com/credebl/platform/commit/371de6cd4b4a8bba2909aa44fd33332bdd6d433e) Thanks [@ajile-in](https://github.com/ajile-in)! - Fix bulk email issuance sending every credential offer to a single recipient. The issuance service now builds the email payload separately for each row instead of reusing one shared object, so each person receives their own offer link.

- [#1920](https://github.com/credebl/platform/pull/1920) [`647616f`](https://github.com/credebl/platform/commit/647616f7b7334072e5b3c0b606670eddc473e4d9) Thanks [@ajile-in](https://github.com/ajile-in)! - OpenBao 2.7 removed the `file` storage backend, so `config.hcl` now uses single-node raft storage. An existing OpenBao volume must be migrated once (see the README).

- [#1918](https://github.com/credebl/platform/pull/1918) [`73d0fe5`](https://github.com/credebl/platform/commit/73d0fe56797692846628c40efd0befc660f69ac4) Thanks [@ajile-in](https://github.com/ajile-in)! - Fix the shared agent wallet flow. Creating a wallet no longer creates the connection invitation, so a storage or messaging failure can no longer leave a half-created wallet that returns `409` on retry; create the invitation afterwards with `POST /orgs/{orgId}/connections`. Deleting a wallet no longer returns `500` for a wallet without a DID, only uses the platform admin key for shared agents, and removes the wallet on the agent before the database rows so a failure can be retried.

## 2.3.1

### Minor Changes

- [#1871](https://github.com/credebl/platform/pull/1871) [`7c08d77`](https://github.com/credebl/platform/commit/7c08d77479d142dec355fc9c02540084d4d7cd47) Thanks [@ajile-in](https://github.com/ajile-in)! - Add `GET /platform/health` (platform admin only): an aggregated status of every microservice that combines each service's `/health/ready` probe (configured with the new `HEALTH_TARGETS` env var, a comma-separated `service=baseUrl` list) with a NATS ping through the service's message handler. Cached for 5 seconds. Every microservice now answers the NATS health ping.

- [#1866](https://github.com/credebl/platform/pull/1866) [`4508d77`](https://github.com/credebl/platform/commit/4508d77fba8bfedd37cc29f5ac2fa47b1613c5dc) Thanks [@ajile-in](https://github.com/ajile-in)! - OID4VC holder binding choice: the request-credential API accepts an optional `binding` object (`new-key` with optional `didMethod`/`signatureAlgorithm`, or `existing-did` with `holderDidUrl`/`policy`) and forwards it unchanged to the agent. Flat `holderDidUrl`/`bindingPolicy` remain supported.

  Added `GET/PUT/DELETE /orgs/:orgId/users/:userId/oid4vc/holder/primary-did` for a holder-tenant-scoped primary DID suggestion. The suggestion is a UI pre-fill only and is never injected into a credential request; fresh-key binding remains the default.

- [#1870](https://github.com/credebl/platform/pull/1870) [`1971bdf`](https://github.com/credebl/platform/commit/1971bdf9cd349bfc7a14d873766b9a5ec5cbd71e) Thanks [@ajile-in](https://github.com/ajile-in)! - NATS microservices can now expose `GET /health/live` and `GET /health/ready` on a separate HTTP port. Set `HEALTH_PORT` on a service to enable it; it is off by default. `/health/ready` returns 503 when the database, NATS or (for issuance and notification) Redis is unreachable.

### Patch Changes

- [#1852](https://github.com/credebl/platform/pull/1852) [`8ec38c8`](https://github.com/credebl/platform/commit/8ec38c8b41cea17f0517857386dc9bee7c612468) Thanks [@ajile-in](https://github.com/ajile-in)! - Cloud wallet: bind OID4VC credentials to a DID of the wallet. `POST /v1/oid4vc/holder/request-credential` takes the optional fields `holderDidUrl` (the credentials are bound to that DID's key instead of a new key), `bindingPolicy` (`require`, the default when `holderDidUrl` is set, or `prefer`) and `sendNotification`. `POST /v1/did/import/session` now accepts `key` and `web` as well as `polygon`, so an existing key can be imported as a `did:web`. Creating a cloud wallet no longer fails on agents that run Credo 0.7.

- [#1899](https://github.com/credebl/platform/pull/1899) [`24dbf94`](https://github.com/credebl/platform/commit/24dbf94a2125d182c0bc6cdf2d6a67413ffd0312) Thanks [@ajile-in](https://github.com/ajile-in)! - Smaller service images and a more reliable agent spin-up. Service images install production dependencies only and share the same `node_modules` layer, so they are 17% to 63% smaller (`agent-provisioning` 2.67 GB to 1.25 GB, or 987 MB with the build arg `INSTALL_AWS_CLI=false`; `agent-service` 1.73 GB to 929 MB; `seed` 1.09 GB to 893 MB). The seed image no longer needs `ts-node`. Agent spin-up now waits for `POST /agent/token` to return 200 and starts each agent in its own compose project, so a new agent no longer recreates the previous agent's container. `docker-compose.yml` declares `platform-volume` and runs the Bun schema-file-server image `ghcr.io/ayanworks/schema-file-server`; that server refuses to start unless `JWT_TOKEN_SECRET` is set, so generate one with `openssl rand -base64 32`.
