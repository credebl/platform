# CREDEBL Platform v2.3.1

Released together with agent-controller v2.3.4 (`AFJ_VERSION=ghcr.io/credebl/credo-controller:v2.3.4`) and schema-file-server v2.0.0 (`ghcr.io/ayanworks/schema-file-server:v2.0.0`).
Previous stable release: v2.3.0.

## Agent controller compatibility
- **Requires agent-controller v2.3.4.** `.env.demo` pins it. The image name is unchanged: `ghcr.io/credebl/credo-controller`.
- **Tested pair:** platform `v2.3.1-alpha.7` with `credo-controller:v2.3.4-alpha.5`. Checked: agent spin-up through the platform, SD-JWT and mdoc issuance, OID4VP verification with a DID signer and with x5c signers (`x509_san_dns` and `x509_hash`), selective disclosure, SD-JWT revocation, and multi-tenant mode. If the stable v2.3.4 differs from alpha.5, re-check the list above.
- **What 2.3.4 adds (changes up to alpha.5):**
  - **Holder-controlled credential binding** (credebl/agent-controller#512). `request-credential` takes a `binding` object; the platform forwards it (#1866).
  - **VCDM 2.0 `ldp_vc`** issuance, holder storage and listing, and OpenID4VP presentation (credebl/agent-controller#526, #527, #528), plus bitstring status entries kept on `ldp_vc` credentials (credebl/agent-controller#525).
  - **Remote JSON-LD contexts resolve on Node 26** (credebl/agent-controller#524). Without it, issuing a JSON-LD credential with a remote `@context` fails with `invalid onError method`.
- **Controller internals:** the controller now builds with Bun (credebl/agent-controller#521). The image name and API are unchanged.
- **Earlier 2.3.x behaviour still applies.** See `RELEASE-v2.3.0.md` (notifications on by default, `did:web` validation, `did:polygon` plaintext key import).

## Features
- OID4VC holder binding: the request-credential API accepts an optional `binding` object (`new-key` with optional `didMethod` and `signatureAlgorithm`, or `existing-did` with `holderDidUrl` and `policy`) and forwards it unchanged. The flat `holderDidUrl` and `bindingPolicy` fields keep working (#1866)
- Holder primary DID suggestion: `GET`, `PUT` and `DELETE /orgs/:orgId/users/:userId/oid4vc/holder/primary-did`. It only pre-fills a UI and is never injected into a credential request; a fresh key stays the default (#1866)
- Platform health: `GET /platform/health` (platform admin only) aggregates every microservice, combining each service's `/health/ready` probe (configured with `HEALTH_TARGETS`, a comma-separated `service=baseUrl` list) with a NATS ping. Cached for 5 seconds (#1871)
- NATS microservices can serve `GET /health/live` and `GET /health/ready` on a separate port. Set `HEALTH_PORT` on a service to turn it on; it is off by default. `/health/ready` returns 503 when the database, NATS or (issuance and notification) Redis is unreachable (#1870)

## Fixes
- Agent provisioning: the readiness check waits for `POST /agent/token` to return 200, and each agent starts in its own compose project, so starting a new agent no longer recreates the previous agent's container (#1899)
- Agent provisioning image: the runtime directories (`endpoints`, `agent-config`, `token`) are mode 775 and owned by the app user, instead of world-writable 777
- `docker-compose.yml` declares the `platform-volume` volume (#1899)
- SonarCloud findings in new code addressed (#1898)

## Images and delivery
- **Smaller service images** (#1899): production dependencies only, one shared `node_modules` layer. Images are 17% to 63% smaller:

  | Image | Before | After |
  |---|---|---|
  | `agent-provisioning` | 2.67 GB | 1.25 GB (987 MB with `INSTALL_AWS_CLI=false`) |
  | `agent-service` | 1.73 GB | 929 MB |
  | `seed` | 1.09 GB | 893 MB |

  The seed image no longer needs `ts-node`.
- **Schema file server:** `docker-compose.yml` runs the Bun based image `ghcr.io/ayanworks/schema-file-server:v2.0.0` (#1899, #1905)
- **Delivery:** arm64 images build on native runners and image layers are reproducible, so unchanged layers are shared between services (#1867)
- **Release automation:** the Changesets action is pinned to v1 and no longer proposes major bumps (#1897)

## Upgrade notes
- **Schema file server needs a secret.** It refuses to start unless `JWT_TOKEN_SECRET` is set. There is no default: generate one with `openssl rand -base64 32`. Tokens are no longer printed in the logs; create one when needed with `docker exec schema-file-server bun scripts/token.ts [ttl]`.
- **Controller pin:** set `AFJ_VERSION=ghcr.io/credebl/credo-controller:v2.3.4`.
- **Health endpoints are opt-in.** Nothing changes unless you set `HEALTH_PORT` on a service and `HEALTH_TARGETS` on the gateway.

## Known limitations
- **Trust list default (mdoc and x509 verification).** The default `TRUST_LIST_URL` in `agent.env` points at an empty file, and verification then fails with `Unexpected end of JSON input`. Until it is fixed, set `ALLOW_TRUST_LIST_FALLBACK=true` and add the issuer's certificate to the verifier agent (`POST /x509/trusted`), or host a real trust list (credebl/platform#1902, credebl/agent-controller#531)
- **mdoc revocation is not supported.** Revocation works for SD-JWT and W3C JSON-LD only, with a DID signer. A revocable mdoc offer is rejected by the agent (credebl/platform#1903, credebl/agent-controller#530)
- **`dc_api` response mode on `/oid4vp/presentation`:** `expectedOrigins` is required but neither documented nor validated, so leaving it out returns a 500 (credebl/platform#1901). The controller's holder API cannot act on `dc_api` requests; they need a browser wallet
