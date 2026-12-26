---
'api-gateway': patch
---

fix(security): stop logging Keycloak client secrets and tokens. Client registration no longer writes generated client secrets, access tokens or refresh tokens to the logs at any level. Operators should rotate any client secrets and refresh tokens that may have reached existing logs.
