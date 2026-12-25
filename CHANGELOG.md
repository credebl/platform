# api-gateway

## 2.3.3

### Patch Changes

- Security: `POST /notification` and `POST /notification/register/webhook-endpoint` now require a token of the owner or admin of the organisation they act on. A mediator that calls `POST /notification` must send a bearer token for the organisation named by `clientCode`, or its calls get 401. The route no longer returns the webhook's response. Registering a second webhook for an organisation returns 409 instead of 500.

- [#1965](https://github.com/credebl/platform/pull/1965) [`9f3661a`](https://github.com/credebl/platform/commit/9f3661adf7a0a6caaef5da188d963bec9b5de210) Thanks [@ajile-in](https://github.com/ajile-in)! - Accept organisation client-credentials tokens again. Since v2.3.2 the API gateway answered them with 401, because Keycloak puts neither `aud` nor `sid` in them. Existing organisation clients and secrets keep working; a client needs the `profile` client scope, which Keycloak assigns by default.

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
