---
'api-gateway': patch
---

Use the configured `KEYCLOAK_REALM` when reading an organisation client's secret and when refreshing a holder's access token. Both requests were sent to the `credebl-platform` realm, so they failed on deployments with a different realm name.
