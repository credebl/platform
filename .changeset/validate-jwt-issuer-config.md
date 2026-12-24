---
'api-gateway': patch
---

Validate API gateway JWT issuer, JWKS source, and audience from configuration (not from unverified token claims), require verified sessions for user tokens, and keep existing Keycloak env-based deployments compatible.
