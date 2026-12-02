# api-gateway

## 2.4.0

### Minor Changes

- [#1871](https://github.com/credebl/platform/pull/1871) [`7c08d77`](https://github.com/credebl/platform/commit/7c08d77479d142dec355fc9c02540084d4d7cd47) Thanks [@ajile-in](https://github.com/ajile-in)! - Add `GET /platform/health` (platform admin only): an aggregated status of every microservice that combines each service's `/health/ready` probe (configured with the new `HEALTH_TARGETS` env var, a comma-separated `service=baseUrl` list) with a NATS ping through the service's message handler. Cached for 5 seconds. Every microservice now answers the NATS health ping.

- [#1866](https://github.com/credebl/platform/pull/1866) [`4508d77`](https://github.com/credebl/platform/commit/4508d77fba8bfedd37cc29f5ac2fa47b1613c5dc) Thanks [@ajile-in](https://github.com/ajile-in)! - OID4VC holder binding choice: the request-credential API accepts an optional `binding` object (`new-key` with optional `didMethod`/`signatureAlgorithm`, or `existing-did` with `holderDidUrl`/`policy`) and forwards it unchanged to the agent. Flat `holderDidUrl`/`bindingPolicy` remain supported.

  Added `GET/PUT/DELETE /orgs/:orgId/users/:userId/oid4vc/holder/primary-did` for a holder-tenant-scoped primary DID suggestion. The suggestion is a UI pre-fill only and is never injected into a credential request; fresh-key binding remains the default.

- [#1870](https://github.com/credebl/platform/pull/1870) [`1971bdf`](https://github.com/credebl/platform/commit/1971bdf9cd349bfc7a14d873766b9a5ec5cbd71e) Thanks [@ajile-in](https://github.com/ajile-in)! - NATS microservices can now expose `GET /health/live` and `GET /health/ready` on a separate HTTP port. Set `HEALTH_PORT` on a service to enable it; it is off by default. `/health/ready` returns 503 when the database, NATS or (for issuance and notification) Redis is unreachable.

### Patch Changes

- [#1852](https://github.com/credebl/platform/pull/1852) [`8ec38c8`](https://github.com/credebl/platform/commit/8ec38c8b41cea17f0517857386dc9bee7c612468) Thanks [@ajile-in](https://github.com/ajile-in)! - Cloud wallet: bind OID4VC credentials to a DID of the wallet. `POST /v1/oid4vc/holder/request-credential` takes the optional fields `holderDidUrl` (the credentials are bound to that DID's key instead of a new key), `bindingPolicy` (`require`, the default when `holderDidUrl` is set, or `prefer`) and `sendNotification`. `POST /v1/did/import/session` now accepts `key` and `web` as well as `polygon`, so an existing key can be imported as a `did:web`. Creating a cloud wallet no longer fails on agents that run Credo 0.7.

- [#1899](https://github.com/credebl/platform/pull/1899) [`24dbf94`](https://github.com/credebl/platform/commit/24dbf94a2125d182c0bc6cdf2d6a67413ffd0312) Thanks [@ajile-in](https://github.com/ajile-in)! - Smaller service images and a more reliable agent spin-up. Service images install production dependencies only and share the same `node_modules` layer, so they are 17% to 63% smaller (`agent-provisioning` 2.67 GB to 1.25 GB, or 987 MB with the build arg `INSTALL_AWS_CLI=false`; `agent-service` 1.73 GB to 929 MB; `seed` 1.09 GB to 893 MB). The seed image no longer needs `ts-node`. Agent spin-up now waits for `POST /agent/token` to return 200 and starts each agent in its own compose project, so a new agent no longer recreates the previous agent's container. `docker-compose.yml` declares `platform-volume` and runs the Bun schema-file-server image `ghcr.io/ayanworks/schema-file-server`; that server refuses to start unless `JWT_TOKEN_SECRET` is set, so generate one with `openssl rand -base64 32`.
