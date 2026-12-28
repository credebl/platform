# CREDEBL Platform v2.3.2

Patch release on top of v2.3.1. Agent-controller stays at v2.3.4 (`AFJ_VERSION=ghcr.io/credebl/credo-controller:v2.3.4`).
Previous stable release: v2.3.1.

## Fixes
- **Shared agent wallet creation no longer creates the connection invitation** (#1918, fixes #1914). Before, a storage or messaging failure at that last step left a stored wallet with status `WALLET_CREATED`, and every retry answered `409 Your wallet is already been created`. The same applies to the dedicated agent configure path. Create the invitation afterwards, when you need one, with `POST /orgs/{orgId}/connections`. Studio already does this when the wallet details page opens.
- **`DELETE /orgs/{orgId}/agents/wallet` no longer returns `500` for a wallet without a DID** (#1918, fixes #1915).
  - The platform admin API key is now used only for shared agents; the check was always true.
  - Schema archiving is skipped when the wallet has no DID.
  - The wallet is removed on the agent first, then the database rows, so a failed agent call leaves the database untouched and the request can be retried. The request is still refused while the organization has connections, credentials or presentations.
- **Bulk email issuance sends each credential offer to its own recipient** (#1912). Before, every offer went to a single recipient because the email payload object was shared between rows.

- **OpenBao 2.7 storage** (#1920). OpenBao 2.7 removed the `file` storage backend, so `config.hcl` now uses single-node raft storage and the compose file pins OpenBao 2.7.3. An existing OpenBao data volume must be migrated once before upgrading (steps in the README). Deployments that run OpenBao on AWS ECS with `storage "file"` are affected too: see `docs/openbao-ecs.md`. Platform services are not affected.

## Documentation
- `docs/shared-agent-local-setup.md`: running the shared agent flow locally (storage, `RUSTFS_*` variable names, mail catcher, DID seed, invitation endpoint) (#1916).

## Dependencies
- NATS image 2.15.3 in the compose files. `docker-compose.yml` pins the service images to v2.3.2.

## Upgrade notes
- **OpenBao data migration (action needed if you run OpenBao from `docker-compose.openbao.yml` or on ECS).** Take a backup, then migrate the `file` store to raft with `bao operator migrate` using a 2.6.x image, before moving to 2.7.x. A floating `openbao:latest` tag can pull 2.7 on its own restart and crash-loop. See the README and `docs/openbao-ecs.md`. Secrets, policies and AppRole credentials carry over, so `BAO_ROLE_ID` and `BAO_SECRET_ID` do not change.
- **Behaviour change:** `POST /orgs/{orgId}/agents/wallet` no longer returns or creates a connection invitation, and the `invitation-url-creation-started` and `invitation-url-creation-success` socket events are no longer emitted for shared agents. Clients that read an invitation right after wallet creation must call `POST /orgs/{orgId}/connections`.
- No other configuration changes. Known limitations from v2.3.1 still apply.
