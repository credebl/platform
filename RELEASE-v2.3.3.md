# CREDEBL Platform v2.3.3

Patch release on top of v2.3.2. Agent-controller stays at v2.3.4 (`AFJ_VERSION=ghcr.io/credebl/credo-controller:v2.3.4`).
Previous stable release: v2.3.2.

## Security
- **The notification endpoints now require authentication.** `POST /notification` and `POST /notification/register/webhook-endpoint` accepted requests without a token. **Upgrade as soon as possible.** A security advisory with details will be published after the release. Check the `notification` table for webhook URLs you do not recognise.

## Fixes
- **Organisation API tokens work again** (#1965). Since v2.3.2, a token from `POST /orgs/{clientId}/token` got `401` on every JWT-protected route.
- Registering a second notification webhook for an organisation returns `409` instead of `500`.

## Dependencies
- Redis image bump in the compose files (#1940). `docker-compose.yml` pins the service images to v2.3.3.

## Upgrade notes
- **Action needed if you use push notifications.** The mediator that calls `POST /notification` must send a bearer token of the organisation named by `clientCode` (the wallet's `CLIENT_CODE`); until it does, its calls get `401`. With `credebl/mediator-agent`, update it and set `NOTIFICATION_WEBHOOK_TOKEN_URL` (`<platform>/v1/orgs/<orgId>/token`) and `NOTIFICATION_WEBHOOK_CLIENT_SECRET`. One mediator holds the credentials of one organisation.
- **Behaviour change:** `POST /notification` no longer returns the webhook's response.
- No database migration or other configuration change.
