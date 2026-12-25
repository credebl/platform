---
'api-gateway': patch
---

Security: `POST /notification` and `POST /notification/register/webhook-endpoint` now require a token of the owner or admin of the organisation they act on.

**Action needed if you use push notifications:** the mediator that calls `POST /notification` must send a bearer token for the organisation named by `clientCode`, such as one from `POST /orgs/{clientId}/token` using that organisation's client credentials. Until it does, its calls get 401.

`POST /notification` no longer returns the webhook's response. Registering a second webhook for an organisation returns 409 instead of 500.
